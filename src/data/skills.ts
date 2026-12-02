// 스킬 목록: arrow.io 아이템(나무위키·팬위키에서 확인)을 참고해 재설계.
// 확인된 것: 앞/양측/뒤 화살, 연속 화살, 후속 공격, 물결·지그재그, 회전 화살, 화살 크기 증가, 관통, 벽 뚫기,
// 저격, 난사, 치명타, 분노(잔여 HP 반비례 공격력), 수행 가시(걸은 자리에 가시), 둘레 가시, 자석, 부활,
// 스파이크 슈즈(함정 피해 감소), 반사 피해, 종자(폭탄·표창·불공·추적 화살·조준 방향), 능력치류, 생명 교환.
// 효과 설명이 확인되지 않은 것(둘레 가시, 폭격, 겁쟁이)은 이름에 맞춰 직접 설계.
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
  /** 궤적: 0 직선, 1 물결, 2 지그재그, 3 S자 곡선, 4 커브, 5 회전(행성) */
  path: number;
  followUp: number;
  burst: number; // 연속 화살
  sizeMul: number; // 화살 크기
  blast: number; // 폭격 (명중 시 작은 폭발)
  rage: number; // 분노
  magnet: number; // 자석 (줍기 범위 배율)
  revive: number; // 부활 횟수
  trapTakenMul: number; // 스파이크 슈즈 (가시·장판 피해 배율)
  reflect: number; // 반사 피해 비율
  satellites: number;
  bombPet: number;
  shurikenPet: number;
  firePet: number;
  homingPet: number;
  aimPet: number;
  spikes: number; // 가시 흔적 (투사체가 지나간 자리)
  walkSpikes: number; // 수행 가시 (내가 걸은 자리)
  ringSpikes: number; // 둘레 가시
  shieldStill: number;
  spray: boolean;
}

export function baseStats(): Stats {
  return {
    atkMul: 1, dmgTakenMul: 1, moveMul: 1, rangeMul: 1, projSpeedMul: 1, fireRateMul: 1,
    critChance: 0, xpMul: 1, heartHeal: 1, maxHpBonus: 0,
    front: 0, side: 0, back: 0, pierce: 0, wallPass: false, homing: false, path: 0,
    followUp: 0, burst: 0, sizeMul: 1, blast: 0, rage: 0, magnet: 1, revive: 0, trapTakenMul: 1, reflect: 0,
    satellites: 0, bombPet: 0, shurikenPet: 0, firePet: 0, homingPet: 0, aimPet: 0,
    spikes: 0, walkSpikes: 0, ringSpikes: 0, shieldStill: 0, spray: false,
  };
}

export type SkillTag = '공격 속성' | '궤적' | '덫' | '위성' | '종자' | '방어' | '능력치' | '특수';

export interface SkillDef {
  id: string;
  name: string;
  tag: SkillTag;
  desc: string;
  max: number; // Infinity = 제한 없음 (켜기/끄기형만 1)
  apply: (s: Stats) => void;
  botWeight: number;
}

/** 궤적 스킬은 하나만 유지: 새로 고르면 기존 궤적을 대체 */
export const PATH_SKILLS = ['wave', 'zigzag', 'scurve', 'curve', 'orbit'];

