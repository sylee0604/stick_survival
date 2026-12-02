// 무기 목록: arrow.io 무기 구성(나무위키/팬위키 확인분)을 참고해 수치는 새로 설계.
export type WeaponKind = 'proj' | 'laser' | 'melee' | 'groundspike';
export type Behavior = 'none' | 'boomerang' | 'explode' | 'cross' | 'spinEnd';
export type ShapeId = 'arrow' | 'star' | 'vee' | 'disc' | 'spear' | 'sickle';

export interface WeaponDef {
  id: string;
  name: string;
  desc: string;
  kind: WeaponKind;
  shape: ShapeId;
  color: number;
  dmg: number;
  cooldown: number; // 초
  speed: number; // 유닛/초
  range: number; // 유닛
  size: number; // 투사체 표시 크기
  hitRadius: number;
  pierce: number; // 추가 관통 수 (99 = 무한)
  wallPass: boolean;
  homing: boolean;
  behavior: Behavior;
  aoe: number; // 폭발 반경
  moveMul: number; // 들고 있을 때 이동속도 배율
  hpBonus: number; // 들고 있을 때 최대 체력 보너스
}

const base = {
  kind: 'proj' as WeaponKind,
  pierce: 0,
  wallPass: false,
  homing: false,
  behavior: 'none' as Behavior,
  aoe: 0,
  moveMul: 1,
  hpBonus: 0,
  hitRadius: 0.35,
};

export const WEAPONS: WeaponDef[] = [
  { ...base, id: 'bow', name: '활', desc: '기본 화살. 무난한 사거리와 연사.', shape: 'arrow', color: 0x111111, dmg: 22, cooldown: 0.5, speed: 19, range: 11, size: 1.0 },
  { ...base, id: 'homing', name: '유도 화살', desc: '가까운 적을 따라가는 화살.', shape: 'arrow', color: 0xd0306a, dmg: 18, cooldown: 0.6, speed: 14, range: 11, size: 1.0, homing: true },
  { ...base, id: 'shuriken', name: '표창', desc: '빠른 연사, 짧은 사거리. 들고 있으면 이동속도 증가.', shape: 'star', color: 0x333333, dmg: 12, cooldown: 0.26, speed: 21, range: 7, size: 0.55, moveMul: 1.15 },
  { ...base, id: 'boomerang', name: '부메랑', desc: '날아갔다 돌아오며 모두 관통.', shape: 'vee', color: 0x8a5a2b, dmg: 17, cooldown: 0.8, speed: 14, range: 9, size: 0.8, pierce: 99, behavior: 'boomerang' },
  { ...base, id: 'bomb', name: '폭탄', desc: '벽을 넘어 날아가 범위 폭발.', shape: 'disc', color: 0x222222, dmg: 26, cooldown: 0.95, speed: 11, range: 9, size: 0.42, wallPass: true, behavior: 'explode', aoe: 2.3, hitRadius: 0.45 },
  { ...base, id: 'crossbomb', name: '십자폭탄', desc: '터지면 4방향으로 불꽃이 뻗는다. 벽 통과.', shape: 'disc', color: 0xe0601a, dmg: 16, cooldown: 1.05, speed: 10, range: 8, size: 0.42, wallPass: true, behavior: 'cross', aoe: 1.4, hitRadius: 0.45 },
  { ...base, id: 'javelin', name: '투창', desc: '느리지만 강하고 빠른 창. 2명 관통.', shape: 'spear', color: 0x5a4632, dmg: 38, cooldown: 1.0, speed: 25, range: 13, size: 1.4, pierce: 2 },
  { ...base, id: 'fireball', name: '파이어볼', desc: '맞으면 작게 폭발하는 불덩이.', shape: 'disc', color: 0xff6a1a, dmg: 24, cooldown: 0.8, speed: 11, range: 10, size: 0.55, behavior: 'explode', aoe: 1.6, hitRadius: 0.55 },
  { ...base, id: 'laser', name: '레이저', desc: '아주 빠른 광선탄. 벽 무시, 모두 관통.', shape: 'spear', color: 0xe0202a, dmg: 19, cooldown: 0.7, speed: 38, range: 11, size: 1.6, pierce: 99, wallPass: true, hitRadius: 0.3 },
  { ...base, id: 'groundspike', name: '땅가시', desc: '땅을 타고 가시가 솟는다. 벽 통과.', kind: 'groundspike', shape: 'arrow', color: 0x444444, dmg: 16, cooldown: 0.85, speed: 16, range: 8, size: 1, pierce: 99, wallPass: true },
  { ...base, id: 'saber', name: '광선검', desc: '근접 부채꼴 베기. 이동속도 +20%, 체력 +20.', kind: 'melee', shape: 'spear', color: 0x2a9df4, dmg: 30, cooldown: 0.45, speed: 0, range: 2.5, size: 1, pierce: 99, wallPass: true, moveMul: 1.2, hpBonus: 20 },
  { ...base, id: 'sickle', name: '낫', desc: '끝에서 잠시 회전하며 계속 벤다. 벽 통과.', shape: 'sickle', color: 0x555555, dmg: 14, cooldown: 0.9, speed: 13, range: 7, size: 0.9, pierce: 99, wallPass: true, behavior: 'spinEnd', hitRadius: 0.6 },
];

export const WEAPON_INDEX: Record<string, number> = Object.fromEntries(WEAPONS.map((w, i) => [w.id, i]));
