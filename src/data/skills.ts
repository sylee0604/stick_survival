// 스킬 목록: arrow.io 스킬(앞/양측/뒤 화살, 치명타, 후속공격, 웨이브/지그재그, 관통, 벽뚫기,
// 위성, 종자, 가시, 실드, 능력치류, 생명교환 등)을 참고해 재설계.
export interface Stats {
  atkMul: number;
  dmgTakenMul: number;
  moveMul: number;
  rangeMul: number;
  projSpeedMul: number;
  fireRateMul: number; // 쿨다운에 곱함 (작을수록 빠름)
  critChance: number;
  xpMul: number;
  heartHeal: number;
  maxHpBonus: number;
  front: number;
  side: number;
  back: number;
  pierce: number;
  wallPass: boolean;
  homing: boolean;
  wave: boolean;
  zigzag: boolean;
  followUp: number;
  satellites: number;
  bombPet: number;
  spikes: number;
  shieldStill: number;
  spray: boolean;
}

export function baseStats(): Stats {
  return {
    atkMul: 1, dmgTakenMul: 1, moveMul: 1, rangeMul: 1, projSpeedMul: 1, fireRateMul: 1,
    critChance: 0, xpMul: 1, heartHeal: 1, maxHpBonus: 0,
    front: 0, side: 0, back: 0, pierce: 0, wallPass: false, homing: false, wave: false, zigzag: false,
    followUp: 0, satellites: 0, bombPet: 0, spikes: 0, shieldStill: 0, spray: false,
  };
}

export type SkillTag = '공격 속성' | '위성' | '종자' | '방어' | '능력치' | '특수';

export interface SkillDef {
  id: string;
  name: string;
  tag: SkillTag;
  desc: string;
  max: number; // Infinity = 제한 없음 (켜기/끄기형 스킬만 1)
  apply: (s: Stats) => void;
  botWeight: number;
}

