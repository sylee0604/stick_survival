import { WEAPONS, WEAPON_INDEX, type WeaponDef } from '../data/weapons';
import { SKILL_INDEX, type SkillDef, type Stats } from '../data/skills';
import { createSeededRandom } from '../core/rng';
import type { Input } from '../core/input';
import type { Audio } from '../core/audio';
import { BASE_SPEED, MAX_LEVEL, createFighter, learnSkill, recomputeStats, rollChoices, setWeapon, xpFor } from './fighter';
import { PATH_SKILLS } from '../data/skills';
import {
  Hazards, Particles, Pickups, Projectiles, markHit, wasHit, PF_SCURVE, PF_CURVE, PF_ORBIT,
  PF_CROSSJET, PF_GROUNDSPIKE, PF_HOMING, PF_PET, PF_RETURN, PF_SPIKETRAIL, PF_SPINNING, PF_VISUAL, PF_WALLPASS, PF_WAVE, PF_ZIGZAG,
  PK_CRATE, PK_CRYSTAL, PK_HEART, PK_ORB,
} from './pools';
import { ARENA_R, SpatialGrid, makeObstacles, pointInRects, pushOutCircle, segmentBlocked, type Rect } from './world';
import type { Fighter } from './types';
import { MAX_FIGHTERS } from './types';
import { makeBrain, updateBot } from './bots';

export type GameState = 'menu' | 'playing' | 'levelup' | 'paused' | 'dead';

export interface FeedEvent {
  killer: string;
  victim: string;
  weapon: string;
  mine: boolean;
}

export interface GameEvents {
  onFeed(e: FeedEvent): void;
  onLevelUp(choices: SkillDef[]): void;
  onEnd(): void;
  onToast(text: string): void;
}

const ENEMY_NAMES = ['지우개', '볼펜', '샤프심', '형광펜', '연필깎이', '스테이플러', '포스트잇', '클립', '각도기', '풀', '압정', '수정테이프', '컴퍼스', '색연필'];
const ENEMY_ACCENTS = [0xe8483b, 0xd6336c, 0xff7043, 0x9b51e0, 0x795548, 0x607d8b];
const PLAYER_ACCENT = 0x2a6df5;
const ELITE_ACCENT = 0xf0a020;
export const BOSS_ACCENT = 0xc040ff;
export const BOSS_BODY = 0x3d0a5c;
export const BOSS_EVERY = 5; // 정예 5번째마다 보스
const ENEMY_SHOT = 0x8a1f1f; // 적 투사체 색 (내 것과 구분)

/** 시간에 따라 적이 쓰는 무기가 늘어남 */
const WEAPON_UNLOCKS: [number, string[]][] = [
  [0, ['bow', 'shuriken', 'saber']],
  [30, ['boomerang', 'javelin']],
  [60, ['homing', 'fireball']],
  [90, ['bomb', 'sickle']],
  [120, ['laser', 'groundspike', 'crossbomb']],
];

export const INK = 0x151515;
export const STEP = 1 / 60;
export const ELITE_EVERY = 60;

/** 종자 종류별 스택 */
const PET_STACK: ((s: Stats) => number)[] = [(s) => s.bombPet, (s) => s.shurikenPet, (s) => s.firePet, (s) => s.homingPet, (s) => s.aimPet];

export class Game {
  state: GameState = 'menu';
  rng = createSeededRandom(Date.now() & 0xffffffff);
  fighters: Fighter[] = [];
  readonly proj = new Projectiles(6000);
  readonly parts = new Particles(6000);
  readonly haz = new Hazards(3000);
  readonly picks = new Pickups(2600);
  obstacles: Rect[] = [];
  readonly grid = new SpatialGrid(4, ARENA_R + 4, MAX_FIGHTERS);
  private readonly q = new Int32Array(MAX_FIGHTERS);
  time = 0;
  quality = 1;
  shake = 0;
  selectedWeapon = 0;
  levelChoices: SkillDef[] = [];
  private crystalTimer = 0;
  private boxTimer = 35;
  private spawnTimer = 1;
  private eliteTimer = ELITE_EVERY;
  eliteCount = 0;
  private endTimer = -1;
  /** 마우스 월드 좌표 / 카메라 위치·시야 절반 크기 (main이 매 프레임 채움) */
  mouseWX = 0;
  mouseWY = 0;
  viewHalfW = 18;
  viewHalfH = 10.5;
  camX = 0;
  camY = 0;
  stats = { shots: 0, spawned: 0, spawnedOnScreen: 0, hearts: 0, kills: 0, infights: 0 };

  constructor(readonly input: Input, readonly audio: Audio, readonly ev: GameEvents) {}

  get player(): Fighter {
    return this.fighters[0];
  }

  enemyCount(): number {
    let n = 0;
    for (let i = 1; i < this.fighters.length; i++) if (this.fighters[i].alive) n++;
    return n;
  }

  /** 위협 단계: 30초마다 1씩 */
  threat(): number {
    return 1 + Math.floor(this.time / 30);
  }

  /** 다음 정예가 보스인가 */
  nextIsBoss(): boolean {
    return (this.eliteCount + 1) % BOSS_EVERY === 0;
  }

  eliteIn(): number {
    return Math.max(0, this.eliteTimer);
  }

  /** 플레이어(0) 대 적만 서로 공격. 적끼리는 안 싸움 (적은 나만 노림) */
  static hostile(a: number, b: number): boolean {
    return a !== b && (a === 0 || b === 0);
  }

  // ───────────────────────── 시작 ─────────────────────────
  startMatch(weaponId?: string, seed?: number): void {
    if (seed !== undefined) this.rng = createSeededRandom(seed);
    if (weaponId) this.selectedWeapon = WEAPON_INDEX[weaponId] ?? 0;
    const rng = this.rng;
    this.proj.clear(); this.parts.clear(); this.haz.clear(); this.picks.clear();
    this.obstacles = makeObstacles(rng);
    this.time = 0;
    this.crystalTimer = 0;
    this.boxTimer = 35;
    this.spawnTimer = 1.5;
    this.eliteTimer = ELITE_EVERY;
    this.eliteCount = 0;
    this.endTimer = -1;
    this.shake = 0;
    this.stats = { shots: 0, spawned: 0, spawnedOnScreen: 0, hearts: 0, kills: 0, infights: 0 };
    this.fighters = [];
    const p = createFighter(0, true, '나', PLAYER_ACCENT, this.selectedWeapon, null);
    p.x = 0; p.y = 0;
    this.findFreeSpot(p);
    recomputeStats(p);
    p.hp = p.maxHp;
    this.fighters.push(p);
    for (let i = 1; i < MAX_FIGHTERS; i++) {
      const e = createFighter(i, false, '', ENEMY_ACCENTS[0], 0, makeBrain(rng));
      e.alive = false;
      this.fighters.push(e);
    }
    for (let i = 0; i < 380; i++) this.spawnCrystal(false);
    this.camX = p.x; this.camY = p.y;
    this.state = 'playing';
  }

  private findFreeSpot(p: { x: number; y: number }): void {
    for (let k = 0; k < 30 && pointInRects(p.x, p.y, 1, this.obstacles); k++) {
      p.x += (this.rng() - 0.5) * 4;
      p.y += (this.rng() - 0.5) * 4;
    }
  }

