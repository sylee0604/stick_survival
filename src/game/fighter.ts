import { baseStats, SKILL_INDEX, SKILLS, type SkillDef } from '../data/skills';
import { WEAPONS } from '../data/weapons';
import type { BotBrain, Fighter } from './types';
import { MAX_FIGHTERS } from './types';

export const BASE_HP = 120;
export const BASE_SPEED = 6.2;
export const MAX_LEVEL = Infinity; // 레벨 상한 없음

export function createFighter(idx: number, isPlayer: boolean, name: string, accent: number, weapon: number, bot: BotBrain | null): Fighter {
  return {
    idx, isPlayer, elite: false, boss: false, name, accent,
    x: 0, y: 0, vx: 0, vy: 0, radius: 0.6,
    hp: BASE_HP, maxHp: BASE_HP, alive: true,
    facing: 0, aim: 0, weapon, cooldown: 0.5,
    level: 1, baseLevel: 1, xp: 0, xpNext: xpFor(1), kills: 0,
    skills: {}, stats: baseStats(),
    stillTime: 0, walkPhase: 0, hitFlash: 0, firePose: 0, aiming: false, swingAt: -9, swingSide: 1,
    followQueue: 0, followTimer: 0, petTimer: 2,
    burstQueue: 0, burstTimer: 0, burstIndex: 0, petTimers: new Float32Array(5).fill(1.5), walkTimer: 0, ringTimer: 2, revivesUsed: 0, shotSide: 1,
    spawnShield: 3, satHit: new Float32Array(MAX_FIGHTERS), lastAttacker: -1, lastHurt: -99,
    pendingLevels: 0, bot, deathTime: 0, zoneTick: 0,
  };
}

export function xpFor(level: number): number {
  // 이전(40 + 24L + 1.5L²)보다 모든 레벨에서 낮음: Lv1 29(←64), Lv10 178(←430), Lv20 458(←1120)
  return Math.round(18 + level * 10 + level * level * 0.6);
}

export function recomputeStats(f: Fighter): void {
  const s = baseStats();
  for (const id in f.skills) {
    const def = SKILL_INDEX[id];
    for (let k = 0; k < f.skills[id]; k++) def.apply(s);
  }
  f.stats = s;
  // 하한 1: 생명 교환을 계속 먹어 스스로 핸디캡을 걸 수 있음
  const newMax = Math.max(1, BASE_HP + s.maxHpBonus + WEAPONS[f.weapon].hpBonus);
  const diff = newMax - f.maxHp;
  f.maxHp = newMax;
  if (diff > 0) f.hp += diff;
  f.hp = Math.min(f.hp, f.maxHp);
}

const PATHS = ['wave', 'zigzag', 'scurve', 'curve', 'orbit'];
// 무기 때문에 효과가 '완전히 똑같은' 경우만 제외 (근접·레이저는 투사체 특성이 검기/광탄에 적용되므로 제외 안 함)
const EXCLUDE: Record<string, string[]> = {
  boomerang: ['pierce'],
  spinEnd: ['pierce', 'wallpass'],
  explode: ['pierce'],
  cross: ['pierce', 'wallpass'],
};

export function availableSkills(f: Fighter): SkillDef[] {
  const w = WEAPONS[f.weapon];
  const ex = new Set<string>([...(EXCLUDE[w.kind] ?? []), ...(EXCLUDE[w.behavior] ?? [])]);
  if (w.wallPass && w.kind === 'proj') ex.add('wallpass');
  if (w.pierce >= 99 && w.kind === 'proj') ex.add('pierce'); // 이미 모두 관통하는 투사체 무기
  if (w.homing) ex.add('follower');
  // 궤적은 지금 가진 것만 제외 (다른 궤적은 교체용으로 계속 나옴)
  if (!f.isPlayer) for (const id of ['revive', 'xp', 'heart', 'magnet', 'exchange']) ex.add(id); // 정예에게 의미 없는 스킬
  return SKILLS.filter((s) => !ex.has(s.id) && (f.skills[s.id] ?? 0) < s.max && (f.isPlayer || s.botWeight > 0));
}

