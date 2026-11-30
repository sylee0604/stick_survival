// 브라우저 QA: 실제 입력으로 메뉴→전투→레벨업→무기 12종→파티클 스트레스→한 판 끝까지 시뮬.
// 사용: npm run build && npx vite preview --port 4188 &  →  node scripts/qa.mjs [chromePath]
import { chromium } from '@playwright/test';
import fs from 'node:fs';

const exe = process.argv[2] || process.env.CHROME_PATH;
const url = process.env.QA_URL || 'http://127.0.0.1:4188/';
const out = 'artifacts/qa';
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ executablePath: exe, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
const diag = () => page.evaluate(() => window.__STICK_DIAG__);
const report = {};
const wait = (ms) => page.waitForTimeout(ms);

await page.goto(url);
await page.waitForFunction(() => window.__STICK_DIAG__ && window.__STICK_DIAG__.frame > 5);
await wait(500);
await page.screenshot({ path: `${out}/01-menu.png` });

// 실제 클릭으로 부메랑 선택 후 시작
await page.locator('.wcard', { hasText: '부메랑' }).click();
await page.locator('#start-btn').click();
await wait(600);
let d = await diag();
report.started = d.state;

// 실제 키 이동
const x0 = d.player.x, y0 = d.player.y;
await page.keyboard.down('KeyD');
await wait(700);
await page.keyboard.up('KeyD');
d = await diag();
report.moveDx = +(d.player.x - x0).toFixed(2);

// 실제 마우스 조준 + 발사 (누르고 있기)
await page.mouse.move(900, 300);
await page.mouse.down();
await wait(1200);
d = await diag();
report.shotsWhileHolding = d.shots;
report.projectilesInFlight = d.counts.projectiles;
await page.screenshot({ path: `${out}/02-firing-boomerang.png` });
await page.mouse.up();

// 레벨업 → 카드 화면 → 키 1
await page.evaluate(() => window.__STICK__.grantXp(80));
await wait(300);
d = await diag();
report.levelupState = d.state;
await page.screenshot({ path: `${out}/03-levelup.png` });
await page.keyboard.press('Digit1');
await wait(200);
d = await diag();
report.afterPick = { state: d.state, skills: d.player.skills };

// 무기 12종: 각자 1.2초 발사, 오류 확인
const weapons = (['bow', 'homing', 'shuriken', 'boomerang', 'bomb', 'crossbomb', 'javelin', 'fireball', 'laser', 'groundspike', 'saber', 'sickle']);
report.weapons = {};
for (const w of weapons) {
  await page.evaluate((id) => {
    const S = window.__STICK__;
    S.start(id, 7);
    const g = S.game;
    // 근처에 봇 하나를 데려와 명중 확인
    const p = g.player, e = g.fighters[1];
    e.x = p.x + (id === 'saber' ? 1.9 : 4.0); e.y = p.y; e.spawnShield = 0; e.bot.moveX = 0; e.bot.moveY = 0; e.bot.think = 1e9; e.bot.wantFire = false; e.hp = e.maxHp = 400;
    for (const f of g.fighters.slice(2)) { f.x = -p.x; f.y = -p.y; }
  }, w);
  await page.waitForTimeout(400); // 카메라 따라잡기
  const aimAt = await page.evaluate(() => { const g = window.__STICK__.game; const e = g.fighters[1]; const v = window.__STICK__.view; return v.worldToScreen(e.x, e.y); });
  await page.mouse.move(aimAt[0], aimAt[1]);
  await page.mouse.down();
  let maxProj = 0;
  for (let k = 0; k < 6; k++) { await wait(200); maxProj = Math.max(maxProj, (await diag()).counts.projectiles); }
  if (['laser', 'saber', 'crossbomb', 'sickle', 'groundspike'].includes(w)) await page.screenshot({ path: `${out}/04-weapon-${w}.png` });
  await page.mouse.up();
  const r = await page.evaluate(() => { const g = window.__STICK__.game; const e = g.fighters[1]; return { dmgDealt: Math.round(400 - e.hp), targetAlive: e.alive, shots: g.stats.shots }; });
  report.weapons[w] = { maxProj, ...r };
}

// 스킬 조합 다수 + 파티클 스트레스
await page.evaluate(() => {
  const S = window.__STICK__; S.start('bow', 11);
  for (const id of ['front', 'front', 'front', 'side', 'side', 'back', 'wave', 'spikes', 'satellite', 'satellite', 'satellite', 'bombpet', 'followup', 'followup', 'crit']) S.learn(id);
});
await page.mouse.move(800, 360);
await page.mouse.down();
await wait(1500);
await page.evaluate(() => window.__STICK__.stress(3000));
await wait(150);
d = await diag();
report.stress = { particles: d.counts.particles, projectiles: d.counts.projectiles, hazards: d.counts.hazards, drawCalls: d.drawCalls, cpuMs: d.cpuMs, fps: d.fps };
await page.screenshot({ path: `${out}/05-stress.png` });
await page.mouse.up();

// 시뮬 처리 비용 측정: 최대 부하에서 step() 1회 시간
report.stepCost = await page.evaluate(() => {
  const g = window.__STICK__.game;
  g.stress(4000);
  const t0 = performance.now();
  for (let i = 0; i < 120; i++) g.step(1 / 60);
  return { msPerStep: +((performance.now() - t0) / 120).toFixed(3), particles: g.parts.count };
});

// 한 판 끝까지 (플레이어 무적, 시간 빨리감기) → 봇끼리 싸워 구역 축소/탈락 진행 확인
report.fullMatch = await page.evaluate(() => {
  const S = window.__STICK__; S.start('bow', 3);
  const g = S.game;
  const log = [];
  for (let s = 0; s < 60 * 300; s++) {
    g.player.hp = g.player.maxHp; g.player.spawnShield = 1; g.player.pendingLevels = 0;
    g.step(1 / 60);
    if (s % (60 * 30) === 0) log.push({ t: Math.round(g.time), alive: g.aliveCount(), zoneR: +g.zone.r.toFixed(1) });
    if (g.state !== 'playing') break;
    if (g.aliveCount() <= 1) break;
  }
  const botLv = g.fighters.slice(1).map((f) => f.level);
  return { endTime: Math.round(g.time), alive: g.aliveCount(), state: g.state, log, maxBotLevel: Math.max(...botLv) };
});

// 실제 패배 → 결과 화면 → R 재시작
await page.evaluate(() => { const S = window.__STICK__; S.start('bow', 5); const g = S.game; g.player.spawnShield = 0; g.damage(g.player, 999, 1, 0, false); });
await wait(1600);
d = await diag();
report.deathState = d.state;
await page.screenshot({ path: `${out}/06-result.png` });
await page.keyboard.press('KeyR');
await wait(400);
d = await diag();
report.afterRetry = { state: d.state, alive: d.alive, hp: d.player.hp };

// 평상시 플레이 화면 (봇 근처)
await wait(2500);
await page.screenshot({ path: `${out}/07-gameplay.png` });

report.errors = errors;
fs.writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
await browser.close();
