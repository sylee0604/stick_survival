import { baseStats, SKILL_INDEX, SKILLS, type SkillDef } from '../data/skills';
import { WEAPONS } from '../data/weapons';
import type { BotBrain, Fighter } from './types';
import { MAX_FIGHTERS } from './types';

export const BASE_HP = 120;
export const BASE_SPEED = 6.2;
export const MAX_LEVEL = Infinity; // 레벨 상한 없음

export function createFighter(idx: number, isPlayer: boolean, name: string, accent: number, weapon: number, bot: BotBrain | null): Fighter {
  return {
    idx, isPlayer, elite: false, name, accent,
    x: 0, y: 0, vx: 0, vy: 0, radius: 0.6,
    hp: BASE_HP, maxHp: BASE_HP, alive: true,
    facing: 0, aim: 0, weapon, cooldown: 0.5,
    level: 1, baseLevel: 1, xp: 0, xpNext: xpFor(1), kills: 0,
    skills: {}, stats: baseStats(),
    stillTime: 0, walkPhase: 0, hitFlash: 0, firePose: 0, aiming: false,
    followQueue: 0, followTimer: 0, petTimer: 2,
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

const EXCLUDE: Record<string, string[]> = {
  melee: ['wave', 'zigzag', 'follower', 'spikes', 'pierce', 'sniper', 'wallpass'],
  laser: ['wave', 'zigzag', 'follower', 'pierce', 'wallpass', 'spikes'],
  groundspike: ['wave', 'zigzag', 'follower', 'pierce', 'wallpass', 'spikes'],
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
  if (f.skills.wave) ex.add('zigzag');
  if (f.skills.zigzag) ex.add('wave');
  if (f.maxHp <= 60) ex.add('exchange');
  if (f.stats.critChance >= 1) ex.add('crit'); // 치명타 확률 100%면 더 안 나옴
  return SKILLS.filter((s) => !ex.has(s.id) && (f.skills[s.id] ?? 0) < s.max && (f.isPlayer || s.botWeight > 0));
}

export function rollChoices(f: Fighter, rng: () => number, n = 3): SkillDef[] {
  const pool = availableSkills(f);
  const out: SkillDef[] = [];
  while (out.length < n && pool.length > 0) {
    let pick = 0;
    // 플레이어: 사거리·시야 확장은 2배 확률, 나머지 균등
    const weight = (s: SkillDef) => (f.isPlayer ? (s.id === 'range' ? 2 : 1) : s.botWeight);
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
  f.skills[id] = (f.skills[id] ?? 0) + 1;
  recomputeStats(f);
}

/** 무기를 바꿀 때 새 무기와 안 맞는 스킬은 남겨두되 효과만 무시되도록 그대로 둔다 */
export function setWeapon(f: Fighter, weapon: number): void {
  f.weapon = weapon;
  f.cooldown = Math.min(f.cooldown, 0.3);
  if (f.isPlayer) recomputeStats(f);
}
