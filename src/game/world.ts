export interface Rect {
  x: number;
  y: number;
  hw: number;
  hh: number;
}

export const ARENA_R = 44;

export class Zone {
  cx = 0; cy = 0; r = ARENA_R + 4;
  fromCx = 0; fromCy = 0; fromR = ARENA_R + 4;
  toCx = 0; toCy = 0; toR = ARENA_R + 4;
  phase = 0;
  timer = 0;
  shrinking = false;
  dps = 0;

  static readonly WAIT = [40, 22, 20, 18, 16, 14];
  static readonly SHRINK = 10;
  static readonly RADII = [30, 21, 14, 8, 4, 0.5];
  static readonly DPS = [6, 10, 14, 20, 28, 40];

  reset(): void {
    this.cx = this.cy = 0;
    this.r = this.fromR = this.toR = ARENA_R + 4;
    this.phase = 0;
    this.timer = Zone.WAIT[0];
    this.shrinking = false;
    this.dps = 0;
    this.toCx = this.toCy = 0;
  }

  /** 다음 구역 중심 선택 (현재 구역 안에 들어가도록) */
  private pickNext(rng: () => number): void {
    const nr = Zone.RADII[Math.min(this.phase, Zone.RADII.length - 1)];
    const slack = Math.max(0, Math.min(this.r, ARENA_R) - nr) * 0.6;
    const a = rng() * Math.PI * 2;
    const d = Math.sqrt(rng()) * slack;
    this.toCx = this.cx + Math.cos(a) * d;
    this.toCy = this.cy + Math.sin(a) * d;
    this.toR = nr;
  }

  update(dt: number, rng: () => number): 'shrink-start' | 'shrink-end' | null {
    this.timer -= dt;
    let ev: 'shrink-start' | 'shrink-end' | null = null;
    if (!this.shrinking) {
      if (this.phase === 0 && this.toR > ARENA_R) this.pickNext(rng);
      if (this.timer <= 0 && this.phase < Zone.RADII.length) {
        this.shrinking = true;
        this.timer = Zone.SHRINK;
        this.fromCx = this.cx; this.fromCy = this.cy; this.fromR = this.r;
        this.dps = Zone.DPS[this.phase];
        ev = 'shrink-start';
      }
    } else {
      const k = 1 - Math.max(0, this.timer) / Zone.SHRINK;
      this.cx = this.fromCx + (this.toCx - this.fromCx) * k;
      this.cy = this.fromCy + (this.toCy - this.fromCy) * k;
      this.r = this.fromR + (this.toR - this.fromR) * k;
      if (this.timer <= 0) {
        this.shrinking = false;
        this.phase += 1;
        this.timer = Zone.WAIT[Math.min(this.phase, Zone.WAIT.length - 1)];
        if (this.phase < Zone.RADII.length) this.pickNext(rng);
        ev = 'shrink-end';
      }
    }
    return ev;
  }

  outside(x: number, y: number): boolean {
    const dx = x - this.cx;
    const dy = y - this.cy;
    return dx * dx + dy * dy > this.r * this.r;
  }
}

export function makeObstacles(rng: () => number): Rect[] {
  const out: Rect[] = [];
  let guard = 0;
  while (out.length < 16 && guard++ < 400) {
    const a = rng() * Math.PI * 2;
    const d = 6 + Math.sqrt(rng()) * 32;
    const x = Math.cos(a) * d;
    const y = Math.sin(a) * d;
    const long = rng() < 0.5;
    const hw = long ? 0.6 + rng() * 0.6 : 1.2 + rng() * 2.4;
    const hh = long ? 1.2 + rng() * 2.4 : 0.6 + rng() * 0.6;
    let ok = true;
    for (const o of out) {
      if (Math.abs(o.x - x) < o.hw + hw + 3 && Math.abs(o.y - y) < o.hh + hh + 3) { ok = false; break; }
    }
    if (ok) out.push({ x, y, hw, hh });
  }
  return out;
}

