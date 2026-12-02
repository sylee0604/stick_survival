import { WEAPONS, type WeaponDef } from '../data/weapons';
import type { SkillDef } from '../data/skills';
import { PK_CRATE, type FeedEvent, type Game } from '../game/game';
import { ARENA_R } from '../game/world';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export function weaponIcon(w: WeaponDef): string {
  const s = 'stroke="#151515" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" fill="none"';
  const c = '#' + w.color.toString(16).padStart(6, '0');
  switch (w.id) {
    case 'bow': return `<svg viewBox="0 0 56 40"><path ${s} d="M14 4 Q34 20 14 36"/><path ${s} d="M14 4 L14 36"/><path ${s} d="M10 20 H48 M42 14 L48 20 L42 26"/></svg>`;
    case 'homing': return `<svg viewBox="0 0 56 40"><path ${s} d="M6 32 Q20 4 46 16"/><path ${s} d="M40 9 L47 16 L39 21"/><circle cx="50" cy="30" r="4" fill="${c}"/></svg>`;
    case 'shuriken': return `<svg viewBox="0 0 56 40"><path ${s} d="M28 4 L32 16 L44 20 L32 24 L28 36 L24 24 L12 20 L24 16 Z"/></svg>`;
    case 'boomerang': return `<svg viewBox="0 0 56 40"><path ${s} d="M8 34 L28 8 L48 34 L40 34 L28 18 L16 34 Z"/></svg>`;
    case 'bomb': return `<svg viewBox="0 0 56 40"><circle ${s} cx="26" cy="24" r="11"/><path ${s} d="M33 15 Q38 6 46 8"/><path ${s} d="M48 4 L50 8 M52 8 L48 9"/></svg>`;
    case 'crossbomb': return `<svg viewBox="0 0 56 40"><circle ${s} cx="28" cy="20" r="7"/><path ${s} stroke="${c}" d="M28 2 V10 M28 30 V38 M10 20 H18 M38 20 H46"/></svg>`;
    case 'javelin': return `<svg viewBox="0 0 56 40"><path ${s} d="M4 34 L48 8"/><path ${s} d="M40 8 L50 6 L46 15"/></svg>`;
    case 'fireball': return `<svg viewBox="0 0 56 40"><circle ${s} cx="34" cy="20" r="9"/><path ${s} d="M24 14 L8 10 M24 20 L4 20 M24 26 L8 30"/></svg>`;
    case 'laser': return `<svg viewBox="0 0 56 40"><path ${s} d="M6 20 H50" stroke="${c}" stroke-width="5"/><circle ${s} cx="8" cy="20" r="5"/></svg>`;
    case 'groundspike': return `<svg viewBox="0 0 56 40"><path ${s} d="M4 34 L10 22 L16 34 M18 34 L25 16 L32 34 M34 34 L42 8 L50 34"/></svg>`;
    case 'saber': return `<svg viewBox="0 0 56 40"><path ${s} d="M10 32 L16 26"/><path ${s} stroke="${c}" stroke-width="5" d="M17 25 L46 6"/></svg>`;
    case 'sickle': return `<svg viewBox="0 0 56 40"><path ${s} d="M16 36 L26 14"/><path ${s} d="M26 14 Q36 2 50 10 Q38 8 30 18"/></svg>`;
  }
  return '';
}

function pips(v: number): string {
  const n = Math.max(1, Math.min(5, Math.round(v)));
  return '●'.repeat(n) + '○'.repeat(5 - n);
}

export function weaponStatsHtml(w: WeaponDef): string {
  const dps = w.dmg / w.cooldown;
  return `<div><b>${w.name}</b> — ${w.desc}</div>
    <div class="stat-row"><span>피해 <span class="pips">${pips(w.dmg / 8)}</span></span>
    <span>초당 피해 <span class="pips">${pips(dps / 12)}</span></span>
    <span>사거리 <span class="pips">${pips(w.range / 2.6)}</span></span></div>`;
}

export class Hud {
  private readonly root = $('hud');
  private readonly alive = $('alive');
  private readonly level = $('level');
  private readonly xpFill = $('xp-fill');
  private readonly kills = $('kills');
  private readonly zoneChip = $('zone-chip');
  private readonly zoneTime = $('zone-time');
  private readonly feed = $('feed');
  private readonly toast = $('toast');
  private readonly hpFill = $('hp-fill');
  private readonly hpText = $('hp-text');
  private readonly weaponName = $('weapon-name');
  private readonly skillChips = $('skill-chips');
  private readonly mini = $<HTMLCanvasElement>('minimap').getContext('2d')!;
  private toastTimer = 0;
  private miniTimer = 0;
  private lastSkillKey = '';
  private last: Record<string, string> = {};

  show(v: boolean): void {
    this.root.classList.toggle('hidden', !v);
  }

  private set(el: HTMLElement, key: string, v: string): void {
    if (this.last[key] !== v) { el.textContent = v; this.last[key] = v; }
  }