export const WEAPON_CARD_EVERY = 5; // 5번째 레벨업마다 무기 교체 카드
export const PATH_CARD_EVERY = 10; // 10번째 레벨업마다 궤적(투사체 형태) 카드

/** 무기 교체 카드 (id: 'weapon:<무기 id>') */
export function weaponCard(wi: number): SkillDef {
  const w = WEAPONS[wi];
  return { id: 'weapon:' + w.id, name: `무기 교체: ${w.name}`, tag: '무기', desc: `${w.desc} (모은 스킬은 그대로 유지)`, max: 1, botWeight: 0, apply: () => {} };
}

/**
 * 레벨업 카드 3장 (플레이어):
 * - 기본: 투사체 특성(공격 속성) 1장 + 능력치 1장 + 덫·위성·종자·방어·특수 1장
 * - 5번째 레벨업마다: 마지막 칸이 무기 교체 카드
 * - 10번째 레벨업마다: 첫 칸이 궤적 카드 (그 외에는 궤적 카드가 나오지 않음)
 */
export function rollChoices(f: Fighter, rng: () => number, n = 3): SkillDef[] {
  const all = availableSkills(f);
  if (!f.isPlayer || n !== 3) return rollFrom(f, all, rng, n);
  const lv = f.level - f.pendingLevels + 1; // 이번 카드가 해당하는 레벨
  const pathTurn = lv % PATH_CARD_EVERY === 0;
  const weaponTurn = lv % WEAPON_CARD_EVERY === 0;
  const pool = pathTurn ? all : all.filter((s) => s.tag !== '궤적');
  const out: SkillDef[] = [];
  const take = (src: SkillDef[]) => {
    const left = src.filter((s) => !out.includes(s));
    const c = rollFrom(f, left, rng, 1)[0];
    if (c) out.push(c);
  };
  const paths = pool.filter((s) => s.tag === '궤적');
  if (pathTurn && paths.length) take(paths);
  else take(pool.filter((s) => s.tag === '공격 속성'));
  take(pool.filter((s) => s.tag === '능력치'));
  if (weaponTurn) {
    const others = WEAPONS.map((_, i) => i).filter((i) => i !== f.weapon);
    out.push(weaponCard(others[Math.floor(rng() * others.length)]));
  } else take(pool.filter((s) => ['덫', '위성', '종자', '방어', '특수'].includes(s.tag)));
  while (out.length < 3) {
    const before = out.length;
    take(pool);
    if (out.length === before) break;
  }
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

function rollFrom(f: Fighter, src: SkillDef[], rng: () => number, n: number): SkillDef[] {
  const pool = [...src];
  const out: SkillDef[] = [];
  while (out.length < n && pool.length > 0) {
    let pick = 0;
    // 플레이어: 사거리·이동속도·경험치 2배
    const weight = (s: SkillDef) => (f.isPlayer ? (['range', 'speed', 'xp'].includes(s.id) ? 2 : 1) : Math.max(1, s.botWeight));
    let total = 0;
    for (const s of pool) total += weight(s);
    let r = rng() * total;
    for (let i = 0; i < pool.length; i++) {
      r -= weight(pool[i]);
      if (r <= 0) { pick = i; break; }
    }
    out.push(pool[pick]);
    pool.splice(pick, 1);
  }
  return out;
}

export function learnSkill(f: Fighter, id: string): void {
  if (PATHS.includes(id)) for (const p of PATHS) delete f.skills[p]; // 궤적은 교체
  f.skills[id] = (f.skills[id] ?? 0) + 1;
  recomputeStats(f);
}

/** 무기를 바꿀 때 새 무기와 안 맞는 스킬은 남겨두되 효과만 무시되도록 그대로 둔다 */
export function setWeapon(f: Fighter, weapon: number): void {
  f.weapon = weapon;
  f.cooldown = Math.min(f.cooldown, 0.3);
  if (f.isPlayer) recomputeStats(f);
}
