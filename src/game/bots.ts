import { WEAPONS } from '../data/weapons';
import { learnSkill, rollChoices } from './fighter';
import type { Game } from './game';
import { PK_CRATE, PK_HEART } from './pools';
import { segmentBlocked } from './world';
import type { BotBrain, Fighter } from './types';

export function makeBrain(rng: () => number): BotBrain {
  return {
    think: rng() * 0.2, target: -1, strafe: rng() < 0.5 ? 1 : -1, strafeTimer: 1,
    moveX: 0, moveY: 0, aimErr: 0, stuckTimer: 0, detour: 0, wantFire: false,
    skill: 0.25 + rng() * 0.45,
  };
}

export function botPickSkill(g: Game, f: Fighter): void {
  const c = rollChoices(f, g.rng, 3);
  if (c.length) learnSkill(f, c[0].id);
}

export function updateBot(g: Game, f: Fighter, dt: number): void {
  const b = f.bot!;
  const w = WEAPONS[f.weapon];
  const range = w.range * f.stats.rangeMul;
  const canPass = w.wallPass || f.stats.wallPass || w.kind === 'melee';
  b.think -= dt;
  b.strafeTimer -= dt;
  if (b.strafeTimer <= 0) { b.strafe = -b.strafe; b.strafeTimer = 0.8 + g.rng() * 1.6; }

  if (b.think <= 0) {
    b.think = 0.12 + g.rng() * 0.1;
    think(g, f, b, range, canPass);
  }

  // 막혔으면 잠깐 우회
  let mx = b.moveX, my = b.moveY;
  if (b.detour > 0) {
    b.detour -= dt;
    const t = mx;
    mx = -my * b.strafe;
    my = t * b.strafe;
  }
  const len = Math.hypot(mx, my);
  if (len > 1) { mx /= len; my /= len; }

  const px = f.x, py = f.y;
  // 조준 (예측 사격)
  if (b.target >= 0) {
    const e = g.fighters[b.target];
    if (e.alive) {
      const d = Math.hypot(e.x - f.x, e.y - f.y);
      const sp = w.speed > 0 ? w.speed * f.stats.projSpeedMul : 1e6;
      const lead = (d / sp) * b.skill;
      const ax = e.x + e.vx * lead, ay = e.y + e.vy * lead;
      f.aim = Math.atan2(ay - f.y, ax - f.x) + b.aimErr;
    } else b.target = -1;
  }
  f.aiming = b.wantFire && b.target >= 0;
  g.moveFighter(f, mx, my, dt);
  if (len > 0.3 && Math.hypot(f.x - px, f.y - py) < dt * 1.2) {
    b.stuckTimer += dt;
    if (b.stuckTimer > 0.25) { b.detour = 0.6; b.stuckTimer = 0; }
  } else b.stuckTimer = 0;

  if (b.wantFire && b.target >= 0 && f.cooldown <= 0) g.fire(f, f.aim, 1, 1, false);
}

function think(g: Game, f: Fighter, b: BotBrain, range: number, canPass: boolean): void {
  const z = g.zone;
  // 1) 표적 고르기: 사거리 근처 + 시야 있는 적, 약한 적 우선
  // 초반엔 파밍 위주(교전 거리 짧음), 시간이 갈수록 공격적
  const engage = Math.min(14, 4 + g.time / 9) + (f.hp / f.maxHp < 0.4 ? -2 : 0);
  const revenge = g.time - f.lastHurt < 2 && f.lastAttacker >= 0 && g.fighters[f.lastAttacker].alive ? f.lastAttacker : -1;
  let best = -1;
  let bestScore = Infinity;
  for (const e of g.fighters) {
    if (!e.alive || e === f) continue;
    const d = Math.hypot(e.x - f.x, e.y - f.y);
    if (d > engage && e.idx !== revenge) continue;
    const blocked = !canPass && segmentBlocked(f.x, f.y, e.x, e.y, g.obstacles);
    const score = d + (blocked ? 8 : 0) + (e.hp / e.maxHp) * 4 + (e.spawnShield > 0 ? 20 : 0) - (e.idx === revenge ? 10 : 0);
    if (score < bestScore) { bestScore = score; best = e.idx; }
  }
  b.target = best;

  let mx = 0, my = 0;
  // 2) 구역: 줄어들 예정이면 다음 구역 중심으로
  const soon = z.shrinking || z.timer < 9;
  const zx = soon ? z.toCx : z.cx, zy = soon ? z.toCy : z.cy;
  const zr = soon ? Math.min(z.r, z.toR) : z.r;
  const dzx = zx - f.x, dzy = zy - f.y;
  const dz = Math.hypot(dzx, dzy);
  let zonePressure = 0;
  if (dz > zr * 0.8 - 1) {
    zonePressure = Math.min(2, (dz - zr * 0.8 + 1) / 3 + 0.5);
    mx += (dzx / (dz || 1)) * zonePressure;
    my += (dzy / (dz || 1)) * zonePressure;
  }

  b.wantFire = false;
  if (best >= 0) {
    const e = g.fighters[best];
    const dx = e.x - f.x, dy = e.y - f.y;
    const d = Math.hypot(dx, dy) || 1;
    const nx = dx / d, ny = dy / d;
    const w = WEAPONS[f.weapon];
    const want = w.kind === 'melee' ? 1.3 : range * (0.55 + 0.25 * (1 - b.skill));
    let radial = d > want + 1 ? 1 : d < want - 1.5 ? -0.8 : 0;
    const weak = f.hp / f.maxHp < 0.3 && e.hp > f.hp;
    if (weak) radial = -1.2;
    mx += nx * radial - ny * b.strafe * 0.8;
    my += ny * radial + nx * b.strafe * 0.8;
    const blocked = !canPass && segmentBlocked(f.x, f.y, e.x, e.y, g.obstacles);
    b.wantFire = d < range * 0.95 && !blocked && e.spawnShield <= 0;
    b.aimErr = (g.rng() - 0.5) * 0.8 * (1 - b.skill);
  } else if (zonePressure < 0.8) {
    // 3) 줍기: 상자(무기 업글 판단은 단순화) / 하트(체력 낮을 때) / 경험치
    const pk = g.picks;
    let bi = -1, bd = 14 * 14;
    for (let i = 0; i < pk.count; i++) {
      const kind = pk.kind[i];
      if (kind === PK_HEART && f.hp > f.maxHp * 0.7) continue;
      if (kind === PK_CRATE && (pk.weapon[i] === f.weapon || g.rng() < 0.5)) continue;
      const d = (pk.x[i] - f.x) ** 2 + (pk.y[i] - f.y) ** 2 - (kind === PK_HEART ? 30 : 0);
      if (d < bd) { bd = d; bi = i; }
    }
    if (bi >= 0) {
      const dx = pk.x[bi] - f.x, dy = pk.y[bi] - f.y;
      const d = Math.hypot(dx, dy) || 1;
      mx += dx / d; my += dy / d;
    } else {
      const pull = soon ? 0.6 : 0.1;
      mx += (dzx / (dz || 1)) * pull + Math.cos(g.time * 0.4 + f.idx * 1.7) * 0.6;
      my += (dzy / (dz || 1)) * pull + Math.sin(g.time * 0.4 + f.idx * 1.7) * 0.6;
    }
  }
  b.moveX = mx;
  b.moveY = my;
  // 시간이 지날수록 조금씩 정확해짐
  b.skill = Math.min(0.95, b.skill + 0.002);
}
