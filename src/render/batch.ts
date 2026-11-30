import * as THREE from 'three';

/**
 * 같은 모양을 한 번의 드로우콜로 그리는 2D 인스턴스 배치.
 * 매 프레임 begin() → push() … → end(). 행렬은 Float32Array에 직접 기록(할당 없음).
 */
export class Batch {
  readonly mesh: THREE.InstancedMesh;
  private readonly m: Float32Array;
  private readonly c: Float32Array;
  count = 0;

  constructor(
    geometry: THREE.BufferGeometry,
    readonly capacity: number,
    z: number,
    material?: THREE.Material,
  ) {
    const mat = material ?? new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.mesh = new THREE.InstancedMesh(geometry, mat, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    this.mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.position.z = z;
    this.mesh.count = 0;
    this.m = this.mesh.instanceMatrix.array as Float32Array;
    this.c = this.mesh.instanceColor.array as Float32Array;
  }

  begin(): void {
    this.count = 0;
  }

  push(x: number, y: number, rot: number, sx: number, sy: number, color: number): void {
    if (this.count >= this.capacity) return;
    const i = this.count++;
    const o = i * 16;
    const cs = Math.cos(rot);
    const sn = Math.sin(rot);
    const m = this.m;
    m[o] = cs * sx; m[o + 1] = sn * sx; m[o + 2] = 0; m[o + 3] = 0;
    m[o + 4] = -sn * sy; m[o + 5] = cs * sy; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = 0; m[o + 9] = 0; m[o + 10] = 1; m[o + 11] = 0;
    m[o + 12] = x; m[o + 13] = y; m[o + 14] = 0; m[o + 15] = 1;
    const c = this.c;
    const k = i * 3;
    c[k] = ((color >> 16) & 255) / 255;
    c[k + 1] = ((color >> 8) & 255) / 255;
    c[k + 2] = (color & 255) / 255;
  }

  end(): void {
    const mesh = this.mesh;
    mesh.count = this.count;
    const im = mesh.instanceMatrix;
    im.clearUpdateRanges();
    im.addUpdateRange(0, this.count * 16);
    im.needsUpdate = true;
    const ic = mesh.instanceColor!;
    ic.clearUpdateRanges();
    ic.addUpdateRange(0, this.count * 3);
    ic.needsUpdate = true;
  }
}