/** 원(캐릭터)과 사각형 충돌 밀어내기 */
export function pushOutCircle(p: { x: number; y: number }, r: number, rects: Rect[]): boolean {
  let hit = false;
  for (const o of rects) {
    const dx = p.x - o.x;
    const dy = p.y - o.y;
    if (Math.abs(dx) > o.hw + r || Math.abs(dy) > o.hh + r) continue;
    const cx = Math.max(-o.hw, Math.min(o.hw, dx));
    const cy = Math.max(-o.hh, Math.min(o.hh, dy));
    let nx = dx - cx;
    let ny = dy - cy;
    const d2 = nx * nx + ny * ny;
    if (d2 >= r * r) continue;
    hit = true;
    if (d2 > 1e-8) {
      const d = Math.sqrt(d2);
      nx /= d; ny /= d;
      p.x += nx * (r - d);
      p.y += ny * (r - d);
    } else {
      // 중심이 사각형 내부: 가장 가까운 면으로
      const px = o.hw - Math.abs(dx);
      const py = o.hh - Math.abs(dy);
      if (px < py) p.x = o.x + Math.sign(dx || 1) * (o.hw + r);
      else p.y = o.y + Math.sign(dy || 1) * (o.hh + r);
    }
  }
  return hit;
}

export function pointInRects(x: number, y: number, pad: number, rects: Rect[]): boolean {
  for (const o of rects) {
    if (Math.abs(x - o.x) < o.hw + pad && Math.abs(y - o.y) < o.hh + pad) return true;
  }
  return false;
}

/** 선분이 사각형들을 가로지르는지 (시야 체크) */
export function segmentBlocked(x0: number, y0: number, x1: number, y1: number, rects: Rect[]): boolean {
  const dx = x1 - x0;
  const dy = y1 - y0;
  for (const o of rects) {
    let tmin = 0;
    let tmax = 1;
    const minx = o.x - o.hw, maxx = o.x + o.hw, miny = o.y - o.hh, maxy = o.y + o.hh;
    if (Math.abs(dx) < 1e-9) {
      if (x0 < minx || x0 > maxx) continue;
    } else {
      let t1 = (minx - x0) / dx;
      let t2 = (maxx - x0) / dx;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }
    if (Math.abs(dy) < 1e-9) {
      if (y0 < miny || y0 > maxy) continue;
    } else {
      let t1 = (miny - y0) / dy;
      let t2 = (maxy - y0) / dy;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }
    return true;
  }
  return false;
}

/** 캐릭터용 균일 격자(공간 해시). 매 스텝 재구성. */
export class SpatialGrid {
  private readonly cells: Int32Array;
  private readonly next: Int32Array;
  readonly size: number;
  private readonly n: number;
  private readonly half: number;

  constructor(readonly cell: number, extent: number, maxItems: number) {
    this.n = Math.ceil((extent * 2) / cell);
    this.half = extent;
    this.size = this.n * this.n;
    this.cells = new Int32Array(this.size);
    this.next = new Int32Array(maxItems);
  }

  clear(): void {
    this.cells.fill(-1);
  }

  private key(x: number, y: number): number {
    const cx = Math.max(0, Math.min(this.n - 1, Math.floor((x + this.half) / this.cell)));
    const cy = Math.max(0, Math.min(this.n - 1, Math.floor((y + this.half) / this.cell)));
    return cy * this.n + cx;
  }

  insert(id: number, x: number, y: number): void {
    const k = this.key(x, y);
    this.next[id] = this.cells[k];
    this.cells[k] = id;
  }

  /** (x,y) 주변 3x3 셀의 id들을 out에 채우고 개수 반환 */
  query(x: number, y: number, out: Int32Array): number {
    const cx = Math.floor((x + this.half) / this.cell);
    const cy = Math.floor((y + this.half) / this.cell);
    let c = 0;
    for (let j = cy - 1; j <= cy + 1; j++) {
      if (j < 0 || j >= this.n) continue;
      for (let i = cx - 1; i <= cx + 1; i++) {
        if (i < 0 || i >= this.n) continue;
        let id = this.cells[j * this.n + i];
        while (id !== -1 && c < out.length) {
          out[c++] = id;
          id = this.next[id];
        }
      }
    }
    return c;
  }
}
