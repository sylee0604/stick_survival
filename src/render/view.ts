import * as THREE from 'three';
import { Batch } from './batch';
import { Geo } from './shapes';
import { WEAPONS } from '../data/weapons';
import { HELD_SPRITES, PROJ_SPRITES, SpriteBatches, saberParts, type Part } from './sprites';
import { ARENA_R } from '../game/world';
import { BOSS_ACCENT, BOSS_BODY, INK, type Game } from '../game/game';
import { PF_SPINNING, PF_VISUAL, PF_GROUNDSPIKE, PF_CROSSJET, PK_CRATE, PK_CRYSTAL, PK_HEART, PK_ORB } from '../game/pools';

THREE.ColorManagement.enabled = false; // 색 변환 없이 그대로 (가볍고 단순)

const PAPER = 0xf4f0e4;
const ENEMY_SHOT_COLOR = 0x8a1f1f; // game.ts의 적 투사체 색과 같아야 함
const FIRE_JET: Part[] = [
  ['circle', -0.3, 0, 0, 0.3, 0.22, 0xffb040, 1],
  ['circle', 0, 0, 0, 0.4, 0.4, 0xff6a1a, 1],
];
/** 손에 쥔 모양 크기 */
function heldScale(id: string): number {
  return id === 'bomb' || id === 'crossbomb' ? 0.62 : id === 'fireball' ? 0.7 : id === 'javelin' ? 1.2 : id === 'laser' ? 0.7 : 0.6;
}
const PET_COLORS = [0x444444, 0x888888, 0xff6a1a, 0xd0306a, 0x2a6df5];
const PAPER_OUT = 0xe2dccd;
const BASE_VIEW_H = 21;

export class View {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.OrthographicCamera;
  private viewH = BASE_VIEW_H;
  private viewW = BASE_VIEW_H;
  /** 목표 시야 높이: 사거리 배율에 따라 넓어짐 */
  targetViewH = BASE_VIEW_H;
  private width = 1;
  private height = 1;
  camX = 0;
  camY = 0;
  maxDpr = 1.5;
  private obstaclesBuilt = -1;
  private readonly labels: HTMLDivElement[] = [];
  private readonly labelText: string[] = [];

  private readonly b = {
    obOutline: new Batch(Geo.quad(), 128, 0.8),
    obFill: new Batch(Geo.quad(), 128, 0.81),
    hazard: new Batch(Geo.spikeCluster(), 3000, 1.0),
    crystalOutline: new Batch(Geo.diamond(), 1000, 1.1),
    crystal: new Batch(Geo.diamond(), 1000, 1.11),
    orb: new Batch(Geo.circle(), 1200, 1.12),
    heart: new Batch(Geo.heart(), 400, 1.13),
    crateOutline: new Batch(Geo.quad(), 12, 1.14),
    crateFill: new Batch(Geo.quad(), 12, 1.15),
    arms: new Batch(Geo.bar(), 140, 3.1),
    body: new Batch(Geo.circle(), 80, 3.0),
    ring: new Batch(Geo.ring(0.84), 140, 3.05),
    aim: new Batch(Geo.circle(), 8, 2.5),
    beam: new Batch(Geo.quad(), 1500, 3.9),
    slash: new Batch(Geo.slash(), 600, 3.9),
    // 레벨업 상자 화살표·위성 표창·십자 불꽃 등 단순 모양 (무기 투사체는 sprites 사용)
    shape: {
      arrow: new Batch(Geo.arrow(), 1200, 4),
      star: new Batch(Geo.star(), 400, 4),
    },
    pq: new Batch(Geo.quad(), 6000, 5),
    pbar: new Batch(Geo.bar(), 400, 5.01),
    hpBg: new Batch(Geo.bar(), 70, 6),
    hpFg: new Batch(Geo.bar(), 70, 6.01),
  };
  private readonly dynamic: Batch[];
  /** 무기별 투사체·손에 든 무기 (부품 모양별 배치 7개) */
  private readonly sprites = new SpriteBatches(7000, 4.2);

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


