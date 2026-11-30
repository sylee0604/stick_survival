import * as THREE from 'three';
import { Batch } from './batch';
import { Geo } from './shapes';
import { WEAPONS, type ShapeId } from '../data/weapons';
import { ARENA_R } from '../game/world';
import { INK, type Game } from '../game/game';
import { PF_SPINNING, PF_VISUAL, PF_GROUNDSPIKE, PF_CROSSJET, PK_CRATE, PK_CRYSTAL, PK_HEART, PK_ORB } from '../game/pools';

THREE.ColorManagement.enabled = false; // 색 변환 없이 그대로 (가볍고 단순)

const PAPER = 0xf4f0e4;
const PAPER_OUT = 0xe2dccd;
const VIEW_H = 21;

export class View {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.OrthographicCamera;
  private viewW = VIEW_H;
  private width = 1;
  private height = 1;
  camX = 0;
  camY = 0;
  maxDpr = 1.5;
  private readonly zoneMat: THREE.ShaderMaterial;
  private obstaclesBuilt = -1;
  private readonly labels: HTMLDivElement[] = [];
  private readonly labelText: string[] = [];

  private readonly b = {
    obOutline: new Batch(Geo.quad(), 32, 0.8),
    obFill: new Batch(Geo.quad(), 32, 0.81),
    hazard: new Batch(Geo.spikeCluster(), 800, 1.0),
    crystalOutline: new Batch(Geo.diamond(), 400, 1.1),
    crystal: new Batch(Geo.diamond(), 400, 1.11),
    orb: new Batch(Geo.circle(), 400, 1.12),
    heart: new Batch(Geo.heart(), 60, 1.13),
    crateOutline: new Batch(Geo.quad(), 12, 1.14),
    crateFill: new Batch(Geo.quad(), 12, 1.15),
    arms: new Batch(Geo.bar(), 48, 3.1),
    body: new Batch(Geo.circle(), 24, 3.0),
    ring: new Batch(Geo.ring(0.84), 48, 3.05),
    aim: new Batch(Geo.circle(), 8, 2.5),
    beam: new Batch(Geo.quad(), 300, 3.9),
    slash: new Batch(Geo.slash(), 100, 3.9),
    shape: {
      arrow: new Batch(Geo.arrow(), 3000, 4),
      spear: new Batch(Geo.spear(), 1500, 4),
      star: new Batch(Geo.star(), 3000, 4),
      vee: new Batch(Geo.vee(), 1500, 4),
      disc: new Batch(Geo.circle(), 1500, 4),
      sickle: new Batch(Geo.sickle(), 1500, 4),
    } as Record<ShapeId, Batch>,
    pq: new Batch(Geo.quad(), 6000, 5),
    pbar: new Batch(Geo.bar(), 400, 5.01),
    hpBg: new Batch(Geo.bar(), 12, 6),
    hpFg: new Batch(Geo.bar(), 12, 6.01),
  };
  private readonly dynamic: Batch[];

  constructor(canvas: HTMLCanvasElement, private readonly labelRoot: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.scene.background = new THREE.Color(PAPER_OUT);
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 100);
    this.camera.position.z = 50;