export const SKILLS: SkillDef[] = [
  { id: 'front', name: '앞 화살 +1', tag: '공격 속성', desc: '앞으로 나가는 무기 +1 (발당 피해 약간 감소)', max: Infinity, botWeight: 3, apply: (s) => { s.front += 1; } },
  { id: 'side', name: '양측 화살 +1', tag: '공격 속성', desc: '양옆으로 무기 1개씩 추가', max: Infinity, botWeight: 2, apply: (s) => { s.side += 1; } },
  { id: 'back', name: '뒤 화살 +1', tag: '공격 속성', desc: '뒤로 나가는 무기 +1', max: Infinity, botWeight: 1, apply: (s) => { s.back += 1; } },
  { id: 'crit', name: '치명타', tag: '공격 속성', desc: '20% 확률로 2배 피해', max: Infinity, botWeight: 2, apply: (s) => { s.critChance += 0.2; } },
  { id: 'followup', name: '후속 공격', tag: '공격 속성', desc: '공격 직후 약한 추가 공격 1회', max: Infinity, botWeight: 2, apply: (s) => { s.followUp += 1; } },
  { id: 'wave', name: '웨이브 화살', tag: '공격 속성', desc: '투사체가 물결치며 날아가 넓게 맞힌다', max: 1, botWeight: 1, apply: (s) => { s.wave = true; s.zigzag = false; } },
  { id: 'zigzag', name: '지그재그 화살', tag: '공격 속성', desc: '투사체가 지그재그로 날아간다', max: 1, botWeight: 1, apply: (s) => { s.zigzag = true; s.wave = false; } },
  { id: 'pierce', name: '관통', tag: '공격 속성', desc: '적을 1명 더 관통', max: Infinity, botWeight: 2, apply: (s) => { s.pierce += 1; } },
  { id: 'wallpass', name: '벽 뚫기', tag: '공격 속성', desc: '투사체가 벽을 통과 (강력 추천)', max: 1, botWeight: 2, apply: (s) => { s.wallPass = true; } },
  { id: 'follower', name: '추적', tag: '공격 속성', desc: '투사체가 가까운 적을 짧게 따라간다', max: 1, botWeight: 2, apply: (s) => { s.homing = true; } },
  { id: 'spikes', name: '가시 흔적', tag: '공격 속성', desc: '투사체가 지나간 자리에 가시를 남긴다', max: Infinity, botWeight: 1, apply: (s) => { s.spikes += 1; } },
  { id: 'satellite', name: '위성 표창', tag: '위성', desc: '몸 주위를 도는 표창 +1', max: Infinity, botWeight: 2, apply: (s) => { s.satellites += 1; } },
  { id: 'bombpet', name: '폭탄 종자', tag: '종자', desc: '일정 시간마다 적에게 폭탄을 던지는 종자', max: Infinity, botWeight: 1, apply: (s) => { s.bombPet += 1; } },
  { id: 'shield', name: '정지 실드', tag: '방어', desc: '멈춰 있는 동안 받는 피해 크게 감소', max: Infinity, botWeight: 1, apply: (s) => { s.shieldStill += 1; } },
  { id: 'atk', name: '공격력 증가', tag: '능력치', desc: '공격력 +15%', max: Infinity, botWeight: 2, apply: (s) => { s.atkMul *= 1.15; } },
  { id: 'hp', name: '체력 증가', tag: '능력치', desc: '최대 체력 +20, 즉시 회복', max: Infinity, botWeight: 2, apply: (s) => { s.maxHpBonus += 20; } },
  { id: 'def', name: '방어력 증가', tag: '능력치', desc: '받는 피해 -12%', max: Infinity, botWeight: 2, apply: (s) => { s.dmgTakenMul *= 0.88; } },
  { id: 'range', name: '사거리·시야 확장', tag: '능력치', desc: '사거리 +15%, 화면에 보이는 맵 범위도 넓어진다 (시야는 최대 1.9배)', max: Infinity, botWeight: 2, apply: (s) => { s.rangeMul *= 1.15; } },
  { id: 'speed', name: '이동속도 증가', tag: '능력치', desc: '이동속도 +10%', max: Infinity, botWeight: 2, apply: (s) => { s.moveMul *= 1.1; } },
  { id: 'rate', name: '공격속도 증가', tag: '능력치', desc: '공격 간격 -12%', max: Infinity, botWeight: 2, apply: (s) => { s.fireRateMul *= 0.88; } },
  { id: 'all', name: '전 능력치 업', tag: '능력치', desc: '공격·방어·이동·체력 소폭 증가', max: Infinity, botWeight: 3, apply: (s) => { s.atkMul *= 1.06; s.dmgTakenMul *= 0.95; s.moveMul *= 1.04; s.maxHpBonus += 8; } },
  { id: 'xp', name: '경험치 증가', tag: '능력치', desc: '얻는 경험치 +50%', max: Infinity, botWeight: 1, apply: (s) => { s.xpMul += 0.5; } },
  { id: 'heart', name: '하트 회복량 증가', tag: '능력치', desc: '하트 회복량 +60%', max: Infinity, botWeight: 1, apply: (s) => { s.heartHeal += 0.6; } },
  { id: 'exchange', name: '생명 교환', tag: '특수', desc: '최대 체력 -20, 공격력 +30%', max: Infinity, botWeight: 1, apply: (s) => { s.maxHpBonus -= 20; s.atkMul *= 1.3; } },
  { id: 'sniper', name: '저격', tag: '특수', desc: '이동속도 -15%, 투사체가 빠르고 멀리', max: 1, botWeight: 1, apply: (s) => { s.moveMul *= 0.85; s.projSpeedMul *= 1.4; s.rangeMul *= 1.35; } },
  { id: 'spray', name: '난사', tag: '특수', desc: '공격·이동 -10%, 조준 없이 가까운 적에게 자동 연사', max: 1, botWeight: 0, apply: (s) => { s.atkMul *= 0.9; s.moveMul *= 0.9; s.spray = true; } },
];

export const SKILL_INDEX: Record<string, SkillDef> = Object.fromEntries(SKILLS.map((s) => [s.id, s]));
