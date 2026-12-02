import * as THREE from 'three';
import { Batch } from './batch';

/**
 * 여러 부품으로 이루어진 2D 스프라이트 (화살 = 몸통 + 촉 + 깃털 등).
 * 부품 모양별로 InstancedMesh 1개씩만 쓰므로, 투사체가 수천 개여도 드로우콜은 부품 종류 수(7개)로 고정.
 * 좌표계: +X가 앞, 길이 약 1 = size 1.
 */
export type PartGeo = 'rect' | 'tri' | 'circle' | 'star' | 'vee' | 'crescent' | 'arc';

/** [모양, x, y, 회전, 가로, 세로, 색, 플래그] */
export type Part = [PartGeo, number, number, number, number, number, number, number];
export const ACCENT = 1; // 적 투사체면 빨갛게 바뀌는 부분
export const THIN = 2; // 화면에서 최소 두께 보장
export const BLINK = 4; // 깜빡임 (도화선 불꽃)

const WOOD = 0x7a5230;
const WOOD_L = 0xa8763f;
const IRON = 0x6e737a;
const STEEL = 0x9aa1aa;
const INK = 0x151515;
export const ENEMY_TINT = 0xc8201c;

const arrowParts = (feather: number, tip = IRON): Part[] => [
  ['tri', -0.4, 0.055, 0, 0.2, 0.1, feather, ACCENT], // 깃털
  ['tri', -0.4, -0.055, 0, 0.2, 0.1, feather, ACCENT],
  ['rect', -0.03, 0, 0, 0.82, 0.045, WOOD, THIN], // 나무 몸통
  ['tri', 0.42, 0, 0, 0.17, 0.15, tip, 0], // 쇠 촉
];

const bombParts = (band = 0): Part[] => {
  const p: Part[] = [
    ['rect', -0.62, 0, 0, 0.3, 0.07, WOOD_L, THIN], // 도화선
    ['circle', 0, 0, 0, 0.5, 0.5, 0x1c1c1c, 0], // 몸통
    ['circle', 0.12, 0.17, 0, 0.13, 0.13, 0x8a8a8a, 0], // 반짝이
  ];
  if (band) {
    p.push(['rect', 0, 0, 0, 0.9, 0.16, band, ACCENT], ['rect', 0, 0, Math.PI / 2, 0.9, 0.16, band, ACCENT]);
  }
  p.push(['star', -0.8, 0, 0, 0.32, 0.32, 0xffb020, ACCENT | BLINK]); // 불꽃
  return p;
};

/** 무기 id → 날아가는 투사체 모양 */
export const PROJ_SPRITES: Record<string, Part[]> = {
  bow: arrowParts(0xd84a3a),
  homing: arrowParts(0xd0306a, 0xd0306a),
  javelin: [
    ['rect', -0.05, 0, 0, 0.86, 0.06, WOOD_L, THIN],
    ['rect', -0.12, 0, 0, 0.14, 0.085, INK, ACCENT], // 손잡이 감개
    ['tri', 0.44, 0, 0, 0.16, 0.12, STEEL, 0],
  ],
  shuriken: [
    ['star', 0, 0, 0, 1, 1, STEEL, ACCENT],
    ['circle', 0, 0, 0, 0.11, 0.11, 0xf4f0e4, 0], // 가운데 구멍
  ],
  boomerang: [
    ['vee', 0, 0, 0, 1, 1, WOOD, ACCENT],
    ['vee', 0.04, 0, 0, 0.62, 0.62, WOOD_L, 0],
  ],
  bomb: bombParts(),
  crossbomb: bombParts(0xe0601a),
  fireball: [
    ['circle', -0.42, 0, 0, 0.36, 0.3, 0xff9a3a, ACCENT], // 꼬리 불꽃
    ['circle', -0.72, 0, 0, 0.2, 0.16, 0xffc070, ACCENT],
    ['circle', 0, 0, 0, 0.52, 0.52, 0xff6a1a, ACCENT],
    ['circle', 0.06, 0, 0, 0.3, 0.3, 0xffd84a, 0],
  ],
  laser: [
    ['rect', 0, 0, 0, 1, 0.12, 0xff2a2a, ACCENT | THIN],
    ['rect', 0.02, 0, 0, 0.9, 0.06, 0xffb0b0, THIN],
  ],
  sickle: [
    ['rect', -0.32, 0, 0, 0.5, 0.08, WOOD, THIN], // 자루
    ['crescent', 0.05, 0, 0, 1, 1, STEEL, ACCENT],
  ],
  saber: [
    // 광선검 검기
    ['rect', 0, 0, 0, 1, 0.16, 0x6cc8ff, ACCENT | THIN],
    ['rect', 0.02, 0, 0, 0.88, 0.06, 0xffffff, THIN],
  ],
  groundspike: [],
};

