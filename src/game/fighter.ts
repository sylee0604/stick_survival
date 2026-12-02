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
    stillTime: 0, walkPhase: 0, hitFlash: 0, firePose: 0, aiming: false,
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
  const newMax = Math.max(40, BASE_HP + s.maxHpBonus + WEAPONS[f.weapon].hpBonus);
  const diff = newMax - f.maxHp;
  f.maxHp = newMax;
  if (diff > 0) f.hp += diff;
  f.hp = Math.min(f.hp, f.maxHp);
}

const PATHS = ['wave', 'zigzag', 'scurve', 'curve', 'orbit'];
const EXCLUDE: Record<string, string[]> = {
  melee: [...PATHS, 'follower', 'spikes', 'pierce', 'sniper', 'wallpass', 'blast', 'burst'], // 근접: 투사체 스킬 제외 (저격 포함)
  laser: [...PATHS, 'follower', 'pierce', 'wallpass', 'spikes', 'blast'],
  groundspike: [...PATHS, 'follower', 'pierce', 'wallpass', 'spikes', 'blast'],
  boomerang: ['pierce'],
  spinEnd: ['pierce', 'wallpass'],
  explode: ['pierce'],
  cross: ['pierce', 'wallpass'],
};

export function availableSkills(f: Fighter): SkillDef[] {
  const w = WEAPONS[f.weapon];
  const ex = new Set<string>([...(EXCLUDE[w.kind] ?? []), ...(EXCLUDE[w.behavior] ?? [])]);
  if (w.wallPass) ex.add('wallpass');
  if (w.homing) ex.add('follower');
  // 궤적은 지금 가진 것만 제외 (다른 궤적은 교체용으로 계속 나옴)
  if (!f.isPlayer) for (const id of ['revive', 'xp', 'heart', 'magnet', 'exchange']) ex.add(id); // 정예에게 의미 없는 스킬
  if (f.maxHp <= 60) ex.add('exchange');
  if (f.stats.critChance >= 1) ex.add('crit'); // 치명타 확률 100%면 더 안 나옴
  return SKILLS.filter((s) => !ex.has(s.id) && (f.skills[s.id] ?? 0) < s.max && (f.isPlayer || s.botWeight > 0));
}

/** 레벨업 카드 3장: 1장은 투사체 특성(공격 속성·궤적), 1장은 덫·위성·종자·방어·특수, 1장은 아무거나 */
export function rollChoices(f: Fighter, rng: () => number, n = 3): SkillDef[] {
  const all = availableSkills(f);
  if (!f.isPlayer || n !== 3) return rollFrom(f, all, rng, n);
  const out: SkillDef[] = [];
  const take = (pool: SkillDef[]) => {
    const left = pool.filter((s) => !out.includes(s));
    const c = rollFrom(f, left, rng, 1)[0];
    if (c) out.push(c);
  };
  take(all.filter((s) => s.tag === '공격 속성' || s.tag === '궤적'));
  take(all.filter((s) => ['덫', '위성', '종자', '방어', '특수'].includes(s.tag)));
  while (out.length < 3) {
    const before = out.length;
    take(all);
    if (out.length === before) break;
  }
  // 섞어서 순서 무작위
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

function rollFrom(f: Fighter, src: SkillDef[], rng: () => number, n: number): SkillDef[] {
  const pool = [...src];
  const out: SkillDef[] = [];
  while (out.length < n && pool.length > 0) {
    let pick = 0;
    const weight = (s: SkillDef) => (f.isPlayer ? (s.id === 'range' ? 2 : 1) : Math.max(1, s.botWeight));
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