const INF = Infinity;
export const SKILLS: SkillDef[] = [
  // ── 공격 속성 (투사체 개수·성질)
  { id: 'front', name: '앞 화살 +1', tag: '공격 속성', desc: '앞으로 나가는 무기 +1 (발당 피해 약간 감소)', max: INF, botWeight: 3, apply: (s) => { s.front += 1; } },
  { id: 'side', name: '양측 화살 +1', tag: '공격 속성', desc: '양옆으로 무기 1개씩 추가', max: INF, botWeight: 2, apply: (s) => { s.side += 1; } },
  { id: 'back', name: '뒤 화살 +1', tag: '공격 속성', desc: '뒤로 나가는 무기 +1', max: INF, botWeight: 1, apply: (s) => { s.back += 1; } },
  { id: 'burst', name: '연속 화살 +1', tag: '공격 속성', desc: '한 번 쏠 때 화살이 연달아 한 번 더 나간다 (겹칠수록 사거리·피해 조금 감소)', max: INF, botWeight: 2, apply: (s) => { s.burst += 1; } },
  { id: 'followup', name: '후속 공격', tag: '공격 속성', desc: '공격 직후 약한 추가 공격 1회', max: INF, botWeight: 2, apply: (s) => { s.followUp += 1; } },
  { id: 'size', name: '화살 크기 증가', tag: '공격 속성', desc: '투사체 크기와 맞는 범위 +25% (근접은 베기 범위)', max: INF, botWeight: 2, apply: (s) => { s.sizeMul *= 1.25; } },
  { id: 'pierce', name: '관통', tag: '공격 속성', desc: '적을 1명 더 관통', max: INF, botWeight: 2, apply: (s) => { s.pierce += 1; } },
  { id: 'blast', name: '폭격', tag: '공격 속성', desc: '투사체가 맞으면 작은 폭발 (겹칠수록 범위·피해 증가)', max: INF, botWeight: 1, apply: (s) => { s.blast += 1; } },
  { id: 'crit', name: '치명타', tag: '공격 속성', desc: '20% 확률로 2배 피해', max: INF, botWeight: 2, apply: (s) => { s.critChance += 0.2; } },
  { id: 'wallpass', name: '벽 뚫기', tag: '공격 속성', desc: '투사체가 벽을 통과 (강력 추천)', max: 1, botWeight: 2, apply: (s) => { s.wallPass = true; } },
  { id: 'follower', name: '추적', tag: '공격 속성', desc: '투사체가 가까운 적을 따라간다', max: 1, botWeight: 2, apply: (s) => { s.homing = true; } },
  // ── 궤적 (하나만 유지, 새로 고르면 교체)
  { id: 'wave', name: '물결 화살', tag: '궤적', desc: '투사체가 잔물결을 그리며 날아가 넓게 맞힌다', max: 1, botWeight: 1, apply: (s) => { s.path = 1; } },
  { id: 'zigzag', name: '지그재그 화살', tag: '궤적', desc: '투사체가 번개처럼 꺾이며 날아간다', max: 1, botWeight: 1, apply: (s) => { s.path = 2; } },
  { id: 'scurve', name: 'S자 곡선 화살', tag: '궤적', desc: '투사체가 크게 S자를 그리며 날아간다', max: 1, botWeight: 1, apply: (s) => { s.path = 3; } },
  { id: 'curve', name: '커브 화살', tag: '궤적', desc: '투사체가 한쪽으로 휘어 날아간다 (발마다 좌우 번갈아)', max: 1, botWeight: 1, apply: (s) => { s.path = 4; } },
  { id: 'orbit', name: '회전 화살', tag: '궤적', desc: '투사체가 앞으로 가지 않고 내 주위를 돌며 퍼진다 (화살이 많을수록 강함)', max: 1, botWeight: 1, apply: (s) => { s.path = 5; } },
  // ── 덫
  { id: 'spikes', name: '가시 흔적', tag: '덫', desc: '투사체가 지나간 자리에 가시 덫을 깐다', max: INF, botWeight: 1, apply: (s) => { s.spikes += 1; } },
  { id: 'walkspikes', name: '수행 가시', tag: '덫', desc: '내가 걸어간 자리에 가시 덫을 남긴다', max: INF, botWeight: 1, apply: (s) => { s.walkSpikes += 1; } },
  { id: 'ringspikes', name: '둘레 가시', tag: '덫', desc: '주기적으로 내 주위에 가시 덫을 둥글게 깐다', max: INF, botWeight: 1, apply: (s) => { s.ringSpikes += 1; } },
  // ── 위성 / 종자
  { id: 'satellite', name: '위성 표창', tag: '위성', desc: '몸 주위를 도는 표창 +1', max: INF, botWeight: 2, apply: (s) => { s.satellites += 1; } },
  { id: 'bombpet', name: '폭탄 종자', tag: '종자', desc: '일정 시간마다 적에게 폭탄을 던진다', max: INF, botWeight: 1, apply: (s) => { s.bombPet += 1; } },
  { id: 'shurikenpet', name: '표창 종자', tag: '종자', desc: '일정 시간마다 가까운 적에게 표창을 날린다', max: INF, botWeight: 1, apply: (s) => { s.shurikenPet += 1; } },
  { id: 'firepet', name: '불공 종자', tag: '종자', desc: '일정 시간마다 양옆으로 불공을 날린다', max: INF, botWeight: 1, apply: (s) => { s.firePet += 1; } },
  { id: 'homingpet', name: '추적 화살 종자', tag: '종자', desc: '일정 시간마다 추적 화살을 날린다 (잘 맞음)', max: INF, botWeight: 1, apply: (s) => { s.homingPet += 1; } },
  { id: 'aimpet', name: '조준 종자', tag: '종자', desc: '내가 조준하는 방향으로 화살을 같이 쏜다', max: INF, botWeight: 1, apply: (s) => { s.aimPet += 1; } },
  // ── 방어
  { id: 'shield', name: '정지 실드', tag: '방어', desc: '멈춰 있는 동안 받는 피해 크게 감소', max: INF, botWeight: 1, apply: (s) => { s.shieldStill += 1; } },
  { id: 'shoes', name: '스파이크 슈즈', tag: '방어', desc: '가시·장판(덫) 피해 -40%', max: INF, botWeight: 1, apply: (s) => { s.trapTakenMul *= 0.6; } },
  { id: 'reflect', name: '반사 피해', tag: '방어', desc: '맞으면 때린 적에게 받은 피해의 50%를 돌려준다', max: INF, botWeight: 1, apply: (s) => { s.reflect += 0.5; } },
  { id: 'revive', name: '부활', tag: '방어', desc: '죽으면 체력 50%로 1번 되살아난다', max: INF, botWeight: 1, apply: (s) => { s.revive += 1; } },
  // ── 능력치
  { id: 'atk', name: '공격력 증가', tag: '능력치', desc: '공격력 +15%', max: INF, botWeight: 2, apply: (s) => { s.atkMul *= 1.15; } },
  { id: 'hp', name: '체력 증가', tag: '능력치', desc: '최대 체력 +20, 즉시 회복', max: INF, botWeight: 2, apply: (s) => { s.maxHpBonus += 20; } },
  { id: 'def', name: '방어력 증가', tag: '능력치', desc: '받는 피해 -12%', max: INF, botWeight: 2, apply: (s) => { s.dmgTakenMul *= 0.88; } },
  { id: 'range', name: '사거리·시야 확장', tag: '능력치', desc: '사거리 +15%, 화면에 보이는 맵 범위도 넓어진다', max: INF, botWeight: 2, apply: (s) => { s.rangeMul *= 1.15; } },
  { id: 'speed', name: '이동속도 증가', tag: '능력치', desc: '이동속도 +10%', max: INF, botWeight: 2, apply: (s) => { s.moveMul *= 1.1; } },
  { id: 'rate', name: '공격속도 증가', tag: '능력치', desc: '공격 간격 -12%', max: INF, botWeight: 2, apply: (s) => { s.fireRateMul *= 0.88; } },
  { id: 'all', name: '전 능력치 업', tag: '능력치', desc: '공격·방어·이동·체력 소폭 증가', max: INF, botWeight: 3, apply: (s) => { s.atkMul *= 1.06; s.dmgTakenMul *= 0.95; s.moveMul *= 1.04; s.maxHpBonus += 8; } },
  { id: 'xp', name: '경험치 증가', tag: '능력치', desc: '얻는 경험치 +50%', max: INF, botWeight: 1, apply: (s) => { s.xpMul += 0.5; } },
  { id: 'heart', name: '하트 회복량 증가', tag: '능력치', desc: '하트 회복량 +60%', max: INF, botWeight: 1, apply: (s) => { s.heartHeal += 0.6; } },
  { id: 'magnet', name: '자석', tag: '능력치', desc: '경험치·하트를 끌어오는 범위 +150%, 끌려오는 속도도 빨라짐', max: INF, botWeight: 1, apply: (s) => { s.magnet += 1.5; } },
  // ── 특수
  { id: 'rage', name: '분노', tag: '특수', desc: '체력이 적을수록 공격력 증가 (체력이 바닥이면 최대 +60%)', max: INF, botWeight: 1, apply: (s) => { s.rage += 1; } },
  { id: 'coward', name: '겁쟁이', tag: '특수', desc: '이동속도 +20%, 받는 피해 +10%', max: INF, botWeight: 1, apply: (s) => { s.moveMul *= 1.2; s.dmgTakenMul *= 1.1; } },
  { id: 'exchange', name: '생명 교환', tag: '특수', desc: '최대 체력 -20, 공격력 +30%', max: INF, botWeight: 1, apply: (s) => { s.maxHpBonus -= 20; s.atkMul *= 1.3; } },
  { id: 'sniper', name: '저격', tag: '특수', desc: '이동속도 -15%, 투사체가 빠르고 멀리', max: 1, botWeight: 1, apply: (s) => { s.moveMul *= 0.85; s.projSpeedMul *= 1.4; s.rangeMul *= 1.35; } },
  { id: 'spray', name: '난사', tag: '특수', desc: '공격·이동 -10%, 조준 없이 가까운 적에게 자동 연사', max: 1, botWeight: 0, apply: (s) => { s.atkMul *= 0.9; s.moveMul *= 0.9; s.spray = true; } },
];

export const SKILL_INDEX: Record<string, SkillDef> = Object.fromEntries(SKILLS.map((s) => [s.id, s]));
