// 파일 없이 Web Audio로 합성하는 아주 가벼운 효과음.
type Sfx = 'shoot' | 'hit' | 'hurt' | 'kill' | 'pickup' | 'level' | 'explode' | 'zone' | 'die' | 'win' | 'click';

export class Audio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  muted = false;
  private last: Record<string, number> = {};

  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      return;
    }
    try {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.35;
      this.master.connect(this.ctx.destination);
    } catch {
      this.ctx = null;
    }
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.35;
    return this.muted;
  }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, vol: number, delay = 0): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private noise(dur: number, vol: number, freq: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const len = Math.floor(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(f).connect(g).connect(this.master);
    src.start();
  }

  play(s: Sfx, vol = 1): void {
    if (!this.ctx || this.muted) return;
    const now = performance.now();
    const gap = s === 'shoot' || s === 'hit' ? 45 : 20;
    if (now - (this.last[s] ?? 0) < gap) return;
    this.last[s] = now;
    switch (s) {
      case 'shoot': this.tone('triangle', 520, 260, 0.07, 0.18 * vol); break;
      case 'hit': this.tone('square', 240, 120, 0.05, 0.12 * vol); break;
      case 'hurt': this.tone('sawtooth', 180, 70, 0.16, 0.25 * vol); break;
      case 'kill': this.tone('square', 660, 990, 0.09, 0.15); this.tone('square', 990, 1320, 0.1, 0.12, 0.08); break;
      case 'pickup': this.tone('sine', 880, 1320, 0.06, 0.1 * vol); break;
      case 'level': [523, 659, 784, 1046].forEach((f, i) => this.tone('triangle', f, f, 0.12, 0.18, i * 0.07)); break;
      case 'explode': this.noise(0.25, 0.4 * vol, 900); break;
      case 'zone': this.tone('sine', 300, 200, 0.5, 0.2); this.tone('sine', 300, 200, 0.5, 0.2, 0.55); break;
      case 'die': this.tone('sawtooth', 300, 40, 0.7, 0.3); break;
      case 'win': [523, 659, 784, 1046, 1318].forEach((f, i) => this.tone('square', f, f, 0.16, 0.14, i * 0.1)); break;
      case 'click': this.tone('sine', 700, 700, 0.04, 0.12); break;
    }
  }
}