/** 손에 든 무기 모양 (활은 실제 활, 나머지는 투사체를 손에 쥔 모양) */
export const HELD_SPRITES: Record<string, Part[]> = {
  bow: [
    ['arc', -0.1, 0, 0, 0.55, 0.75, WOOD, 0], // 활대
    ['rect', 0.06, 0, Math.PI / 2, 0.88, 0.03, 0xdddddd, THIN], // 시위
  ],
  homing: [
    ['arc', -0.1, 0, 0, 0.55, 0.75, 0x8a2b52, 0],
    ['rect', 0.06, 0, Math.PI / 2, 0.88, 0.03, 0xdddddd, THIN],
  ],
};

/** 광선검: 손잡이 + 빛나는 칼날 (칼날은 x=0에서 앞으로 뻗음) */
export function saberParts(len: number): Part[] {
  return [
    ['rect', len / 2 + 0.12, 0, 0, len, 0.26, 0x6cc8ff, ACCENT | THIN],
    ['rect', len / 2 + 0.12, 0, 0, len * 0.94, 0.09, 0xffffff, THIN],
    ['rect', 0, 0, 0, 0.3, 0.12, 0x2b2b2b, THIN], // 손잡이
  ];
}

function poly(points: [number, number][]): THREE.BufferGeometry {
  return new THREE.ShapeGeometry(new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y))));
}

function makeGeo(k: PartGeo): THREE.BufferGeometry {
  switch (k) {
    case 'rect': return new THREE.PlaneGeometry(1, 1);
    case 'tri': return poly([[0.5, 0], [-0.5, 0.5], [-0.5, -0.5]]);
    case 'circle': return new THREE.CircleGeometry(1, 16);
    case 'star': {
      const pts: [number, number][] = [];
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const r = i % 2 === 0 ? 0.5 : 0.16;
        pts.push([Math.cos(a) * r, Math.sin(a) * r]);
      }
      return poly(pts);
    }
    case 'vee': return poly([[0.5, 0], [-0.25, 0.45], [-0.45, 0.38], [0.18, 0], [-0.45, -0.38], [-0.25, -0.45]]);
    case 'crescent': {
      const pts: [number, number][] = [];
      for (let i = 0; i <= 12; i++) { const a = -2.0 + (i / 12) * 4.0; pts.push([Math.cos(a) * 0.5, Math.sin(a) * 0.5]); }
      for (let i = 12; i >= 0; i--) { const a = -1.75 + (i / 12) * 3.5; pts.push([Math.cos(a) * 0.36 + 0.06, Math.sin(a) * 0.36]); }
      return poly(pts);
    }
    case 'arc': return new THREE.RingGeometry(0.88, 1, 16, 1, -Math.PI / 2.4, (Math.PI * 2) / 2.4);
  }
}

const ORDER: PartGeo[] = ['rect', 'tri', 'circle', 'star', 'vee', 'crescent', 'arc'];

/** 부품 모양별 배치 묶음 */
export class SpriteBatches {
  readonly b: Record<PartGeo, Batch>;
  constructor(capacity: number, z: number) {
    const out = {} as Record<PartGeo, Batch>;
    ORDER.forEach((k, i) => { out[k] = new Batch(makeGeo(k), capacity, z + i * 0.002); });
    this.b = out;
  }
  all(): Batch[] {
    return ORDER.map((k) => this.b[k]);
  }

  /**
   * 스프라이트 그리기. minThick: THIN 부품의 최소 두께(월드 단위). enemy면 ACCENT 부품을 빨갛게.
   * time은 BLINK 깜빡임용.
   */
  draw(parts: Part[], x: number, y: number, rot: number, scale: number, enemy: boolean, minThick: number, time: number): void {
    const c = Math.cos(rot), s = Math.sin(rot);
    for (let k = 0; k < parts.length; k++) {
      const [geo, px, py, pr, sx, sy, color, flags] = parts[k];
      if (flags & BLINK && Math.sin(time * 40 + x * 3) < -0.2) continue;
      const lx = px * scale, ly = py * scale;
      let h = sy * scale;
      if (flags & THIN && h < minThick) h = Math.min(minThick, h * 3);
      this.b[geo].push(x + lx * c - ly * s, y + lx * s + ly * c, rot + pr, sx * scale, h, enemy && flags & ACCENT ? ENEMY_TINT : color);
    }
  }
}