    // 경기장 바닥 + 공책 격자
    const floor = new THREE.Mesh(new THREE.CircleGeometry(ARENA_R, 96), new THREE.MeshBasicMaterial({ color: PAPER }));
    floor.position.z = 0;
    this.scene.add(floor);
    const pts: number[] = [];
    for (let v = -ARENA_R + 2; v < ARENA_R; v += 2) {
      const h = Math.sqrt(ARENA_R * ARENA_R - v * v);
      pts.push(v, -h, 0.05, v, h, 0.05, -h, v, 0.05, h, v, 0.05);
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    this.scene.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0xd3dbe6 })));
    const border = new THREE.Mesh(new THREE.RingGeometry(ARENA_R, ARENA_R + 0.4, 128), new THREE.MeshBasicMaterial({ color: INK }));
    border.position.z = 0.1;
    this.scene.add(border);

    // 안전구역 (셰이더 1개: 바깥 붉은 빗금 + 경계선 + 다음 구역 점선)
    this.zoneMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: {
        c: { value: new THREE.Vector2() }, r: { value: 99 },
        nc: { value: new THREE.Vector2() }, nr: { value: 99 }, showNext: { value: 0 },
      },
      vertexShader: 'varying vec2 vp; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vp = w.xy; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `varying vec2 vp; uniform vec2 c; uniform float r; uniform vec2 nc; uniform float nr; uniform float showNext;
        void main(){
          float d = distance(vp, c);
          vec4 col = vec4(0.0);
          if (d > r) {
            float hatch = step(0.5, fract((vp.x + vp.y) * 0.9));
            col = vec4(0.86, 0.16, 0.14, 0.10 + 0.08 * hatch);
            if (d < r + 0.22) col = vec4(0.86, 0.16, 0.14, 0.9);
          }
          float dn = abs(distance(vp, nc) - nr);
          if (showNext > 0.5 && dn < 0.09) {
            float dash = step(0.5, fract(atan(vp.y - nc.y, vp.x - nc.x) * nr * 0.6));
            if (dash > 0.5) col = vec4(0.15, 0.15, 0.15, 0.55);
          }
          if (col.a <= 0.0) discard;
          gl_FragColor = col;
        }`,
    });
    const zonePlane = new THREE.Mesh(new THREE.PlaneGeometry(240, 240), this.zoneMat);
    zonePlane.position.z = 0.6;
    this.scene.add(zonePlane);

    const all: Batch[] = [];
    for (const [k, v] of Object.entries(this.b)) {
      if (k === 'shape') for (const s of Object.values(v as Record<string, Batch>)) all.push(s);
      else all.push(v as Batch);
    }
    for (const bt of all) this.scene.add(bt.mesh);
    this.dynamic = all.filter((bt) => bt !== this.b.obOutline && bt !== this.b.obFill);
  }

  resize(): void {
    const c = this.renderer.domElement;
    const w = Math.max(1, c.clientWidth);
    const h = Math.max(1, c.clientHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, this.maxDpr);
    if (w !== this.width || h !== this.height || this.renderer.getPixelRatio() !== dpr) {
      this.width = w;
      this.height = h;
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(w, h, false);
    }
    this.viewW = (VIEW_H * w) / h;
    const cam = this.camera;
    cam.left = -this.viewW / 2; cam.right = this.viewW / 2;
    cam.top = VIEW_H / 2; cam.bottom = -VIEW_H / 2;
    cam.updateProjectionMatrix();
  }

  worldToScreen(x: number, y: number): [number, number] {
    return [((x - this.camera.position.x) / this.viewW + 0.5) * this.width, (0.5 - (y - this.camera.position.y) / VIEW_H) * this.height];
  }

  screenToWorld(sx: number, sy: number): [number, number] {
    return [this.camX + (sx / this.width - 0.5) * this.viewW, this.camY - (sy / this.height - 0.5) * VIEW_H];
  }

  private buildObstacles(g: Game): void {
    const { obOutline, obFill } = this.b;
    obOutline.begin(); obFill.begin();
    for (const o of g.obstacles) {
      obOutline.push(o.x, o.y, 0, o.hw * 2 + 0.26, o.hh * 2 + 0.26, INK);
      obFill.push(o.x, o.y, 0, o.hw * 2, o.hh * 2, 0xcdc6b4);
    }
    obOutline.end(); obFill.end();
  }

  render(g: Game, dt: number, obstaclesVersion: number): void {
    this.resize();
    if (this.obstaclesBuilt !== obstaclesVersion) { this.buildObstacles(g); this.obstaclesBuilt = obstaclesVersion; }
    const p = g.player;
    if (p) {
      const k = 1 - Math.exp(-dt * 10);
      this.camX += (p.x - this.camX) * k;
      this.camY += (p.y - this.camY) * k;
    }
    const sh = g.shake * 0.35;
    this.camera.position.x = this.camX + (sh ? (Math.random() - 0.5) * sh : 0);
    this.camera.position.y = this.camY + (sh ? (Math.random() - 0.5) * sh : 0);

    const z = g.zone;
    this.zoneMat.uniforms.c.value.set(z.cx, z.cy);
    this.zoneMat.uniforms.r.value = z.r > ARENA_R + 0.5 ? 999 : z.r;
    this.zoneMat.uniforms.nc.value.set(z.toCx, z.toCy);
    this.zoneMat.uniforms.nr.value = z.toR;
    this.zoneMat.uniforms.showNext.value = z.toR < z.r - 0.1 ? 1 : 0;

    for (const bt of this.dynamic) bt.begin();
    this.drawHazards(g);
    this.drawPickups(g);
    this.drawFighters(g);
    this.drawProjectiles(g);
    this.drawParticles(g);
    for (const bt of this.dynamic) bt.end();
    this.renderer.render(this.scene, this.camera);
    this.updateLabels(g);
  }

  private drawHazards(g: Game): void {
    const h = g.haz;
    const bt = this.b.hazard;
    for (let i = 0; i < h.count; i++) {
      const s = 0.65 * h.grow[i] * Math.min(1, h.life[i] * 4);
      bt.push(h.x[i], h.y[i], h.rot[i], s, s, 0x3a3a3a);
    }
  }

  private drawPickups(g: Game): void {
    const pk = g.picks;
    const { crystal, crystalOutline, orb, heart, crateOutline, crateFill, shape } = this.b;
    const t = g.time;
    for (let i = 0; i < pk.count; i++) {
      const x = pk.x[i], y = pk.y[i];
      switch (pk.kind[i]) {
        case PK_CRYSTAL: {
          const s = 0.42 + Math.sin(t * 4 + i) * 0.04;
          crystalOutline.push(x, y, Math.PI / 2, s + 0.14, s + 0.14, INK);
          crystal.push(x, y, Math.PI / 2, s, s, 0xf2c230);
          break;
        }
        case PK_ORB: orb.push(x, y, 0, 0.16, 0.16, 0xf0a000); break;
        case PK_HEART: {
          const s = 0.75 + Math.sin(t * 6) * 0.05;
          heart.push(x, y, 0, s, s, 0xe8202a);
          break;
        }
        case PK_CRATE: {
          const w = WEAPONS[pk.weapon[i]];
          const bob = Math.sin(t * 3 + i) * 0.05;
          crateOutline.push(x, y + bob, 0, 1.25, 1.25, INK);
          crateFill.push(x, y + bob, 0, 1.05, 1.05, 0xfff7d6);
          shape[w.shape].push(x, y + bob, Math.PI / 4, 0.8, 0.8, w.color);
          break;
        }
      }
    }
  }

  private drawFighters(g: Game): void {
    const { body, ring, arms, hpBg, hpFg, shape, aim } = this.b;
    for (const f of g.fighters) {
      if (!f.alive) continue;
      const w = WEAPONS[f.weapon];
      const r = f.radius;
      const fa = f.facing;
      // 팔: 걸을 땐 앞뒤 교차, 쏠 땐 한 팔 앞으로 뻗기
      const swing = Math.sin(f.walkPhase) * 0.55 * Math.min(1, Math.hypot(f.vx, f.vy) / 3);
      for (let side = -1; side <= 1; side += 2) {
        const sa = fa + side * (Math.PI / 2);
        const shx = f.x + Math.cos(sa) * r * 0.82;
        const shy = f.y + Math.sin(sa) * r * 0.82;
        let armA: number;
        let len = 0.78;
        if (f.firePose > 0 || f.aiming) {
          // 쏘는 자세: 왼팔(+1)은 조준 방향으로 쭉, 오른팔(-1)은 당기듯 짧게
          armA = side === 1 ? fa - 0.28 : fa + 0.75;
          len = side === 1 ? 1.05 : 0.55;
        } else {
          armA = fa + side * 0.95 + swing * side;
        }
        arms.push(shx, shy, armA, len, 0.2, INK);
        if (side === 1) {
          const hx = shx + Math.cos(armA) * len;
          const hy = shy + Math.sin(armA) * len;
          const sz = w.shape === 'disc' ? 0.32 : w.shape === 'spear' ? 1.1 : 0.62;
          shape[w.shape].push(hx, hy, f.firePose > 0 || f.aiming ? fa : armA, sz, sz, w.color);
        }
      }
      const flash = f.hitFlash > 0;
      body.push(f.x, f.y, 0, r, r, flash ? 0xe8202a : INK);
      ring.push(f.x, f.y, 0, r + 0.13, r + 0.13, f.accent);
      if (f.spawnShield > 0 && ((g.time * 6) | 0) % 2 === 0) ring.push(f.x, f.y, 0, 1.3, 1.3, 0x9fb7d9);
      if (f.stats.shieldStill > 0 && f.stillTime > 0.25) ring.push(f.x, f.y, 0, 1.05, 1.05, 0x38b6ff);
      // 위성
      const n = f.stats.satellites;
      for (let k = 0; k < n; k++) {
        const a = g.time * 3.6 + (k / n) * Math.PI * 2;
        shape.star.push(f.x + Math.cos(a) * 1.8, f.y + Math.sin(a) * 1.8, g.time * 14, 0.55, 0.55, 0x333333);
      }
      // 폭탄 종자
      if (f.stats.bombPet > 0) {
        const [px, py] = g.petPos(f);
        body.push(px, py, 0, 0.26, 0.26, INK);
        ring.push(px, py, 0, 0.34, 0.34, f.accent);
      }
      // 체력 바
      const bw = 1.4;
      const bx = f.x - bw / 2, by = f.y - r - 0.42;
      hpBg.push(bx - 0.05, by, 0, bw + 0.1, 0.22, INK);
      const k = Math.max(0, f.hp / f.maxHp);
      hpFg.push(bx, by, 0, bw * k, 0.12, k < 0.3 ? 0xe8202a : f.isPlayer ? 0x2fae5f : 0xf4f0e4);
      // 조준 점선 (플레이어)
      if (f.isPlayer) {
        const ac = Math.cos(f.aim), as = Math.sin(f.aim);
        for (let d = 1.5; d <= 3.1; d += 0.55) aim.push(f.x + ac * d, f.y + as * d, 0, 0.07, 0.07, 0x8a8a8a);
      }
    }
  }

  private drawProjectiles(g: Game): void {
    const p = g.proj;
    const { shape, beam, slash } = this.b;
    for (let i = 0; i < p.count; i++) {
      const fl = p.flags[i];
      if (fl & PF_GROUNDSPIKE) continue;
      if (fl & PF_VISUAL) {
        const k = Math.max(0, p.life[i] / p.maxLife[i]);
        if (p.trail[i] === 1) beam.push(p.x[i], p.y[i], p.base[i], p.size[i], 0.08 + 0.22 * k, p.color[i]);
        else if (p.trail[i] === 2) slash.push(p.x[i], p.y[i], p.base[i], p.size[i] * (1.1 - k * 0.2), p.size[i] * (1.1 - k * 0.2), p.color[i]);
        continue;
      }
      const w = WEAPONS[p.weapon[i]];
      if (fl & PF_CROSSJET) {
        shape.arrow.push(p.x[i], p.y[i], p.base[i], 0.9, 1.6, 0xff6a1a);
        continue;
      }
      const rot = w.shape === 'arrow' || w.shape === 'spear' ? Math.atan2(p.vy[i], p.vx[i]) : p.spin[i];
      let s = p.size[i];
      if (fl & PF_SPINNING) s *= 1.15;
      if (w.behavior === 'explode' || w.behavior === 'cross') s *= 1 + Math.sin(p.t[i] * 20) * 0.08;
      shape[w.shape].push(p.x[i], p.y[i], rot, s, s, p.color[i]);
    }
  }

  private drawParticles(g: Game): void {
    const p = g.parts;
    const { pq, pbar } = this.b;
    for (let i = 0; i < p.count; i++) {
      const k = p.life[i] / p.maxLife[i];
      const s = p.size[i] * (0.3 + 0.7 * k);
      if (p.shape[i] === 1) pbar.push(p.x[i], p.y[i], p.rot[i], s, 0.13, p.color[i]);
      else pq.push(p.x[i], p.y[i], p.rot[i], s, s, p.color[i]);
    }
  }

  private updateLabels(g: Game): void {
    const fs = g.fighters;
    while (this.labels.length < fs.length) {
      const d = document.createElement('div');
      d.className = 'name-tag';
      this.labelRoot.appendChild(d);
      this.labels.push(d);
      this.labelText.push('');
    }
    for (let i = 0; i < this.labels.length; i++) {
      const el = this.labels[i];
      const f = fs[i];
      if (!f || !f.alive || g.state === 'menu') { if (el.style.display !== 'none') el.style.display = 'none'; continue; }
      const sx = ((f.x - this.camera.position.x) / this.viewW + 0.5) * this.width;
      const sy = (0.5 - (f.y + f.radius + 0.35 - this.camera.position.y) / VIEW_H) * this.height;
      if (sx < -80 || sx > this.width + 80 || sy < -40 || sy > this.height + 40) { el.style.display = 'none'; continue; }
      el.style.display = '';
      const txt = `Lv${f.level} ${f.name}`;
      if (this.labelText[i] !== txt) { el.textContent = txt; this.labelText[i] = txt; el.classList.toggle('me', f.isPlayer); }
      el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
    }
  }

  info(): { calls: number; triangles: number } {
    return { calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles };
  }
}