  /** 경험치 크리스탈: 절반은 맵 전체, 절반은 플레이어 근처(4~16칸)에 생성 */
  private spawnCrystal(nearPlayer = true): void {
    const a = this.rng() * Math.PI * 2;
    const p = this.fighters[0];
    let x: number, y: number;
    if (p && nearPlayer && this.rng() < 0.5) {
      const d = 5 + this.rng() * 11;
      x = p.x + Math.cos(a) * d; y = p.y + Math.sin(a) * d;
      if (x * x + y * y > (ARENA_R - 2) ** 2) return;
    } else {
      const d = Math.sqrt(this.rng()) * (ARENA_R - 2);
      x = Math.cos(a) * d; y = Math.sin(a) * d;
    }
    if (pointInRects(x, y, 0.4, this.obstacles)) return;
    this.picks.spawn(x, y, PK_CRYSTAL, 6);
  }

  // ───────────────────────── 적 스폰 (화면 밖) ─────────────────────────
  onScreen(x: number, y: number, margin: number): boolean {
    return Math.abs(x - this.camX) < this.viewHalfW + margin && Math.abs(y - this.camY) < this.viewHalfH + margin;
  }

  /** 카메라 시야 바깥 + 맵 안 + 장애물 밖 지점 */
  private offscreenPoint(): [number, number] | null {
    const p = this.player;
    const ring = Math.hypot(this.viewHalfW, this.viewHalfH) + 1.5;
    for (let k = 0; k < 16; k++) {
      const a = this.rng() * Math.PI * 2;
      const d = ring + this.rng() * 6;
      const x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d;
      if (x * x + y * y > (ARENA_R - 1.2) ** 2) continue;
      if (pointInRects(x, y, 0.9, this.obstacles)) continue;
      if (this.onScreen(x, y, 0.8)) continue;
      return [x, y];
    }
    return null;
  }

  private spawnEnemy(x: number, y: number, elite: boolean, boss = false): boolean {
    let slot = -1;
    for (let i = 1; i < MAX_FIGHTERS; i++) if (!this.fighters[i].alive) { slot = i; break; }
    if (slot < 0) return false;
    const t = this.time;
    const pool: string[] = [];
    for (const [at, ids] of WEAPON_UNLOCKS) if (t >= at || elite) pool.push(...ids);
    const weapon = WEAPON_INDEX[pool[Math.floor(this.rng() * pool.length)]];
    const name = elite ? (boss ? '보스 ' : '정예 ') + ENEMY_NAMES[Math.floor(this.rng() * ENEMY_NAMES.length)] : '';
    const accent = boss ? BOSS_ACCENT : elite ? ELITE_ACCENT : ENEMY_ACCENTS[Math.floor(this.rng() * ENEMY_ACCENTS.length)];
    const e = createFighter(slot, false, name, accent, weapon, makeBrain(this.rng));
    e.elite = elite;
    e.x = x; e.y = y;
    e.radius = elite ? 0.85 : 0.6;
    // 체력: 시간이 갈수록 조금씩 증가 (1분 52, 3분 112, 5분 196, 10분 508)
    e.maxHp = e.hp = Math.round((28 + t * 0.32 + t * t * 0.0008) * (elite ? 7 : 1));
    e.level = e.baseLevel = 1 + Math.floor(t / 30);
    e.spawnShield = 0;
    e.cooldown = 0.8 + this.rng() * 1.2;
    const s = e.stats;
    s.atkMul = Math.min(1.0, 0.2 + t / 350) * (elite ? 1.4 : 1);
    s.fireRateMul = Math.max(1.2, 2.8 - t / 200) * (elite ? 0.7 : 1);
    // 이동속도: 점점 빨라짐 (시작 72% → 약 2분 15초에 나와 같은 100% → 최대 145%)
    s.moveMul = Math.min(1.45, 0.72 + t / 480) * (elite ? 0.9 : 1);
    if (elite) {
      // 정예: 등장 시간에 따라 랜덤 스킬 카드를 더 많이 먹고 나옴 (2장 + 40초마다 1장)
      const cards = 2 + Math.floor(t / 40);
      const got: string[] = [];
      for (let k = 0; k < cards; k++) {
        const c = rollChoices(e, this.rng, 1)[0];
        if (!c) break;
        if (PATH_SKILLS.includes(c.id)) for (const p of PATH_SKILLS) delete e.skills[p];
        e.skills[c.id] = (e.skills[c.id] ?? 0) + 1;
        c.apply(s);
        got.push(c.name.replace(' +1', ''));
      }
      e.maxHp = e.hp = e.maxHp + Math.max(0, s.maxHpBonus) * 3;
      if (boss) { e.boss = true; e.maxHp = e.hp = e.maxHp * 10; } // 보스: 정예 체력의 10배 (크기는 그대로)
      e.name = `${name} ★${got.length}`;
      this.lastEliteSkills = got;
    }
    this.fighters[slot] = e;
    this.stats.spawned++;
    if (this.onScreen(x, y, 0)) this.stats.spawnedOnScreen++;
    return true;
  }

  private spawner(dt: number): void {
    const t = this.time;
    const target = Math.min(MAX_FIGHTERS - 1, Math.floor(4 + t / 9)); // 동시 적 수 목표 (1분 10명, 2분 17명, 5분 37명)
    this.spawnTimer -= dt;
    if (this.spawnTimer <= 0) {
      this.spawnTimer = Math.max(0.35, 1.6 - t / 180);
      const alive = this.enemyCount();
      if (alive < target) {
        const group = this.rng() < Math.min(0.5, t / 240) ? 2 + Math.floor(this.rng() * 3) : 1; // 가끔 무리 등장
        const pt = this.offscreenPoint();
        if (pt) {
          for (let k = 0; k < group && alive + k < target; k++) {
            this.spawnEnemy(pt[0] + (this.rng() - 0.5) * 2.5, pt[1] + (this.rng() - 0.5) * 2.5, false);
          }
        }
      }
    }
    this.eliteTimer -= dt;
    if (this.eliteTimer <= 0) {
      const pt = this.offscreenPoint();
      const boss = this.nextIsBoss();
      if (pt && this.spawnEnemy(pt[0], pt[1], true, boss)) {
        this.eliteTimer = ELITE_EVERY;
        this.eliteCount++;
        const g = this.lastEliteSkills;
        const counts: Record<string, number> = {};
        for (const n of g) counts[n] = (counts[n] ?? 0) + 1;
        const list = Object.entries(counts).slice(0, 4).map(([n, c]) => (c > 1 ? `${n}×${c}` : n)).join(', ');
        this.ev.onToast(`${boss ? '보스 등장! 체력 10배' : '정예 등장!'} 스킬 ${g.length}개 (${list}${Object.keys(counts).length > 4 ? ' …' : ''})`);
        this.audio.play('zone');
      }
    }
    this.crystalTimer -= dt;
    if (this.crystalTimer <= 0) {
      this.crystalTimer = 0.4; // 1초 2개 → 0.4초마다 3개 (약 7.5개/초)
      let crystals = 0;
      for (let i = 0; i < this.picks.count; i++) if (this.picks.kind[i] === PK_CRYSTAL) crystals++;
      if (crystals < 420) for (let k = 0; k < 3; k++) this.spawnCrystal();
    }
    // 레벨업 상자: 35초마다 내 근처(6~16칸)에 1개, 맵에 최대 3개
    this.boxTimer -= dt;
    if (this.boxTimer <= 0) {
      this.boxTimer = 35;
      let boxes = 0;
      for (let i = 0; i < this.picks.count; i++) if (this.picks.kind[i] === PK_CRATE) boxes++;
      const p = this.player;
      for (let k = 0; k < 12 && boxes < 3; k++) {
        const a = this.rng() * Math.PI * 2, d = 6 + this.rng() * 10;
        const x = p.x + Math.cos(a) * d, y = p.y + Math.sin(a) * d;
        if (pointInRects(x, y, 0.8, this.obstacles) || x * x + y * y > (ARENA_R - 2) ** 2) continue;
        this.picks.spawn(x, y, PK_CRATE, 0);
        this.ev.onToast('근처에 레벨업 상자가 나타났다!');
        break;
      }
    }
  }

