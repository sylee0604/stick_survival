import * as THREE from 'three';

// 모든 모양은 XY 평면, +X 방향을 "앞"으로, 대략 단위 크기.
function poly(points: [number, number][]): THREE.BufferGeometry {
  const s = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ShapeGeometry(s);
}

export const Geo = {
  circle: () => new THREE.CircleGeometry(1, 18),
  ring: (inner = 0.82) => new THREE.RingGeometry(inner, 1, 28),
  quad: () => new THREE.PlaneGeometry(1, 1),
  // 왼쪽 끝 기준 사각형(팔/바용): x 0..1
  bar: () => new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0),
  arrow: () =>
    poly([[-0.5, -0.035], [0.28, -0.035], [0.28, -0.13], [0.5, 0], [0.28, 0.13], [0.28, 0.035], [-0.5, 0.035], [-0.5, 0.1], [-0.38, 0.035], [-0.38, -0.035], [-0.5, -0.1]]),
  spear: () => poly([[-0.5, -0.03], [0.32, -0.03], [0.32, -0.08], [0.5, 0], [0.32, 0.08], [0.32, 0.03], [-0.5, 0.03]]),
  star: () => {
    const pts: [number, number][] = [];
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const r = i % 2 === 0 ? 0.5 : 0.17;
      pts.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    return poly(pts);
  },
  vee: () => poly([[0.5, 0], [-0.25, 0.45], [-0.45, 0.38], [0.18, 0], [-0.45, -0.38], [-0.25, -0.45]]),
  sickle: () => {
    const pts: [number, number][] = [];
    for (let i = 0; i <= 10; i++) {
      const a = -2.0 + (i / 10) * 4.0;
      pts.push([Math.cos(a) * 0.5, Math.sin(a) * 0.5]);
    }
    for (let i = 10; i >= 0; i--) {
      const a = -1.75 + (i / 10) * 3.5;
      pts.push([Math.cos(a) * 0.36 + 0.06, Math.sin(a) * 0.36]);
    }
    return poly(pts);
  },
  diamond: () => poly([[0.5, 0], [0, 0.32], [-0.5, 0], [0, -0.32]]),
  triangle: () => poly([[0.5, 0], [-0.4, 0.42], [-0.4, -0.42]]),
  spikeCluster: () => {
    const g1 = poly([[0, 0.5], [-0.18, -0.2], [0.18, -0.2]]);
    const g2 = poly([[0.45, -0.2], [0.12, 0.1], [0.3, -0.45]]);
    const g3 = poly([[-0.45, -0.2], [-0.12, 0.1], [-0.3, -0.45]]);
    return mergeSimple([g1, g2, g3]);
  },
  slash: () => new THREE.RingGeometry(0.62, 1, 18, 1, -Math.PI / 3, (Math.PI * 2) / 3),
  heart: () => {
    const pts: [number, number][] = [];
    for (let i = 0; i < 24; i++) {
      const t = (i / 24) * Math.PI * 2;
      const x = 16 * Math.sin(t) ** 3;
      const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
      pts.push([x / 34, y / 34]);
    }
    return poly(pts);
  },
  crate: () => new THREE.PlaneGeometry(1, 1),
};

function mergeSimple(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const positions: number[] = [];
  for (const g of geos) {
    const ng = g.index ? g.toNonIndexed() : g;
    const p = ng.getAttribute('position');
    for (let i = 0; i < p.count; i++) positions.push(p.getX(i), p.getY(i), 0);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  return out;
}
