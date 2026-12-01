// 브라우저 QA (생존 모드): 실제 입력으로 메뉴→이동→발사→처치/하트→레벨업→시야 확장→광선검→화면 밖 스폰→스트레스→사망/재시작
// 사용: npm run build && npm run preview  (다른 창)  →  node scripts/qa.mjs [chrome 경로]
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
const wait = (ms) => page.waitForTimeout(ms);
const report = {};

await page.goto(url);
await page.waitForFunction(() => window.__STICK_DIAG__ && window.__STICK_DIAG__.frame > 5);
await wait(400);
await page.screenshot({ path: `${out}/01-menu.png` });

// 1) 실제 클릭으로 활 선택 → 시작 → WASD 이동 → 마우스 누르고 발사
await page.locator('.wcard', { hasText: '활' }).first().click();
await page.locator('#start-btn').click();
await wait(500);
let d = await diag();
report.start = { state: d.state, maxHp: d.player.maxHp, xpNext: d.player.xpNext };
const x0 = d.player.x;
await page.keyboard.down('KeyD'); await wait(600); await page.keyboard.up('KeyD');
d = await diag();
report.moveDx = +(d.player.x - x0).toFixed(2);
await page.mouse.move(900, 300);
await page.mouse.down(); await wait(1000); await page.mouse.up();
report.shots = (await diag()).shots;

// 2) 적이 화면 밖에서 나오는지 (20초 빨리감기, 플레이어 무적)
report.spawn = await page.evaluate(() => {
  const g = window.__STICK__.game;
  for (let s = 0; s < 60 * 20; s++) { g.player.hp = g.player.maxHp; g.step(1 / 60); }
  return { time: Math.round(g.time), enemies: g.enemyCount(), ...g.stats };
});

// 3) 적 처치 → 하트 100% 드롭 (실제 조준·클릭)
await page.evaluate(() => window.__STICK__.start('javelin', 21));
await wait(300);
let heartsBefore = -1;
for (let n = 0; n < 4; n++) {
  const t = await page.evaluate(() => {
    const S = window.__STICK__; const g = S.game; const p = g.player;
    for (const f of g.fighters.slice(1)) f.alive = false;
    const e = g.fighters[1];
    e.alive = true; e.hp = e.maxHp = 30; e.x = p.x + 5; e.y = p.y; e.bot.think = 1e9; e.bot.wantFire = false; e.bot.moveX = 0; e.bot.moveY = 0; e.spawnShield = 0;
    return { hearts: g.stats.hearts, aim: S.view.worldToScreen(e.x, e.y) };
  });
  if (heartsBefore < 0) heartsBefore = t.hearts;
  await page.mouse.move(t.aim[0], t.aim[1]);
  await page.mouse.down(); await wait(1300); await page.mouse.up();
}
d = await diag();
report.hearts = { kills: d.spawn.kills, heartsDropped: d.spawn.hearts - heartsBefore };
await page.screenshot({ path: `${out}/02-kill-hearts.png` });

// 4) 레벨업 → 카드 → 키 1 / 사거리·시야 확장 효과
await page.evaluate(() => window.__STICK__.grantXp(400));
await wait(300);
report.levelupState = (await diag()).state;
await page.screenshot({ path: `${out}/03-levelup.png` });
await page.keyboard.press('Digit1');
await wait(200);
const vh0 = (await diag()).viewHalfH;
await page.evaluate(() => { for (let i = 0; i < 5; i++) window.__STICK__.learn('range'); });
await wait(2500);
report.rangeVision = { before: vh0, after: (await diag()).viewHalfH };
await page.screenshot({ path: `${out}/04-range-vision.png` });

// 4-2) 레벨업 상자: 실제 키 이동으로 밟아서 즉시 레벨업
report.levelBox = await page.evaluate(() => {
  const S = window.__STICK__; S.start('bow', 31); const g = S.game; const p = g.player;
  for (const f of g.fighters.slice(1)) f.alive = false;
  g.picks.spawn(p.x + 2.5, p.y, 3, 0);
  return { levelBefore: p.level };
});
await page.keyboard.down('KeyD'); await wait(900); await page.keyboard.up('KeyD');
d = await diag();
report.levelBox.state = d.state;
report.levelBox.levelAfter = d.player.level;
await page.screenshot({ path: `${out}/04b-levelbox.png` });
await page.keyboard.press('Digit1');
await wait(200);

