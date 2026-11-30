import './styles.css';
import { Input } from './core/input';
import { Audio } from './core/audio';
import { Game, STEP } from './game/game';
import { View } from './render/view';
import { Hud, renderCards, weaponIcon, weaponStatsHtml } from './ui/hud';
import { WEAPONS } from './data/weapons';
import { learnSkill } from './game/fighter';

const $ = (id: string) => document.getElementById(id)!;
const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;

const input = new Input(canvas);
const audio = new Audio();
const hud = new Hud();
const view = new View(canvas, $('labels'));

const show = (id: string, v: boolean) => $(id).classList.toggle('hidden', !v);

const game = new Game(input, audio, {
  onFeed: (e) => hud.addFeed(e),
  onLevelUp: (choices) => {
    renderCards(game, choices, (i) => pick(i));
    show('levelup', true);
  },
  onEnd: () => showResult(),
  onToast: (t) => hud.showToast(t),
});

let obstaclesVersion = 0;

// ───────── 메뉴 ─────────
const grid = $('weapon-grid');
function buildMenu(): void {
  grid.innerHTML = '';
  WEAPONS.forEach((w, i) => {
    const b = document.createElement('button');
    b.className = 'wcard' + (i === game.selectedWeapon ? ' sel' : '');
    b.innerHTML = `${weaponIcon(w)}${w.name}`;
    b.addEventListener('click', () => { game.selectedWeapon = i; audio.unlock(); audio.play('click'); buildMenu(); });
    b.addEventListener('dblclick', () => start());
    grid.appendChild(b);
  });
  $('weapon-detail').innerHTML = weaponStatsHtml(WEAPONS[game.selectedWeapon]);
}
buildMenu();

function start(): void {
  audio.unlock();
  game.startMatch();
  obstaclesVersion++;
  hud.reset();
  show('menu', false); show('result', false); show('pause', false); show('levelup', false);
  hud.show(true);
  view.camX = game.player.x; view.camY = game.player.y;
}

function toMenu(): void {
  game.state = 'menu';
  show('result', false); show('pause', false); show('levelup', false);
  hud.show(false);
  buildMenu();
  show('menu', true);
}

function pick(i: number): void {
  game.chooseSkill(i);
  show('levelup', false);
}

function showResult(): void {
  const p = game.player;
  const t = Math.floor(game.time);
  const best = Math.max(t, Number(localStorage.getItem('stick_best') ?? 0) || 0);
  try { localStorage.setItem('stick_best', String(best)); } catch { /* 저장 불가 환경 무시 */ }
  $('result-title').textContent = `${fmt(t)} 생존`;
  $('result-sub').textContent = t >= best ? '최고 기록!' : `최고 기록 ${fmt(best)}`;
  $('result-stats').innerHTML = `처치 <b>${p.kills}</b> · 레벨 <b>${p.level}</b> · 위협 단계 <b>${game.threat()}</b><br/>무기 <b>${WEAPONS[p.weapon].name}</b>`;
  show('result', true);
}

