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

/** 적 AI: 플레이어만 쫓아와 사거리 유지 + 옆걸음, 내 화면 안에서만 사격 */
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
  const p = g.player;
  b.wantFire = false;
  if (!p.alive) {
    b.target = -1;
    b.moveX = Math.cos(g.time + f.idx) * 0.3;
    b.moveY = Math.sin(g.time + f.idx) * 0.3;
    return;
  }
  // 표적은 항상 플레이어
  b.target = 0;
  const dx = p.x - f.x, dy = p.y - f.y;
  const d = Math.hypot(dx, dy) || 1;
  const nx = dx / d, ny = dy / d;
  const w = WEAPONS[f.weapon];
  const want = w.kind === 'melee' ? 1.2 : range * (0.6 + 0.2 * (1 - b.skill));
  const radial = d > want + 1 ? 1 : d < want - 1.5 ? -0.7 : 0;
  const strafe = d < want + 3 ? 0.7 : 0.25; // 가까울수록 옆걸음
  b.moveX = nx * radial - ny * b.strafe * strafe;
  b.moveY = ny * radial + nx * b.strafe * strafe;
  const blocked = !canPass && segmentBlocked(f.x, f.y, p.x, p.y, g.obstacles);
  // 화면 밖 저격 금지: 내 화면 안에 들어와야 쏜다
  b.wantFire = d < range * 0.95 && !blocked && g.onScreen(f.x, f.y, -0.5);
  b.aimErr = (g.rng() - 0.5) * 0.9 * (1 - b.skill);
  b.skill = Math.min(0.85, b.skill + 0.003);
}