// 5) 광선검: 체력/이속 (같은 키 입력으로 활과 비교)
report.saber = await page.evaluate(() => { const S = window.__STICK__; S.start('saber', 2); const p = S.game.player; return { maxHp: p.maxHp, hp: p.hp }; });
await page.keyboard.down('KeyD'); await wait(1000);
const sp1 = await page.evaluate(() => Math.hypot(window.__STICK__.game.player.vx, window.__STICK__.game.player.vy));
await page.keyboard.up('KeyD');
await page.evaluate(() => window.__STICK__.start('bow', 2));
await page.keyboard.down('KeyD'); await wait(1000);
const sp0 = await page.evaluate(() => Math.hypot(window.__STICK__.game.player.vx, window.__STICK__.game.player.vy));
await page.keyboard.up('KeyD');
report.saber.speedRatio = +(sp1 / sp0).toFixed(3);

// 6) 3분 생존 시뮬 (무적, 가장 가까운 적 자동 조준) → 적 수·성능
report.long = await page.evaluate(() => {
  const S = window.__STICK__; S.start('bow', 9); const g = S.game;
  for (const id of ['front', 'front', 'side', 'satellite', 'satellite', 'rate', 'rate', 'pierce']) S.learn(id);
  g.input.autoFire = true;
  const log = [];
  let worst = 0;
  for (let s = 0; s < 60 * 180; s++) {
    g.player.hp = g.player.maxHp;
    if (g.state === 'levelup') g.chooseSkill(0);
    const t = g.nearestHostile(0, g.player.x, g.player.y, 30);
    if (t > 0) { g.mouseWX = g.fighters[t].x; g.mouseWY = g.fighters[t].y; }
    const t0 = performance.now(); g.step(1 / 60); worst = Math.max(worst, performance.now() - t0);
    if (s % (60 * 30) === 0) log.push({ t: Math.round(g.time), enemies: g.enemyCount(), kills: g.stats.kills, proj: g.proj.count, parts: g.parts.count });
  }
  g.input.autoFire = false;
  return { log, final: { enemies: g.enemyCount(), kills: g.stats.kills, hearts: g.stats.hearts, spawned: g.stats.spawned, spawnedOnScreen: g.stats.spawnedOnScreen, level: g.player.level }, worstStepMs: +worst.toFixed(2) };
});
await wait(300);
await page.evaluate(() => window.__STICK__.stress(3000));
await wait(100);
d = await diag();
report.stress = { enemies: d.enemies, particles: d.counts.particles, projectiles: d.counts.projectiles, drawCalls: d.drawCalls, cpuMs: d.cpuMs };
await page.screenshot({ path: `${out}/05-late-game.png` });

// 7) 실제 사망 → 결과 → R
await page.evaluate(() => { const S = window.__STICK__; S.start('bow', 5); const g = S.game; g.player.spawnShield = 0; g.damage(g.player, 999, -1, 0, false); });
await wait(1600);
report.deathState = (await diag()).state;
await page.screenshot({ path: `${out}/06-result.png` });
await page.keyboard.press('KeyR');
await wait(300);
d = await diag();
report.afterRetry = { state: d.state, hp: d.player.hp };

// 8) 평상시 30초 화면
await page.evaluate(() => { const S = window.__STICK__; S.start('boomerang', 13); const g = S.game; g.input.autoFire = true; for (let s = 0; s < 60 * 30; s++) { g.player.hp = g.player.maxHp; if (g.state === 'levelup') g.chooseSkill(0); const t = g.nearestHostile(0, g.player.x, g.player.y, 30); if (t > 0) { g.mouseWX = g.fighters[t].x; g.mouseWY = g.fighters[t].y; } g.step(1 / 60); } g.input.autoFire = false; });
await wait(800);
await page.screenshot({ path: `${out}/07-gameplay-30s.png` });

report.errors = errors;
fs.writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
await browser.close();
