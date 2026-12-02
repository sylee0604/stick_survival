// 고정 크기 SoA 풀. 게임 중 객체 할당 없음 → GC 끊김 방지.
// 제거는 swap-remove(마지막 원소를 빈자리로 이동) 이라 순회 시 i-- 처리 필요.

/** 대상별 1회 타격 기록 (최대 64명) */
export function wasHit(lo: Uint32Array, hi: Uint32Array, i: number, id: number): boolean {
  return id < 32 ? ((lo[i] >>> id) & 1) === 1 : ((hi[i] >>> (id - 32)) & 1) === 1;
}
export function markHit(lo: Uint32Array, hi: Uint32Array, i: number, id: number): void {
  if (id < 32) lo[i] = lo[i] | (1 << id);
  else hi[i] = hi[i] | (1 << (id - 32));
}

abstract class SoA {
  count = 0;
  protected cols: (Float32Array | Int32Array | Uint32Array)[] = [];
  constructor(readonly capacity: number) {}
  protected f(): Float32Array {
    const a = new Float32Array(this.capacity);
    this.cols.push(a);
    return a;
  }
  protected n(): Int32Array {
    const a = new Int32Array(this.capacity);
    this.cols.push(a);
    return a;
  }
  protected u(): Uint32Array {
    const a = new Uint32Array(this.capacity);
    this.cols.push(a);
    return a;
  }
  protected alloc(): number {
    return this.count < this.capacity ? this.count++ : -1;
  }
  kill(i: number): void {
    const last = --this.count;
    if (i !== last) for (const c of this.cols) c[i] = c[last];
  }
  clear(): void {
    this.count = 0;
  }
}

export const PF_WALLPASS = 1;
export const PF_HOMING = 2;
export const PF_WAVE = 4;
export const PF_ZIGZAG = 8;
export const PF_RETURN = 16; // 부메랑 귀환 중
export const PF_VISUAL = 32; // 판정 없는 연출용
export const PF_SPIKETRAIL = 64;
export const PF_SPINNING = 128;
export const PF_CROSSJET = 256;
export const PF_GROUNDSPIKE = 512;
export const PF_PET = 1024;
export const PF_SCURVE = 2048;
export const PF_CURVE = 4096;
export const PF_ORBIT = 8192;

export class Projectiles extends SoA {
  x = this.f(); y = this.f(); vx = this.f(); vy = this.f();
  speed = this.f(); base = this.f(); // 기준 각도
  life = this.f(); maxLife = this.f(); t = this.f();
  dmg = this.f(); size = this.f(); hitR = this.f(); aoe = this.f(); trail = this.f();
  owner = this.n(); weapon = this.n(); pierce = this.n(); flags = this.n(); color = this.u();
  hitLo = this.u(); hitHi = this.u(); spin = this.f();
  side = this.f(); orbR = this.f(); // 커브 방향 / 회전 반지름

  dropped = 0; // 풀이 꽉 차서 덮어쓴 횟수 (진단용)
  private cursor = 0;

  spawn(x: number, y: number, ang: number, speed: number, life: number, dmg: number, owner: number, weapon: number, flags: number, color: number, size: number, hitR: number, pierce: number, aoe: number): number {
    let i = this.alloc();
    if (i < 0) {
      // 풀이 꽉 차면 새 탄을 버리지 않고 기존 탄을 돌아가며 덮어씀 (내 탄이 사라지거나 피해가 안 들어가는 문제 방지)
      this.dropped++;
      i = this.cursor;
      this.cursor = (this.cursor + 1) % this.capacity;
    }
    this.x[i] = x; this.y[i] = y;
    this.vx[i] = Math.cos(ang) * speed; this.vy[i] = Math.sin(ang) * speed;
    this.speed[i] = speed; this.base[i] = ang;
    this.life[i] = life; this.maxLife[i] = life; this.t[i] = 0;
    this.dmg[i] = dmg; this.owner[i] = owner; this.weapon[i] = weapon; this.flags[i] = flags;
    this.color[i] = color; this.size[i] = size; this.hitR[i] = hitR; this.pierce[i] = pierce; this.aoe[i] = aoe;
    this.hitLo[i] = 0; this.hitHi[i] = 0; this.trail[i] = 0; this.spin[i] = 0; this.side[i] = 1; this.orbR[i] = 0;
    return i;
  }
}

export class Particles extends SoA {
  x = this.f(); y = this.f(); vx = this.f(); vy = this.f();
  life = this.f(); maxLife = this.f(); size = this.f(); drag = this.f(); rot = this.f();
  color = this.u(); shape = this.n();

  spawn(x: number, y: number, vx: number, vy: number, life: number, size: number, color: number, drag = 3, shape = 0): void {
    let i = this.alloc();
    if (i < 0) {
      // 가득 차면 임의 슬롯 재사용 (가장 싸게 오래된 것 덮어쓰기 근사)
      i = (Math.random() * this.capacity) | 0;
    }
    this.x[i] = x; this.y[i] = y; this.vx[i] = vx; this.vy[i] = vy;
    this.life[i] = life; this.maxLife[i] = life; this.size[i] = size; this.drag[i] = drag;
    this.color[i] = color; this.shape[i] = shape; this.rot[i] = Math.atan2(vy, vx);
  }
}

export class Hazards extends SoA {
  x = this.f(); y = this.f(); life = this.f(); dmg = this.f(); rot = this.f(); grow = this.f();
  owner = this.n(); hitLo = this.u(); hitHi = this.u();

  dropped = 0;
  private cursor = 0;

  spawn(x: number, y: number, life: number, dmg: number, owner: number, rot: number): void {
    let i = this.alloc();
    if (i < 0) {
      // 꽉 차면 새 덫을 버리지 않고 돌아가며 덮어씀 (덫이 안 깔려 피해가 안 들어가던 문제 수정)
      this.dropped++;
      i = this.cursor;
      this.cursor = (this.cursor + 1) % this.capacity;
    }
    this.x[i] = x; this.y[i] = y; this.life[i] = life; this.dmg[i] = dmg; this.owner[i] = owner;
    this.hitLo[i] = 0; this.hitHi[i] = 0; this.rot[i] = rot; this.grow[i] = 0;
  }
}

export const PK_CRYSTAL = 0;
export const PK_ORB = 1;
export const PK_HEART = 2;
export const PK_CRATE = 3;

export class Pickups extends SoA {
  x = this.f(); y = this.f(); vx = this.f(); vy = this.f(); value = this.f(); age = this.f();
  kind = this.n(); weapon = this.n();

  spawn(x: number, y: number, kind: number, value: number, vx = 0, vy = 0, weapon = -1): number {
    const i = this.alloc();
    if (i < 0) return -1;
    this.x[i] = x; this.y[i] = y; this.kind[i] = kind; this.value[i] = value;
    this.vx[i] = vx; this.vy[i] = vy; this.age[i] = 0; this.weapon[i] = weapon;
    return i;
  }
}
