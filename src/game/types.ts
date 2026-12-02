import type { Stats } from '../data/skills';

export interface BotBrain {
  think: number;
  target: number; // fighter idx, -1 없음
  strafe: number; // +1 / -1
  strafeTimer: number;
  moveX: number;
  moveY: number;
  aimErr: number;
  stuckTimer: number;
  detour: number;
  wantFire: boolean;
  skill: number; // 0..1 실력
}

export interface Fighter {
  idx: number;
  isPlayer: boolean;
  elite: boolean;
  boss: boolean; // 5번째 정예마다: 체력 10배, 보라색
  name: string;
  accent: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  facing: number;
  aim: number;
  weapon: number;
  cooldown: number;
  level: number;
  baseLevel: number; // 적: 스폰 시 레벨 (처치로 오르는 상한 계산용)
  xp: number;
  xpNext: number;
  kills: number;
  skills: Record<string, number>;
  stats: Stats;
  stillTime: number;
  walkPhase: number;
  hitFlash: number;
  firePose: number;
  swingAt: number; // 마지막으로 휘두른 시각 (광선검)
  swingSide: number; // 휘두르는 방향 (번갈아)
  aiming: boolean; // 조준 중(발사 버튼 유지) → 자세/시선 유지 // 최근 사격 후 남은 시간 (자세 표시)
  followQueue: number; // 남은 후속공격 수
  burstQueue: number; // 남은 연속 화살 수
  burstTimer: number;
  burstIndex: number;
  petTimers: Float32Array; // 종자 5종 타이머
  walkTimer: number;
  ringTimer: number;
  revivesUsed: number;
  shotSide: number; // 커브 화살 좌우 번갈아
  followTimer: number;
  petTimer: number;
  spawnShield: number; // 스폰 보호 (사격 시 해제)
  satHit: Float32Array; // 위성 타격 쿨다운 (대상별)
  lastAttacker: number;
  lastHurt: number; // 마지막으로 맞은 시각
  pendingLevels: number;
  bot: BotBrain | null;
  deathTime: number;
  zoneTick: number;
}

export const MAX_FIGHTERS = 64; // 0 = 플레이어, 1..63 = 적 슬롯
