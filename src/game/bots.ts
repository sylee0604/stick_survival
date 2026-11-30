import { WEAPONS } from '../data/weapons';
import type { Game } from './game';
import { segmentBlocked } from './world';
import type { BotBrain, Fighter } from './types';

export function makeBrain(rng: () => number): BotBrain {
  return {
    think: rng() * 0.2, target: -1, strafe: rng() < 0.5 ? 1 : -1, strafeTimer: 1,
    moveX: 0, moveY: 0, aimErr: 0, stuckTimer: 0, detour: 0, wantFire: false,
    skill: 0.25 + rng() * 0.35,
  };
}

/** 적 AI (난전): 가까운 상대·반격 대상을 노림, 사거리 유지 + 옆걸음. 플레이어는 화면 안에서만 쏨 */
export function updateBot(g: Game, f: Fighter, dt: number): void {
  const b = f.bot!;
  const w = WEAPONS[f.weapon];
  const range = w.range * f.stats.rangeMul;
  const canPass = w.wallPass || w.kind === 'melee';
  b.think -= dt;
  b.strafeTimer -= dt;
  if (b.strafeTimer <= 0) { b.strafe = -b.strafe; b.strafeTimer = 0.8 + g.rng() * 1.6; }
  if (b.think <= 0) {
    b.think = 0.15 + g.rng() * 0.1;
    think(g, f, b, range, canPass);
  }

  let mx = b.moveX, my = b.moveY;
  if (b.detour > 0) {
    b.detour -= dt;
    const t = mx;
    mx = -my * b.strafe;
    my = t * b.strafe;
  }
  const len = Math.hypot(mx, my);
  if (len > 1) { mx /= len; my /= len; }

  const tg = b.target >= 0 ? g.fighters[b.target] : null;
  if (tg && tg.alive) {
    const d = Math.hypot(tg.x - f.x, tg.y - f.y);
    const sp = w.speed > 0 ? w.speed * 0.8 : 1e6;
    const lead = (d / sp) * b.skill;
    f.aim = Math.atan2(tg.y + tg.vy * lead - f.y, tg.x + tg.vx * lead - f.x) + b.aimErr;
  } else b.wantFire = false;
  const px = f.x, py = f.y;
  f.aiming = b.wantFire;
  g.moveFighter(f, mx, my, dt);
  if (len > 0.3 && Math.hypot(f.x - px, f.y - py) < dt * 1.2) {
    b.stuckTimer += dt;
    if (b.stuckTimer > 0.25) { b.detour = 0.6; b.stuckTimer = 0; }
  } else b.stuckTimer = 0;

  if (b.wantFire && f.cooldown <= 0) g.fire(f, f.aim, 1, 1, false);
}

function think(g: Game, f: Fighter, b: BotBrain, range: number, canPass: boolean): void {
  b.wantFire = false;
  // 1) 표적: 맞았으면 때린 상대에게 반격, 아니면 가까운 상대 (플레이어/다른 적 구분 없음)
  const revenge = g.time - f.lastHurt < 2.5 && f.lastAttacker >= 0 && f.lastAttacker !== f.idx && g.fighters[f.lastAttacker].alive ? f.lastAttacker : -1;
  let best = -1;
  let bestScore = Infinity;
  for (const e of g.fighters) {
    if (!e.alive || e === f) continue;
    const d = Math.hypot(e.x - f.x, e.y - f.y);
    if (d > 16 && e.idx !== revenge) continue;
    let score = d;
    if (e.idx === revenge) score -= 8;
    if (e.idx === b.target) score -= 2; // 표적을 자주 바꾸지 않게
    if (e.isPlayer) score += 3; // 거리가 비슷하면 다른 적을 먼저 노림 (난전 유도)
    if (score < bestScore) { bestScore = score; best = e.idx; }
  }
  b.target = best;
  const p = g.player;
  if (best < 0) {
    // 근처에 아무도 없으면 플레이어 쪽으로 (전투가 있는 곳으로) 걸어감
    if (p.alive) {
      const dx = p.x - f.x, dy = p.y - f.y, d = Math.hypot(dx, dy) || 1;
      b.moveX = dx / d * 0.8 + Math.cos(g.time * 0.5 + f.idx) * 0.3;
      b.moveY = dy / d * 0.8 + Math.sin(g.time * 0.5 + f.idx) * 0.3;
    } else {
      b.moveX = Math.cos(g.time + f.idx) * 0.3;
      b.moveY = Math.sin(g.time + f.idx) * 0.3;
    }
    return;
  }
  const e = g.fighters[best];
  const dx = e.x - f.x, dy = e.y - f.y;
  const d = Math.hypot(dx, dy) || 1;
  const nx = dx / d, ny = dy / d;
  const w = WEAPONS[f.weapon];
  const want = w.kind === 'melee' ? 1.2 : range * (0.6 + 0.2 * (1 - b.skill));
  let radial = d > want + 1 ? 1 : d < want - 1.5 ? -0.7 : 0;
  if (f.hp / f.maxHp < 0.25 && e.hp > f.hp) radial = -1; // 약하면 도망
  const strafe = d < want + 3 ? 0.7 : 0.25;
  b.moveX = nx * radial - ny * b.strafe * strafe;
  b.moveY = ny * radial + nx * b.strafe * strafe;
  const blocked = !canPass && segmentBlocked(f.x, f.y, e.x, e.y, g.obstacles);
  // 플레이어는 내 화면 안에 들어와야 쏠 수 있음 (화면 밖 저격 금지). 적끼리는 어디서든 싸움
  const fair = !e.isPlayer || g.onScreen(f.x, f.y, -0.5);
  b.wantFire = d < range * 0.95 && !blocked && fair;
  b.aimErr = (g.rng() - 0.5) * 0.9 * (1 - b.skill);
  b.skill = Math.min(0.85, b.skill + 0.003);
}