    const all: Batch[] = [];
    for (const [k, v] of Object.entries(this.b)) {
      if (k === 'shape') for (const s of Object.values(v as Record<string, Batch>)) all.push(s);
      else all.push(v as Batch);
    }
    all.push(...this.sprites.all());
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
    this.viewW = (this.viewH * w) / h;
    const cam = this.camera;
    cam.left = -this.viewW / 2; cam.right = this.viewW / 2;
    cam.top = this.viewH / 2; cam.bottom = -this.viewH / 2;
    cam.updateProjectionMatrix();
  }

  worldToScreen(x: number, y: number): [number, number] {
    return [((x - this.camera.position.x) / this.viewW + 0.5) * this.width, (0.5 - (y - this.camera.position.y) / this.viewH) * this.height];
  }

  screenToWorld(sx: number, sy: number): [number, number] {
    return [this.camX + (sx / this.width - 0.5) * this.viewW, this.camY - (sy / this.height - 0.5) * this.viewH];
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

  /** 시야 절반 크기 (게임의 화면 밖 판정용) */
  halfExtents(): [number, number] {
    return [this.viewW / 2, this.viewH / 2];
  }

  render(g: Game, dt: number, obstaclesVersion: number): void {
    const p0 = g.player;
    if (p0) this.targetViewH = BASE_VIEW_H * Math.min(2.4, Math.sqrt(Math.max(1, p0.stats.rangeMul))); // 시야는 최대 2.4배 (너무 넓으면 캐릭터가 너무 작아짐)
    this.viewH += (this.targetViewH - this.viewH) * (1 - Math.exp(-dt * 3));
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
          // 레벨업 상자: 금색 상자 + 위쪽 화살표 2개
          const bob = Math.sin(t * 3 + i) * 0.06;
          const glow = 1.3 + Math.sin(t * 5) * 0.06;
          crateOutline.push(x, y + bob, 0, glow, glow, INK);
          crateFill.push(x, y + bob, 0, glow - 0.2, glow - 0.2, 0xf2c230);
          shape.arrow.push(x - 0.22, y + bob, Math.PI / 2, 0.8, 1.2, INK);
          shape.arrow.push(x + 0.22, y + bob, Math.PI / 2, 0.8, 1.2, INK);
          break;
        }
      }
    }
  }

  private drawFighters(g: Game): void {
    const { body, ring, arms, hpBg, hpFg, shape, aim } = this.b;
    const minThick = 2.5 / ((this.height * this.renderer.getPixelRatio()) / this.viewH);
    for (const f of g.fighters) {
      if (!f.alive) continue;
      const w = WEAPONS[f.weapon];
      const r = f.radius;
      const fa = f.facing;
      // 팔: 항상 조준 자세 (왼팔(+1)은 조준 방향으로 쭉, 오른팔(-1)은 당기듯 짧게). 걸을 때 흔들지 않음
      for (let side = -1; side <= 1; side += 2) {
        const sa = fa + side * (Math.PI / 2);
        const shx = f.x + Math.cos(sa) * r * 0.82;
        const shy = f.y + Math.sin(sa) * r * 0.82;
        let armA = side === 1 ? fa - 0.28 : fa + 0.75;
        let len = side === 1 ? 1.05 : 0.55;
        // 광선검: 칼날 방향(휘두르기)에 맞춰 팔도 같이 움직임
        let blade = 0;
        if (w.kind === 'melee' && side === 1) {
          const u = (g.time - f.swingAt) / 0.18;
          if (u >= 0 && u < 1) {
            const e = 1 - (1 - u) * (1 - u); // 처음 빠르고 끝에서 느려짐
            blade = fa + f.swingSide * (1.25 - 2.5 * e);
          } else blade = fa - 0.55; // 평소: 칼을 앞쪽으로 비스듬히
          armA = blade + 0.15;
          len = 0.9;
        }
        arms.push(shx, shy, armA, len, 0.2, INK);
        if (side === 1) {
          const hx = shx + Math.cos(armA) * len;
          const hy = shy + Math.sin(armA) * len;
          const enemy = !f.isPlayer;
          if (w.kind === 'melee') this.sprites.draw(saberParts(2.0 * Math.sqrt(f.stats.sizeMul)), hx, hy, blade, 1, enemy, minThick, g.time);
          else if (HELD_SPRITES[w.id]) this.sprites.draw(HELD_SPRITES[w.id], hx, hy, fa, 1, enemy, minThick, g.time);
          else {
            const held = PROJ_SPRITES[w.id];
            if (held && held.length) this.sprites.draw(held, hx, hy, fa, heldScale(w.id), enemy, minThick, g.time);
          }
        }
      }
      const flash = f.hitFlash > 0;
      body.push(f.x, f.y, 0, r, r, flash ? 0xe8202a : f.boss ? BOSS_BODY : INK);
      ring.push(f.x, f.y, 0, r + 0.13, r + 0.13, f.accent);
      if (f.spawnShield > 0 && ((g.time * 6) | 0) % 2 === 0) ring.push(f.x, f.y, 0, 1.3, 1.3, 0x9fb7d9);
      // 위성
      const n = f.stats.satellites;
      for (let k = 0; k < n; k++) {
        const a = g.time * 3.6 + (k / n) * Math.PI * 2;
        shape.star.push(f.x + Math.cos(a) * 1.8, f.y + Math.sin(a) * 1.8, g.time * 14, 0.55, 0.55, 0x333333);
      }
      // 종자: 작은 졸라맨 머리 + 종류별 색 테두리 (폭탄·표창·불공·추적·조준)
      if (f.isPlayer || f.elite) {
        const pets = g.petList(f);
        for (let k = 0; k < pets.length; k++) {
          const [px, py] = g.petPos(f, k);
          body.push(px, py, 0, 0.26, 0.26, INK);
          ring.push(px, py, 0, 0.36, 0.36, PET_COLORS[pets[k]]);
        }
      }
      // 체력 바
      const bw = f.boss ? 3.0 : f.elite ? 2.2 : 1.4;
      const bx = f.x - bw / 2, by = f.y - r - 0.42;
      hpBg.push(bx - 0.05, by, 0, bw + 0.1, 0.22, INK);
      const k = Math.max(0, f.hp / f.maxHp);
      hpFg.push(bx, by, 0, bw * k, 0.12, f.isPlayer ? (k < 0.3 ? 0xe8202a : 0x2fae5f) : f.boss ? BOSS_ACCENT : f.elite ? 0xf0a020 : 0xe8483b);
      // 조준 점선 (플레이어)
      if (f.isPlayer) {
        const ac = Math.cos(f.aim), as = Math.sin(f.aim);
        for (let d = 1.5; d <= 3.1; d += 0.55) aim.push(f.x + ac * d, f.y + as * d, 0, 0.07, 0.07, 0x8a8a8a);
      }
    }
  }

  private drawProjectiles(g: Game): void {
    const p = g.proj;
    const { beam, slash } = this.b;
    // 화면 1유닛당 실제 픽셀 수 (해상도 배율 포함). 시야가 넓어지거나 해상도가 낮아져도
    // 얇은 화살·창이 최소 약 2.5픽셀 두께를 유지하도록 두께만 키움 (반투명하게 깜빡이는 현상 방지)
    const ppu = (this.height * this.renderer.getPixelRatio()) / this.viewH;
    const minBeam = 2.5 / ppu;
    for (let i = 0; i < p.count; i++) {
      const fl = p.flags[i];
      if (fl & PF_GROUNDSPIKE) continue;
      if (fl & PF_VISUAL) {
        const k = Math.max(0, p.life[i] / p.maxLife[i]);
        if (p.trail[i] === 1) beam.push(p.x[i], p.y[i], p.base[i], p.size[i], Math.max(minBeam, 0.08 + 0.22 * k), p.color[i]);
        else if (p.trail[i] === 2) slash.push(p.x[i], p.y[i], p.base[i], p.size[i] * (1.1 - k * 0.2), p.size[i] * (1.1 - k * 0.2), p.color[i] === ENEMY_SHOT_COLOR ? 0xf0a0a0 : 0xb8e4ff); // 휘두른 자리 잔상
        continue;
      }
      const w = WEAPONS[p.weapon[i]];
      if (fl & PF_CROSSJET) {
        // 십자폭탄 불꽃 줄기: 작은 불덩이
        this.sprites.draw(FIRE_JET, p.x[i], p.y[i], p.base[i], 0.8, false, minBeam, g.time);
        continue;
      }
      const parts = PROJ_SPRITES[w.id];
      if (!parts || !parts.length) continue;
      // 화살·창·레이저·폭탄·불덩이는 날아가는 방향, 표창·부메랑·낫은 회전
      const spins = w.id === 'shuriken' || w.id === 'boomerang' || w.id === 'sickle';
      const rot = spins ? p.spin[i] : Math.atan2(p.vy[i], p.vx[i]);
      let sc = p.size[i] * (w.id === 'bomb' || w.id === 'crossbomb' || w.id === 'fireball' ? 2 : 1);
      if (fl & PF_SPINNING) sc *= 1.15;
      if (w.behavior === 'explode' || w.behavior === 'cross') sc *= 1 + Math.sin(p.t[i] * 20) * 0.06;
      this.sprites.draw(parts, p.x[i], p.y[i], rot, sc, p.color[i] === ENEMY_SHOT_COLOR, minBeam, g.time);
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
      if (!f || !f.alive || g.state === 'menu' || !(f.isPlayer || f.elite)) { if (el.style.display !== 'none') el.style.display = 'none'; continue; }
      const sx = ((f.x - this.camera.position.x) / this.viewW + 0.5) * this.width;
      const sy = (0.5 - (f.y + f.radius + 0.35 - this.camera.position.y) / this.viewH) * this.height;
      if (sx < -80 || sx > this.width + 80 || sy < -40 || sy > this.height + 40) { el.style.display = 'none'; continue; }
      el.style.display = '';
      const txt = f.isPlayer ? `Lv${f.level} 나` : f.name;
      if (this.labelText[i] !== txt) { el.textContent = txt; this.labelText[i] = txt; el.classList.toggle('me', f.isPlayer); el.classList.toggle('elite', f.elite && !f.boss); el.classList.toggle('boss', f.boss); }
      el.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
    }
  }

  info(): { calls: number; triangles: number } {
    return { calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles };
  }
}