function fmt(t: number): string {
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

$('start-btn').addEventListener('click', start);
$('retry-btn').addEventListener('click', start);
$('menu-btn').addEventListener('click', toMenu);
$('resume-btn').addEventListener('click', () => togglePause());
$('quit-btn').addEventListener('click', toMenu);

function togglePause(): void {
  if (game.state === 'playing') { game.state = 'paused'; show('pause', true); }
  else if (game.state === 'paused') { game.state = 'playing'; show('pause', false); }
}

let debugOn = false;
function handleKeys(): void {
  for (const code of input.consumePressed()) {
    if (code === 'F3') { debugOn = !debugOn; show('debug', debugOn); }
    if (code === 'KeyM' && game.state !== 'dead' && game.state !== 'menu') hud.showToast(audio.toggleMute() ? '소리 끔' : '소리 켬');
    switch (game.state) {
      case 'menu':
        if (code === 'Enter') start();
        if (code === 'ArrowRight' || code === 'ArrowLeft') {
          game.selectedWeapon = (game.selectedWeapon + (code === 'ArrowRight' ? 1 : WEAPONS.length - 1)) % WEAPONS.length;
          buildMenu();
        }
        break;
      case 'playing':
        if (code === 'Escape' || code === 'KeyP') togglePause();
        if (code === 'Space') { input.autoFire = !input.autoFire; hud.showToast(input.autoFire ? '자동 발사 ON' : '자동 발사 OFF'); }
        if (code === 'F4') game.stress(3000);
        break;
      case 'paused':
        if (code === 'Escape' || code === 'KeyP') togglePause();
        break;
      case 'levelup':
        if (code === 'Digit1' || code === 'Numpad1') pick(0);
        if (code === 'Digit2' || code === 'Numpad2') pick(1);
        if (code === 'Digit3' || code === 'Numpad3') pick(2);
        break;
      case 'dead':
        if (code === 'KeyR' && !$('result').classList.contains('hidden')) start();
        if (code === 'KeyM' && !$('result').classList.contains('hidden')) toMenu();
        break;
    }
  }
}

// ───────── 자동 품질 ─────────
let fpsEma = 60;
let lowTime = 0;
let highTime = 0;
function autoQuality(dt: number): void {
  const fps = 1 / Math.max(dt, 1e-4);
  fpsEma += (fps - fpsEma) * 0.05;
  if (fpsEma < 48) { lowTime += dt; highTime = 0; } else if (fpsEma > 58) { highTime += dt; lowTime = 0; }
  if (lowTime > 2 && game.quality > 0.4) {
    game.quality = 0.4; view.maxDpr = 1; lowTime = 0;
  } else if (highTime > 6 && game.quality < 1) {
    game.quality = 1; view.maxDpr = 1.5; highTime = 0;
  }
}

// ───────── 메인 루프 (고정 60Hz 시뮬 + 가변 렌더) ─────────
let last = performance.now();
let acc = 0;
let frame = 0;
let frameMs = 0;
function tick(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  frame++;
  handleKeys();
  if (game.fighters.length) {
    const [wx, wy] = view.screenToWorld(input.mouseX, input.mouseY);
    game.mouseWX = wx; game.mouseWY = wy;
    const [hw, hh] = view.halfExtents();
    game.viewHalfW = hw; game.viewHalfH = hh;
    game.camX = view.camX; game.camY = view.camY;
  }
  const t0 = performance.now();
  if (game.state === 'playing' || game.state === 'dead') {
    acc += dt;
    let steps = 0;
    while (acc >= STEP && steps < 4) { game.step(STEP); acc -= STEP; steps++; }
    if (steps === 4) acc = 0;
  } else acc = 0;
  if (game.fighters.length) {
    view.render(game, dt, obstaclesVersion);
    hud.update(game, dt);
  } else view.renderer.render(view.scene, view.camera);
  frameMs += (performance.now() - t0 - frameMs) * 0.05;
  if (game.state === 'playing') autoQuality(dt);
  publish();
  requestAnimationFrame(tick);
}

function publish(): void {
  const info = view.info();
  const p = game.fighters[0];
  const d = {
    frame, state: game.state, fps: Math.round(fpsEma), cpuMs: +frameMs.toFixed(2), quality: game.quality,
    drawCalls: info.calls, triangles: info.triangles,
    counts: { projectiles: game.proj.count, particles: game.parts.count, hazards: game.haz.count, pickups: game.picks.count },
    enemies: game.fighters.length ? game.enemyCount() : 0, time: +game.time.toFixed(2), threat: game.fighters.length ? game.threat() : 0, viewHalfH: +game.viewHalfH.toFixed(2), spawn: { ...game.stats },
    player: p ? { x: +p.x.toFixed(2), y: +p.y.toFixed(2), hp: +p.hp.toFixed(1), maxHp: p.maxHp, xpNext: p.xpNext, level: p.level, kills: p.kills, alive: p.alive, weapon: WEAPONS[p.weapon].id, skills: { ...p.skills } } : null,
    shots: game.stats.shots,
  };
  window.__STICK_DIAG__ = d;
  if (debugOn && frame % 10 === 0) {
    $('debug').textContent = `FPS ${d.fps}  CPU ${d.cpuMs}ms  품질 ${d.quality}\n드로우콜 ${d.drawCalls}  삼각형 ${d.triangles}\n투사체 ${d.counts.projectiles}  파티클 ${d.counts.particles}\n장판 ${d.counts.hazards}  픽업 ${d.counts.pickups}\nF4: 파티클 3000개 테스트`;
  }
}

// 테스트/QA 훅
window.__STICK__ = {
  start: (weaponId?: string, seed?: number) => {
    if (weaponId) game.selectedWeapon = WEAPONS.findIndex((w) => w.id === weaponId);
    start();
    if (seed !== undefined) { game.startMatch(undefined, seed); obstaclesVersion++; view.camX = game.player.x; view.camY = game.player.y; }
  },
  stress: (n: number) => game.stress(n),
  grantXp: (v: number) => game.addXp(game.player, v),
  pick: (i: number) => pick(i),
  learn: (id: string) => learnSkill(game.player, id),
  game,
  view,
};

requestAnimationFrame((t) => { last = t; tick(t); });

declare global {
  interface Window {
    __STICK_DIAG__?: unknown;
    __STICK__?: unknown;
  }
}