  // ───────────────────────── 메인 스텝 ─────────────────────────
  step(dt: number): void {
    if (this.state !== 'playing' && this.state !== 'dead') return;
    this.time += dt;

    this.grid.clear();
    for (const f of this.fighters) if (f.alive) this.grid.insert(f.idx, f.x, f.y);

    for (const f of this.fighters) {
      if (!f.alive) continue;
      if (f.isPlayer) this.controlPlayer(f, dt);
      else updateBot(this, f, dt);
      this.updateFighterTimers(f, dt);
    }
    this.separateFighters();
    this.updateProjectiles(dt);
    this.updateHazards(dt);
    this.updatePickups(dt);
    this.updateParticles(dt);
    if (this.player.alive) this.spawner(dt);
    this.checkEnd(dt);
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 3);
  }

  private controlPlayer(f: Fighter, dt: number): void {
    const [ax, ay] = this.input.moveAxis();
    f.aim = Math.atan2(this.mouseWY - f.y, this.mouseWX - f.x);
    const wantFire = this.input.firing;
    f.aiming = wantFire;
    this.moveFighter(f, ax, ay, dt);
    if (wantFire && f.cooldown <= 0) this.fire(f, f.aim, 1, 1, false);
  }

  moveFighter(f: Fighter, ax: number, ay: number, dt: number): void {
    const w = WEAPONS[f.weapon];
    const slow = f.firePose > 0 ? 0.62 : 1;
    const speed = BASE_SPEED * f.stats.moveMul * w.moveMul * slow;
    const k = 1 - Math.exp(-dt * 16);
    f.vx += (ax * speed - f.vx) * k;
    f.vy += (ay * speed - f.vy) * k;
    const px = f.x, py = f.y;
    // 빠를 때 벽을 뚫지 않도록 이동을 잘게 나눠서 조각마다 벽 충돌 처리 (한 조각 최대 0.25칸)
    const mx = f.vx * dt, my = f.vy * dt;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(mx), Math.abs(my)) / 0.25));
    for (let k = 0; k < steps; k++) {
      f.x += mx / steps;
      f.y += my / steps;
      pushOutCircle(f, f.radius, this.obstacles);
    }
    const d = Math.hypot(f.x, f.y);
    const lim = ARENA_R - f.radius;
    if (d > lim) { f.x *= lim / d; f.y *= lim / d; }
    const moved = Math.hypot(f.x - px, f.y - py);
    if (ax === 0 && ay === 0) f.stillTime += dt;
    else f.stillTime = 0;
    // 플레이어는 항상 마우스 방향, 적은 표적이 있으면 표적 방향을 바라봄
    const lookAim = f.isPlayer || f.aiming || f.firePose > 0 || (f.bot !== null && f.bot.target >= 0);
    if (lookAim) f.facing = lerpAngle(f.facing, f.aim, 1 - Math.exp(-dt * 30));
    else if (moved > 0.002) f.facing = lerpAngle(f.facing, Math.atan2(f.vy, f.vx), 1 - Math.exp(-dt * 14));
  }

  private updateFighterTimers(f: Fighter, dt: number): void {
    f.cooldown -= dt;
    f.firePose -= dt;
    f.hitFlash -= dt;
    if (f.spawnShield > 0) f.spawnShield -= dt;
    if (!f.isPlayer && !f.elite) return; // 아래는 스킬 효과 (플레이어 + 스킬 카드를 먹은 정예)
    const st = f.stats;
    for (let i = 0; i < MAX_FIGHTERS; i++) if (f.satHit[i] > 0) f.satHit[i] -= dt;
    // 연속 화살
    if (f.burstQueue > 0) {
      f.burstTimer -= dt;
      if (f.burstTimer <= 0) {
        f.burstQueue--;
        f.burstIndex++;
        f.burstTimer = 0.08;
        const k = f.burstIndex;
        this.fire(f, f.aim, 0.85 * Math.pow(0.95, k - 1), Math.pow(0.96, k - 1), true);
      }
    }
    // 후속 공격
    if (f.followQueue > 0) {
      f.followTimer -= dt;
      if (f.followTimer <= 0) {
        f.followQueue--;
        f.followTimer = 0.11;
        this.fire(f, f.aim, 0.55, 0.8, true);
      }
    }
    // 위성 표창
    const n = st.satellites;
    if (n > 0) {
      for (let k = 0; k < n; k++) {
        const a = this.time * 3.6 + (k / n) * Math.PI * 2;
        const sx = f.x + Math.cos(a) * 1.8;
        const sy = f.y + Math.sin(a) * 1.8;
        const m = this.grid.query(sx, sy, this.q);
        for (let j = 0; j < m; j++) {
          const e = this.fighters[this.q[j]];
          if (!e.alive || !Game.hostile(f.idx, e.idx) || f.satHit[e.idx] > 0) continue;
          const dx = e.x - sx, dy = e.y - sy;
          if (dx * dx + dy * dy < (e.radius + 0.35) ** 2) {
            f.satHit[e.idx] = 0.45 / Math.sqrt(n);
            this.damage(e, 9 * st.atkMul, f.idx, Math.atan2(dy, dx), false);
          }
        }
      }
    }
    // 종자 5종
    const pets = this.petList(f);
    for (let k = 0; k < pets.length; k++) {
      const type = pets[k];
      f.petTimers[type] -= dt;
      if (f.petTimers[type] > 0) continue;
      const stacks = PET_STACK[type](st);
      const [px, py] = this.petPos(f, k);
      const t = this.nearestHostile(f.idx, px, py, 11);
      const col = f.isPlayer ? 0 : ENEMY_SHOT;
      const atk = st.atkMul;
      switch (type) {
        case 0: { // 폭탄
          f.petTimers[type] = t >= 0 ? 2.6 / stacks : 0.5;
          if (t < 0) break;
          const e = this.fighters[t];
          const dist = Math.min(10, Math.hypot(e.x - px, e.y - py));
          this.proj.spawn(px, py, Math.atan2(e.y - py, e.x - px), 11, dist / 11, 14 * atk, f.idx, WEAPON_INDEX.bomb, PF_WALLPASS | PF_PET, col || 0x222222, 0.32, 0.4, 0, 1.8);
          break;
        }
        case 1: { // 표창
          f.petTimers[type] = t >= 0 ? 1.6 / stacks : 0.4;
          if (t < 0) break;
          const e = this.fighters[t];
          this.proj.spawn(px, py, Math.atan2(e.y - py, e.x - px), 20, 0.5, 9 * atk, f.idx, WEAPON_INDEX.shuriken, PF_PET, col || 0x333333, 0.45, 0.35, 0, 0);
          break;
        }
        case 2: { // 불공 (양옆)
          f.petTimers[type] = 2.2 / stacks;
          for (const sgn of [1, -1]) {
            this.proj.spawn(px, py, f.facing + sgn * Math.PI / 2, 10, 0.9, 13 * atk, f.idx, WEAPON_INDEX.fireball, PF_PET, col || 0xff6a1a, 0.45, 0.45, 0, 1.3);
          }
          break;
        }
        case 3: { // 추적 화살
          f.petTimers[type] = t >= 0 ? 1.8 / stacks : 0.4;
          if (t < 0) break;
          const e = this.fighters[t];
          this.proj.spawn(px, py, Math.atan2(e.y - py, e.x - px), 13, 0.9, 11 * atk, f.idx, WEAPON_INDEX.homing, PF_PET | PF_HOMING, col || 0xd0306a, 0.9, 0.35, 0, 0);
          break;
        }
        case 4: { // 조준 방향
          f.petTimers[type] = 1.2 / stacks;
          if (!(f.aiming || f.firePose > 0)) { f.petTimers[type] = 0.15; break; }
          this.proj.spawn(px, py, f.aim, 18, 0.6, 10 * atk, f.idx, WEAPON_INDEX.bow, PF_PET, col || 0x111111, 0.9, 0.35, 0, 0);
          break;
        }
      }
    }
    // 수행 가시: 걸어간 자리에 덫
    if (st.walkSpikes > 0 && f.stillTime === 0) {
      f.walkTimer -= dt;
      if (f.walkTimer <= 0) {
        f.walkTimer = 0.22;
        this.haz.spawn(f.x - Math.cos(f.facing) * 0.5, f.y - Math.sin(f.facing) * 0.5, 3.5, 6 * st.atkMul * st.walkSpikes, f.idx, this.rng() * 6);
      }
    }
    // 둘레 가시: 주기적으로 내 주위에 원형 덫
    if (st.ringSpikes > 0) {
      f.ringTimer -= dt;
      if (f.ringTimer <= 0) {
        f.ringTimer = 2.5;
        const cnt = 8 + 2 * st.ringSpikes;
        for (let k = 0; k < cnt; k++) {
          const a = (k / cnt) * Math.PI * 2;
          this.haz.spawn(f.x + Math.cos(a) * 1.9, f.y + Math.sin(a) * 1.9, 1.6, 8 * st.atkMul * st.ringSpikes, f.idx, a);
        }
      }
    }
  }

  /** 가진 종자 종류 목록 (0 폭탄, 1 표창, 2 불공, 3 추적, 4 조준) */
  petList(f: Fighter): number[] {
    const out: number[] = [];
    for (let t = 0; t < 5; t++) if (PET_STACK[t](f.stats) > 0) out.push(t);
    return out;
  }

  petPos(f: Fighter, k = 0): [number, number] {
    const a = f.facing + Math.PI * 0.8 + k * 0.55;
    return [f.x + Math.cos(a) * 1.15, f.y + Math.sin(a) * 1.15 + Math.sin(this.time * 5 + k) * 0.08];
  }

  private separateFighters(): void {
    const fs = this.fighters;
    const q = this.q;
    for (const a of fs) {
      if (!a.alive) continue;
      const n = this.grid.query(a.x, a.y, q);
      for (let k = 0; k < n; k++) {
        const b = fs[q[k]];
        if (b.idx <= a.idx || !b.alive) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const r = a.radius + b.radius;
        const d2 = dx * dx + dy * dy;
        if (d2 < r * r && d2 > 1e-6) {
          const d = Math.sqrt(d2);
          const push = (r - d) * 0.5;
          const nx = dx / d, ny = dy / d;
          a.x -= nx * push; a.y -= ny * push;
          b.x += nx * push; b.y += ny * push;
        }
      }
    }
  }

  /** owner 기준 가장 가까운 적대 대상 (플레이어→적, 적→플레이어) */
  nearestHostile(owner: number, x: number, y: number, maxD: number): number {
    let best = -1;
    let bd = maxD * maxD;
    for (let i = 0; i < this.fighters.length; i++) {
      const e = this.fighters[i];
      if (!e.alive || !Game.hostile(owner, i)) continue;
      const d = (e.x - x) ** 2 + (e.y - y) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  // ───────────────────────── 공격 ─────────────────────────
  fire(f: Fighter, ang: number, dmgMul: number, rangeMul: number, isFollow: boolean): void {
    const w = WEAPONS[f.weapon];
    const s = f.stats;
    const nFront = 1 + s.front;
    // 앞 화살이 늘수록 발당 피해·사거리 감소 (하지만 총 피해는 계속 증가하도록 완만하게, 사거리는 최소 60%)
    const frontMul = 1 / (1 + 0.1 * (nFront - 1));
    // 분노: 체력이 적을수록 공격력 증가 (1스택 최대 +60%)
    const rage = s.rage > 0 ? 1 + 0.6 * s.rage * Math.max(0, 1 - f.hp / f.maxHp) : 1;
    const dmg = w.dmg * s.atkMul * dmgMul * rage;
    const range = w.range * s.rangeMul * rangeMul * Math.max(0.6, Math.pow(0.97, nFront - 1));
    // 부채꼴 폭은 최대 약 150도까지
    const spread = Math.min(w.kind === 'melee' ? 0.35 : 0.15, 2.6 / Math.max(1, nFront - 1));
    for (let i = 0; i < nFront; i++) this.emitAttack(f, w, ang + (i - (nFront - 1) / 2) * spread, dmg * frontMul, range);
    for (let k = 0; k < s.side; k++) {
      const off = (k - (s.side - 1) / 2) * 0.16;
      this.emitAttack(f, w, ang + Math.PI / 2 + off, dmg, range);
      this.emitAttack(f, w, ang - Math.PI / 2 + off, dmg, range);
    }
    for (let k = 0; k < s.back; k++) this.emitAttack(f, w, ang + Math.PI + (k - (s.back - 1) / 2) * 0.16, dmg, range);

    if (!isFollow) {
      f.cooldown = Math.max(0.06, w.cooldown * s.fireRateMul); // 공속 하한 0.06초
      f.followQueue = s.followUp;
      f.followTimer = 0.12;
      f.burstQueue = s.burst;
      f.burstIndex = 0;
      f.burstTimer = 0.08;
      f.spawnShield = 0;
      if (f.isPlayer) this.stats.shots++;
    }
    f.firePose = 0.3;
    if (f.isPlayer) this.audio.play('shoot');
    else if (this.nearPlayer(f.x, f.y, 12)) this.audio.play('shoot', 0.3);
  }

  private nearPlayer(x: number, y: number, r: number): boolean {
    const p = this.player;
    return (p.x - x) ** 2 + (p.y - y) ** 2 < r * r;
  }

  private emitAttack(f: Fighter, w: WeaponDef, ang: number, dmg: number, range: number): void {
    const s = f.stats;
    const ox = f.x + Math.cos(ang) * (f.radius + 0.15);
    const oy = f.y + Math.sin(ang) * (f.radius + 0.15);
    const color = f.isPlayer ? w.color : ENEMY_SHOT;
    switch (w.kind) {
      case 'proj': {
        let flags = 0;
        if (w.wallPass || s.wallPass) flags |= PF_WALLPASS;
        if (w.homing || s.homing) flags |= PF_HOMING;
        if (s.path === 1) flags |= PF_WAVE;
        else if (s.path === 2) flags |= PF_ZIGZAG;
        else if (s.path === 3) flags |= PF_SCURVE;
        else if (s.path === 4) flags |= PF_CURVE;
        else if (s.path === 5) flags |= PF_ORBIT;
        if (s.spikes > 0) flags |= PF_SPIKETRAIL;
        const speed = w.speed * s.projSpeedMul * (f.isPlayer ? 1 : 0.8);
        const life = (range / speed) * (s.path === 5 ? 1.6 : 1);
        const i = this.proj.spawn(ox, oy, ang, speed, life, dmg, f.idx, f.weapon, flags, color, w.size * s.sizeMul, w.hitRadius * s.sizeMul, w.pierce + s.pierce, w.aoe * Math.sqrt(s.sizeMul));
        if (i >= 0) {
          f.shotSide = -f.shotSide;
          this.proj.side[i] = f.shotSide; // 커브 방향
          if (s.path === 5) { this.proj.orbR[i] = f.radius + 0.4; this.proj.x[i] = f.x; this.proj.y[i] = f.y; }
        }
        break;
      }
      case 'melee':
        this.slash(f, ang, range * Math.sqrt(s.sizeMul), dmg, color);
        this.emitBolt(f, ox, oy, ang, 7 * s.rangeMul, dmg, color);
        break;
      case 'groundspike': {
        // 땅가시: 가시가 깔리는 줄 자체가 궤적(지그재그·S자 등)과 추적을 따름
        const speed = w.speed * s.projSpeedMul;
        let gflags = PF_VISUAL | PF_GROUNDSPIKE | PF_WALLPASS | this.pathFlags(s);
        if (s.homing) gflags |= PF_HOMING;
        const life = (range / speed) * (s.path === 5 ? 1.6 : 1);
        const gi = this.proj.spawn(ox, oy, ang, speed, life, dmg, f.idx, f.weapon, gflags, color, 1, 0, 0, 0);
        if (gi >= 0) {
          f.shotSide = -f.shotSide;
          this.proj.side[gi] = f.shotSide;
          if (s.path === 5) { this.proj.orbR[gi] = f.radius + 0.4; this.proj.x[gi] = f.x; this.proj.y[gi] = f.y; }
        }
        break;
      }
    }
  }

  private pathFlags(s: Stats): number {
    return s.path === 1 ? PF_WAVE : s.path === 2 ? PF_ZIGZAG : s.path === 3 ? PF_SCURVE : s.path === 4 ? PF_CURVE : s.path === 5 ? PF_ORBIT : 0;
  }

  /** 근접(광선검): 투사체 특성(궤적·저격·관통·추적·폭격·가시 흔적·벽 뚫기)이 하나라도 있으면 그 특성을 따르는 검기/광탄을 함께 날림 (피해 50%) */
  private emitBolt(f: Fighter, ox: number, oy: number, ang: number, range: number, dmg: number, color: number): void {
    const s = f.stats;
    const has = s.path > 0 || s.homing || s.spikes > 0 || s.blast > 0 || s.pierce > 0 || s.wallPass || s.projSpeedMul > 1.001;
    if (!has) return;
    let flags = PF_WALLPASS | this.pathFlags(s);
    if (s.homing) flags |= PF_HOMING;
    if (s.spikes > 0) flags |= PF_SPIKETRAIL;
    const speed = 17 * s.projSpeedMul;
    const life = (range / speed) * (s.path === 5 ? 1.6 : 1);
    const i = this.proj.spawn(ox, oy, ang, speed, life, dmg * 0.5, f.idx, f.weapon, flags, color, 1.0 * s.sizeMul, 0.4 * s.sizeMul, s.pierce, 0);
    if (i >= 0) {
      f.shotSide = -f.shotSide;
      this.proj.side[i] = f.shotSide;
      if (s.path === 5) { this.proj.orbR[i] = f.radius + 0.4; this.proj.x[i] = f.x; this.proj.y[i] = f.y; }
    }
  }

  private slash(f: Fighter, ang: number, range: number, dmg: number, color: number): void {
    const half = Math.PI / 3;
    for (const e of this.fighters) {
      if (!e.alive || !Game.hostile(f.idx, e.idx)) continue;
      const dx = e.x - f.x, dy = e.y - f.y;
      const d = Math.hypot(dx, dy);
      if (d > range + e.radius) continue;
      const da = Math.abs(angleDiff(Math.atan2(dy, dx), ang));
      if (da < half || d < 1.0) this.damage(e, dmg, f.idx, ang, true);
    }
    const i = this.proj.spawn(f.x, f.y, ang, 0, 0.16, 0, f.idx, f.weapon, PF_VISUAL, color, range, 0, 0, 0);
    if (i >= 0) this.proj.trail[i] = 2; // 2 = 베기 표시
    // 칼 휘두르기 애니메이션 (좌우 번갈아)
    if (this.time - f.swingAt > 0.05) { f.swingAt = this.time; f.swingSide = -f.swingSide; }
  }

  // ───────────────────────── 투사체 ─────────────────────────
  private updateProjectiles(dt: number): void {
    const p = this.proj;
    const q = this.q;
    for (let i = 0; i < p.count; i++) {
      p.t[i] += dt;
      p.life[i] -= dt;
      const flags = p.flags[i];
      const ownerIdx = p.owner[i];
      const owner = this.fighters[ownerIdx];

      if (flags & PF_VISUAL && !(flags & PF_GROUNDSPIKE)) {
        if (p.life[i] <= 0) { p.kill(i); i--; }
        continue;
      }

      let a = p.base[i];
      if (flags & PF_SPINNING) {
        p.vx[i] = 0; p.vy[i] = 0;
        p.spin[i] += dt * 18;
        if (((p.t[i] * 5) | 0) !== (((p.t[i] - dt) * 5) | 0)) { p.hitLo[i] = 0; p.hitHi[i] = 0; } // 0.2초마다 재타격
      } else {
        if (flags & PF_RETURN) {
          if (!owner.alive) { p.kill(i); i--; continue; }
          a = Math.atan2(owner.y - p.y[i], owner.x - p.x[i]);
          p.base[i] = a;
          if ((owner.x - p.x[i]) ** 2 + (owner.y - p.y[i]) ** 2 < 0.8) { p.kill(i); i--; continue; }
        } else if (flags & PF_HOMING) {
          const t = this.nearestHostile(ownerIdx, p.x[i], p.y[i], 7);
          if (t >= 0) {
            const e = this.fighters[t];
            const want = Math.atan2(e.y - p.y[i], e.x - p.x[i]);
            const d = angleDiff(want, a);
            const turn = (ownerIdx === 0 ? 5.5 : 1.1) * dt; // 적 유도는 약하게
            a += Math.max(-turn, Math.min(turn, d));
            p.base[i] = a;
          }
        }
        if (flags & PF_CURVE) { a += p.side[i] * 1.7 * dt; p.base[i] = a; } // 커브: 한쪽으로 계속 휨
        let va = a;
        if (flags & PF_WAVE) va += Math.sin(p.t[i] * 13) * 0.75; // 물결: 잔물결
        else if (flags & PF_ZIGZAG) va += (((p.t[i] * 7) | 0) % 2 ? 0.65 : -0.65); // 지그재그: 꺾임
        else if (flags & PF_SCURVE) va += Math.cos(p.t[i] * 4.2) * 0.95 * p.side[i]; // S자: 조준선을 가로지르며 크게 굽이침
        const sp = p.speed[i];
        p.vx[i] = Math.cos(va) * sp;
        p.vy[i] = Math.sin(va) * sp;
        if (flags & PF_ORBIT && owner.alive) {
          // 회전(행성): 주인 주위를 돌며 반지름이 점점 커짐
          p.orbR[i] += sp * 0.2 * dt;
          const r = p.orbR[i];
          p.base[i] += (sp / Math.max(1.2, r)) * 0.75 * dt;
          const tx = owner.x + Math.cos(p.base[i]) * r, ty = owner.y + Math.sin(p.base[i]) * r;
          p.vx[i] = (tx - p.x[i]) / dt;
          p.vy[i] = (ty - p.y[i]) / dt;
        }
        const wid = p.weapon[i];
        if (wid === WEAPON_INDEX.shuriken || wid === WEAPON_INDEX.boomerang || wid === WEAPON_INDEX.sickle) p.spin[i] += dt * 16;
      }
      const ppx = p.x[i], ppy = p.y[i];
      p.x[i] += p.vx[i] * dt;
      p.y[i] += p.vy[i] * dt;
      const x = p.x[i], y = p.y[i];
      // 빠른 투사체는 이동 경로 전체로 벽 검사 (한 번에 벽을 건너뛰지 않게)
      const fastHit = !(flags & PF_WALLPASS) && Math.abs(x - ppx) + Math.abs(y - ppy) > 0.5 && segmentBlocked(ppx, ppy, x, y, this.obstacles);

      if (flags & PF_GROUNDSPIKE) {
        p.trail[i] += p.speed[i] * dt;
        if (p.trail[i] >= 0.7) {
          p.trail[i] = 0;
          this.haz.spawn(x, y, 0.55, p.dmg[i], ownerIdx, this.rng() * 6);
          this.emit(x, y, 2, 0x777777, 2, 0.3, 0.1);
        }
        if (p.life[i] <= 0) { p.kill(i); i--; }
        continue;
      }
      if (flags & PF_SPIKETRAIL) {
        p.trail[i] += dt;
        if (p.trail[i] > 0.32) { // 가시 흔적: 0.32초마다 1개 (예전 0.16초의 절반 개수)
          p.trail[i] = 0;
          this.haz.spawn(x, y, 3.5, 7 * owner.stats.atkMul * owner.stats.spikes, ownerIdx, this.rng() * 6);
        }
      }

      const outArena = x * x + y * y > ARENA_R * ARENA_R;
      if (outArena || fastHit || (!(flags & PF_WALLPASS) && pointInRects(x, y, 0.05, this.obstacles))) {
        const b = WEAPONS[p.weapon[i]].behavior;
        if ((b === 'explode' || b === 'cross') && !(flags & PF_CROSSJET)) this.explode(i);
        else this.emit(x, y, 3, 0x555555, 3, 0.25, 0.1);
        if (b === 'boomerang' && !(flags & PF_RETURN) && !outArena) {
          p.flags[i] |= PF_RETURN | PF_WALLPASS; p.hitLo[i] = 0; p.hitHi[i] = 0; p.life[i] = 3;
        } else { p.kill(i); i--; continue; }
      }

      const n = this.grid.query(x, y, q);
      let dead = false;
      const hr = p.hitR[i];
      for (let k = 0; k < n; k++) {
        const e = this.fighters[q[k]];
        if (!e.alive || !Game.hostile(ownerIdx, e.idx)) continue;
        if (wasHit(p.hitLo, p.hitHi, i, e.idx)) continue;
        const dx = e.x - x, dy = e.y - y;
        const rr = e.radius + hr;
        if (dx * dx + dy * dy > rr * rr) continue;
        const b = WEAPONS[p.weapon[i]].behavior;
        if ((b === 'explode' || b === 'cross') && !(flags & PF_CROSSJET)) {
          this.explode(i);
          dead = true;
          break;
        }
        markHit(p.hitLo, p.hitHi, i, e.idx);
        this.damage(e, p.dmg[i], ownerIdx, Math.atan2(p.vy[i], p.vx[i]), true);
        if (owner.stats.blast > 0 && !(flags & PF_PET)) this.smallBlast(x, y, p.dmg[i] * 0.3 * owner.stats.blast, ownerIdx, 0.9 + 0.3 * owner.stats.blast, e.idx);
        if (p.pierce[i] <= 0) { dead = true; break; }
        p.pierce[i]--;
      }
      if (dead) { p.kill(i); i--; continue; }

      if (p.life[i] <= 0) {
        const b = WEAPONS[p.weapon[i]].behavior;
        if (flags & PF_CROSSJET) { p.kill(i); i--; continue; }
        if (b === 'boomerang' && !(flags & PF_RETURN)) {
          p.flags[i] |= PF_RETURN | PF_WALLPASS; p.hitLo[i] = 0; p.hitHi[i] = 0; p.life[i] = 3;
        } else if (b === 'spinEnd' && !(flags & PF_SPINNING)) {
          p.flags[i] |= PF_SPINNING; p.life[i] = 0.6; p.hitLo[i] = 0; p.hitHi[i] = 0;
        } else {
          if (b === 'explode' || b === 'cross') this.explode(i);
          p.kill(i); i--;
        }
      }
    }
  }

  /** 폭격: 명중 지점 작은 폭발 (직격 대상 제외) */
  private smallBlast(x: number, y: number, dmg: number, owner: number, r: number, skip: number): void {
    for (const e of this.fighters) {
      if (!e.alive || e.idx === skip || !Game.hostile(owner, e.idx)) continue;
      const dx = e.x - x, dy = e.y - y;
      if (dx * dx + dy * dy < (r + e.radius) ** 2) this.damage(e, dmg, owner, Math.atan2(dy, dx), false);
    }
    this.emitRing(x, y, 8, 0xff8a30, r * 4, 0.22, 0.11);
  }

  private explode(i: number): void {
    const p = this.proj;
    const x = p.x[i], y = p.y[i];
    const r = p.aoe[i] || 1.5;
    const owner = p.owner[i];
    const w = WEAPONS[p.weapon[i]];
    for (const e of this.fighters) {
      if (!e.alive || !Game.hostile(owner, e.idx)) continue;
      const dx = e.x - x, dy = e.y - y;
      if (dx * dx + dy * dy < (r + e.radius) ** 2) this.damage(e, p.dmg[i], owner, Math.atan2(dy, dx), true);
    }
    const col = w.behavior === 'cross' || w.id === 'fireball' ? 0xff7a1a : 0x333333;
    this.emitRing(x, y, 22, col, r * 4.5, 0.35, 0.16);
    this.emit(x, y, 10, 0xffc040, 5, 0.3, 0.14);
    if (w.behavior === 'cross') {
      for (let k = 0; k < 4; k++) {
        this.proj.spawn(x, y, (k * Math.PI) / 2, 15, 0.32, p.dmg[i] * 0.9, owner, p.weapon[i], PF_WALLPASS | PF_CROSSJET, 0xff6a1a, 0.9, 0.4, 99, 0);
      }
    }
    if (this.nearPlayer(x, y, 16)) this.audio.play('explode', this.nearPlayer(x, y, 6) ? 1 : 0.4);
  }

  // ───────────────────────── 피해 / 처치 ─────────────────────────
  private reflecting = false;
  lastEliteSkills: string[] = [];

  damage(e: Fighter, amount: number, attacker: number, ang: number, canCrit: boolean, trap = false): void {
    if (!e.alive || e.spawnShield > 0) return;
    if (trap) amount *= e.stats.trapTakenMul; // 스파이크 슈즈
    const a = attacker >= 0 ? this.fighters[attacker] : null;
    let crit = false;
    if (canCrit && a && a.stats.critChance > 0 && this.rng() < Math.min(1, a.stats.critChance)) {
      amount *= 2 + Math.max(0, a.stats.critChance - 1); // 100%를 넘은 치명타 확률은 치명타 피해 배율로 전환
      crit = true;
    }
    amount *= e.stats.dmgTakenMul;
    e.hp -= amount;
    e.hitFlash = 0.1;
    if (attacker >= 0) { e.lastAttacker = attacker; e.lastHurt = this.time; }
    const cs = Math.cos(ang), sn = Math.sin(ang);
    this.emitDir(e.x, e.y, crit ? 9 : 5, crit ? 0xe8202a : INK, cs, sn, 6, 0.3, crit ? 0.16 : 0.11);
    if (e.isPlayer) { this.shake = Math.min(1, this.shake + 0.3); this.audio.play('hurt'); }
    else if (a?.isPlayer) this.audio.play('hit');
    // 반사 피해
    if (e.stats.reflect > 0 && a && a.alive && !this.reflecting) {
      this.reflecting = true;
      this.damage(a, amount * e.stats.reflect, e.idx, ang + Math.PI, false);
      this.reflecting = false;
    }
    if (e.hp <= 0) {
      // 부활
      if (e.stats.revive - e.revivesUsed > 0) {
        e.revivesUsed++;
        e.hp = e.maxHp * 0.5;
        e.spawnShield = 2;
        this.emitRing(e.x, e.y, 30, 0xf2c230, 8, 0.6, 0.15);
        if (e.isPlayer) { this.ev.onToast('부활!'); this.audio.play('level'); }
        return;
      }
      this.killFighter(e, attacker);
    }
  }

  private killFighter(e: Fighter, attacker: number): void {
    e.alive = false;
    e.hp = 0;
    e.deathTime = this.time;
    for (let s = 0; s < 2; s++) {
      const a = this.rng() * Math.PI * 2;
      this.parts.spawn(e.x, e.y, Math.cos(a) * 5, Math.sin(a) * 5, 1.4, 0.7, INK, 2.5, 1);
    }
    this.emitRing(e.x, e.y, e.elite ? 40 : 22, INK, 9, 0.6, 0.16);
    this.emit(e.x, e.y, e.elite ? 30 : 12, e.accent, 6, 0.7, 0.13);
    if (e.isPlayer) {
      this.audio.play('die');
      this.shake = 1;
      return;
    }
    // 적 처치: 경험치 구슬 + 하트(항상 1개). 내가 잡으면 경험치 즉시 추가
    const t = this.time;
    const orbs = e.boss ? 40 : e.elite ? 14 : 3;
    const value = (4 + t / 30) * (e.elite ? 2 : 1);
    for (let i = 0; i < orbs; i++) {
      const a = this.rng() * Math.PI * 2;
      const sp = 2 + this.rng() * 4;
      this.picks.spawn(e.x, e.y, PK_ORB, value, Math.cos(a) * sp, Math.sin(a) * sp);
    }
    const ha = this.rng() * Math.PI * 2;
    if (this.picks.spawn(e.x, e.y, PK_HEART, e.boss ? 120 : e.elite ? 40 : 10, Math.cos(ha) * 2.5, Math.sin(ha) * 2.5) >= 0) this.stats.hearts++;
    const killer = attacker >= 0 ? this.fighters[attacker] : null;
    if (attacker === 0) this.addXp(this.player, (12 + t / 12) * (e.boss ? 25 : e.elite ? 5 : 1)); // 처치 경험치
    if (e.elite) {
      this.picks.spawn(e.x, e.y, PK_CRATE, 0); // 정예는 레벨업 상자를 떨굼 (보스는 3개)
      if (e.boss) { this.picks.spawn(e.x + 1.4, e.y, PK_CRATE, 0); this.picks.spawn(e.x - 1.4, e.y, PK_CRATE, 0); }
      this.ev.onFeed({ killer: killer ? (killer.isPlayer ? '나' : killer.name || '졸라맨') : '?', victim: e.name, weapon: killer ? WEAPONS[killer.weapon].name : '', mine: attacker === 0 });
    }
    if (attacker === 0) {
      this.player.kills++;
      this.stats.kills++;
    } else if (killer && killer.alive && !killer.isPlayer) {
      // 적이 적을 잡으면 조금 강해짐 (최대 5번): 회복 + 공격력·체력·크기 증가
      this.stats.infights++;
      if (killer.level < killer.baseLevel + 5) {
        killer.level++;
        killer.stats.atkMul *= 1.1;
        killer.maxHp = Math.round(killer.maxHp * 1.12);
        killer.radius = Math.min(killer.elite ? 1.1 : 0.85, killer.radius + 0.05);
      }
      killer.hp = Math.min(killer.maxHp, killer.hp + killer.maxHp * 0.35);
      this.emitRing(killer.x, killer.y, 10, 0xe8483b, 4, 0.4, 0.1);
    }
    if (attacker === 0) this.audio.play('kill');
  }

  addXp(f: Fighter, v: number): void {
    if (f.level >= MAX_LEVEL || !f.isPlayer) return;
    f.xp += v * f.stats.xpMul;
    while (f.xp >= f.xpNext && f.level < MAX_LEVEL) {
      f.xp -= f.xpNext;
      f.level++;
      f.xpNext = xpFor(f.level);
      f.hp = Math.min(f.maxHp, f.hp + 10);
      f.pendingLevels++;
      this.emitRing(f.x, f.y, 16, 0xf0b400, 6, 0.5, 0.12);
    }
    if (f.level >= MAX_LEVEL) f.xp = 0;
  }

  /** 경험치 소모 없이 레벨 +1 (레벨업 상자) */
  grantLevel(f: Fighter): void {
    f.level++;
    f.xpNext = xpFor(f.level);
    f.hp = Math.min(f.maxHp, f.hp + 10);
    f.pendingLevels++;
    this.emitRing(f.x, f.y, 16, 0xf0b400, 6, 0.5, 0.12);
  }

  chooseSkill(index: number): void {
    if (this.state !== 'levelup') return;
    const s = this.levelChoices[index];
    if (!s) return;
    if (s.id.startsWith('weapon:')) {
      setWeapon(this.player, WEAPON_INDEX[s.id.slice(7)]);
      this.ev.onToast(`무기 교체: ${WEAPONS[this.player.weapon].name}`);
    } else learnSkill(this.player, s.id);
    this.player.pendingLevels--;
    this.audio.play('click');
    this.levelChoices = [];
    this.state = 'playing';
  }

  // ───────────────────────── 장판 / 픽업 / 파티클 ─────────────────────────
  private updateHazards(dt: number): void {
    const h = this.haz;
    const q = this.q;
    for (let i = 0; i < h.count; i++) {
      h.life[i] -= dt;
      h.grow[i] = Math.min(1, h.grow[i] + dt * 10);
      if (h.life[i] <= 0) { h.kill(i); i--; continue; }
      const n = this.grid.query(h.x[i], h.y[i], q);
      for (let k = 0; k < n; k++) {
        const e = this.fighters[q[k]];
        if (!e.alive || !Game.hostile(h.owner[i], e.idx)) continue;
        if (wasHit(h.hitLo, h.hitHi, i, e.idx)) continue;
        const dx = e.x - h.x[i], dy = e.y - h.y[i];
        if (dx * dx + dy * dy < (e.radius + 0.35) ** 2) {
          markHit(h.hitLo, h.hitHi, i, e.idx);
          this.damage(e, h.dmg[i], h.owner[i], Math.atan2(dy, dx), false, true);
        }
      }
    }
  }

  /** 픽업은 플레이어만 줍는다 */
  private updatePickups(dt: number): void {
    const pk = this.picks;
    const f = this.player;
    for (let i = 0; i < pk.count; i++) {
      pk.age[i] += dt;
      const kind = pk.kind[i];
      if ((kind === PK_HEART && pk.age[i] > 25) || (kind === PK_ORB && pk.age[i] > 60)) { pk.kill(i); i--; continue; } // 오래된 건 정리
      if (pk.vx[i] !== 0 || pk.vy[i] !== 0) {
        pk.x[i] += pk.vx[i] * dt;
        pk.y[i] += pk.vy[i] * dt;
        const d = Math.exp(-dt * 5);
        pk.vx[i] *= d; pk.vy[i] *= d;
        if (Math.abs(pk.vx[i]) + Math.abs(pk.vy[i]) < 0.05) pk.vx[i] = pk.vy[i] = 0;
      }
      if (pk.age[i] < 0.35 || !f.alive) continue;
      const dx = f.x - pk.x[i], dy = f.y - pk.y[i];
      const d2 = dx * dx + dy * dy;
      const magnet = (kind === PK_CRATE ? 0 : kind === PK_HEART ? 3.0 : kind === PK_CRYSTAL ? 3.5 : 9.0) * f.stats.magnet; // 처치 구슬은 멀리서도 빨려옴, 크리스탈은 가까이 가야 함 (자석 스킬로 확대)
      if (d2 < magnet * magnet && d2 > 0.0001 && !(kind === PK_HEART && f.hp >= f.maxHp)) {
        const d = Math.sqrt(d2);
        const pull = (kind === PK_HEART ? 12 : 18) * Math.sqrt(f.stats.magnet) * dt; // 자석이 셀수록 빨리 끌려옴
        pk.x[i] += (dx / d) * Math.min(d, pull);
        pk.y[i] += (dy / d) * Math.min(d, pull);
      }
      if (d2 < (f.radius + 0.4) ** 2) {
        if (kind === PK_CRATE) {
          // 레벨업 상자: 경험치와 상관없이 레벨만 +1 (모아둔 경험치는 그대로 유지)
          if (f.level >= MAX_LEVEL) continue;
          this.grantLevel(f);
          this.ev.onToast('레벨업 상자 획득!');
        } else if (kind === PK_HEART) {
          if (f.hp >= f.maxHp) continue; // 체력 가득이면 남겨둠
          f.hp = Math.min(f.maxHp, f.hp + pk.value[i] * f.stats.heartHeal);
          this.audio.play('pickup');
        } else {
          this.addXp(f, pk.value[i]);
          this.audio.play('pickup', 0.4);
        }
        this.emit(pk.x[i], pk.y[i], 3, kind === PK_HEART ? 0xe8202a : 0xf0b400, 2.5, 0.25, 0.09);
        pk.kill(i); i--;
      }
    }
  }

  private updateParticles(dt: number): void {
    const p = this.parts;
    for (let i = 0; i < p.count; i++) {
      p.life[i] -= dt;
      if (p.life[i] <= 0) { p.kill(i); i--; continue; }
      const d = Math.exp(-dt * p.drag[i]);
      p.vx[i] *= d;
      p.vy[i] *= d;
      p.x[i] += p.vx[i] * dt;
      p.y[i] += p.vy[i] * dt;
      if (p.shape[i] === 1) p.rot[i] += dt * 9;
    }
  }

  /** 파티클 방출: 품질 배율(quality)로 개수 자동 조절 */
  emit(x: number, y: number, n: number, color: number, speed: number, life: number, size: number): void {
    const m = Math.ceil(n * this.quality);
    for (let k = 0; k < m; k++) {
      const a = this.rng() * Math.PI * 2;
      const s = speed * (0.3 + this.rng() * 0.7);
      this.parts.spawn(x, y, Math.cos(a) * s, Math.sin(a) * s, life * (0.6 + this.rng() * 0.6), size, color);
    }
  }

  private emitDir(x: number, y: number, n: number, color: number, cs: number, sn: number, speed: number, life: number, size: number): void {
    const m = Math.ceil(n * this.quality);
    for (let k = 0; k < m; k++) {
      const s = speed * (0.4 + this.rng() * 0.6);
      const jx = (this.rng() - 0.5) * 0.9, jy = (this.rng() - 0.5) * 0.9;
      this.parts.spawn(x, y, (cs + jx) * s, (sn + jy) * s, life * (0.6 + this.rng() * 0.6), size, color, 5);
    }
  }

  private emitRing(x: number, y: number, n: number, color: number, speed: number, life: number, size: number): void {
    const m = Math.ceil(n * this.quality);
    for (let k = 0; k < m; k++) {
      const a = (k / m) * Math.PI * 2 + this.rng() * 0.2;
      const s = speed * (0.8 + this.rng() * 0.3);
      this.parts.spawn(x, y, Math.cos(a) * s, Math.sin(a) * s, life, size, color, 4);
    }
  }

  /** 디버그/스트레스용: 대량 파티클 */
  stress(n: number): void {
    const p = this.player;
    for (let k = 0; k < n; k++) {
      const a = this.rng() * Math.PI * 2;
      const s = 2 + this.rng() * 10;
      this.parts.spawn(p.x, p.y, Math.cos(a) * s, Math.sin(a) * s, 1.5 + this.rng() * 1.5, 0.08 + this.rng() * 0.1, this.rng() < 0.5 ? INK : 0xf0b400, 1);
    }
  }

  // ───────────────────────── 종료 / 레벨업 ─────────────────────────
  private checkEnd(dt: number): void {
    const p = this.player;
    if (this.state === 'playing') {
      if (!p.alive) {
        this.endTimer = 1.1;
        this.state = 'dead';
        return;
      }
      if (p.pendingLevels > 0) {
        this.levelChoices = rollChoices(p, this.rng);
        if (this.levelChoices.length === 0) { p.pendingLevels = 0; return; }
        this.state = 'levelup';
        this.audio.play('level');
        this.ev.onLevelUp(this.levelChoices);
      }
    } else if (this.state === 'dead' && this.endTimer > 0) {
      this.endTimer -= dt;
      if (this.endTimer <= 0) this.ev.onEnd();
    }
  }

  skillDef(id: string): SkillDef {
    return SKILL_INDEX[id];
  }
}

export function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function lerpAngle(a: number, b: number, t: number): number {
  return a + angleDiff(b, a) * t;
}

export { PK_CRATE, PK_CRYSTAL, PK_HEART, PK_ORB };