  update(g: Game, dt: number): void {
    const p = g.player;
    if (!p) return;
    const tt = Math.floor(g.time);
    this.set(this.alive, 'alive', `${Math.floor(tt / 60)}:${String(tt % 60).padStart(2, '0')}`);
    this.set(this.level, 'level', String(p.level));
    this.set(this.kills, 'kills', String(p.kills));
    this.xpFill.style.width = `${(p.xp / p.xpNext) * 100}%`;
    const hpk = Math.max(0, p.hp / p.maxHp);
    this.hpFill.style.width = `${hpk * 100}%`;
    this.hpFill.classList.toggle('low', hpk < 0.3);
    this.set(this.hpText, 'hp', `${Math.ceil(Math.max(0, p.hp))}/${p.maxHp}`);
    this.set(this.weaponName, 'wn', WEAPONS[p.weapon].name);

    const eIn = Math.ceil(g.eliteIn());
    const label = `위협 ${g.threat()}단계 · 적 ${g.enemyCount()} · ${g.nextIsBoss() ? '보스' : '정예'}까지 ${eIn}초`;
    if (this.last.zone !== label) { this.zoneChip.innerHTML = label.replace(/(\d+)/g, '<b>$1</b>'); this.last.zone = label; }
    this.zoneChip.classList.toggle('danger', eIn <= 5);
    void this.zoneTime;

    const key = Object.entries(p.skills).map(([k, v]) => `${k}${v}`).join(',');
    if (key !== this.lastSkillKey) {
      this.lastSkillKey = key;
      this.skillChips.innerHTML = Object.entries(p.skills)
        .map(([id, n]) => `<span class="skill-chip">${g.skillDef(id).name.replace(' +1', '')}${n > 1 ? ' ×' + n : ''}</span>`)
        .join('');
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toast.classList.remove('show');
    }
    this.miniTimer -= dt;
    if (this.miniTimer <= 0) { this.miniTimer = 0.1; this.drawMinimap(g); }
  }

  private drawMinimap(g: Game): void {
    const c = this.mini;
    const S = 150, k = S / 2 / (ARENA_R + 2);
    const tx = (x: number) => S / 2 + x * k;
    const ty = (y: number) => S / 2 - y * k;
    c.clearRect(0, 0, S, S);
    c.fillStyle = '#f4f0e4';
    c.beginPath(); c.arc(S / 2, S / 2, ARENA_R * k, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#bdb5a3';
    for (const o of g.obstacles) c.fillRect(tx(o.x - o.hw), ty(o.y + o.hh), o.hw * 2 * k, o.hh * 2 * k);
    c.fillStyle = '#f2c230';
    for (let i = 0; i < g.picks.count; i++) if (g.picks.kind[i] === PK_CRATE) c.fillRect(tx(g.picks.x[i]) - 3.5, ty(g.picks.y[i]) - 3.5, 7, 7);
    for (let i = 1; i < g.fighters.length; i++) {
      const e = g.fighters[i];
      if (!e.alive) continue;
      c.fillStyle = e.boss ? '#c040ff' : e.elite ? '#f0a020' : '#e8483b';
      const r = e.boss ? 5 : e.elite ? 3.5 : 2;
      c.fillRect(tx(e.x) - r, ty(e.y) - r, r * 2, r * 2);
    }
    const p = g.player;
    if (p.alive) {
      c.fillStyle = '#2a6df5';
      c.beginPath(); c.arc(tx(p.x), ty(p.y), 4, 0, Math.PI * 2); c.fill();
    }
  }

  addFeed(e: FeedEvent): void {
    const d = document.createElement('div');
    d.className = 'feed-item' + (e.mine ? ' mine' : '');
    d.innerHTML = `${esc(e.killer)}<i>${esc(e.weapon)} ▸</i>${esc(e.victim)}`;
    this.feed.prepend(d);
    while (this.feed.children.length > 5) this.feed.lastElementChild?.remove();
    setTimeout(() => d.remove(), 6000);
  }

  showToast(text: string): void {
    this.toast.textContent = text;
    this.toast.classList.add('show');
    this.toastTimer = 2.2;
  }

  reset(): void {
    this.feed.innerHTML = '';
    this.toast.classList.remove('show');
    this.toastTimer = 0;
    this.lastSkillKey = '-';
    this.last = {};
  }
}

export function renderCards(g: Game, choices: SkillDef[], onPick: (i: number) => void): void {
  const cards = $('cards');
  $('lv-title').textContent = `레벨 업! Lv ${g.player.level - g.player.pendingLevels + 1}`;
  cards.innerHTML = '';
  choices.forEach((s, i) => {
    const b = document.createElement('button');
    b.className = 'card' + (s.tag === '무기' ? ' weapon-card' : s.tag === '궤적' ? ' path-card' : '');
    const have = g.player.skills[s.id] ?? 0;
    b.innerHTML = `<span class="key">[${i + 1}]</span><span class="tag">${s.tag}</span><span class="name">${s.name}</span><span class="desc">${s.desc}</span><span class="stack">${s.tag === '무기' ? `현재 무기: ${WEAPONS[g.player.weapon].name}` : s.max === Infinity ? `보유 ${have}` : `보유 ${have}/${s.max}`}</span>`;
    b.addEventListener('click', () => onPick(i));
    cards.appendChild(b);
  });
}

function esc(s: string): string {
  return s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
}
