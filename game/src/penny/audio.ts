// Original, synthesised sound effects for Penny & Pigpool (Web Audio API, no audio files).
// Soft toy sounds only: foam "fwip", springy boings, sparkles and Pigpool's oink.

export type PennySfx = 'fire' | 'pop' | 'miss' | 'reload' | 'reloaded' | 'empty' | 'oink' | 'tick' | 'win' | 'lose' | 'click' | 'escape';

export class PennyAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private enabled = true;
  private volume = 0.6;

  configure(enabled: boolean, volume: number): void {
    this.enabled = enabled;
    this.volume = volume;
    if (this.master) this.master.gain.value = enabled ? volume * 0.5 : 0;
  }

  /** Browsers only allow audio after a user gesture. */
  unlock(): void {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.enabled ? this.volume * 0.5 : 0;
      this.master.connect(this.ctx.destination);
    } catch { this.ctx = null; }
  }

  suspend(): void { void this.ctx?.suspend().catch(() => undefined); }
  resume(): void { if (this.ctx?.state === 'suspended') void this.ctx.resume().catch(() => undefined); }

  private tone(freq: number, dur: number, type: OscillatorType, gain: number, slideTo?: number, delay = 0): void {
    const ctx = this.ctx, master = this.master;
    if (!ctx || !master || !this.enabled) return;
    const t0 = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g).connect(master);
    o.start(t0);
    o.stop(t0 + dur + 0.03);
  }

  private noise(dur: number, gain: number, freq: number, type: BiquadFilterType = 'lowpass', delay = 0): void {
    const ctx = this.ctx, master = this.master;
    if (!ctx || !master || !this.enabled) return;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq;
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(f).connect(g).connect(master);
    src.start(ctx.currentTime + delay);
  }

  play(s: PennySfx): void {
    switch (s) {
      case 'fire': this.noise(0.09, 0.22, 2400, 'bandpass'); this.tone(520, 0.08, 'sine', 0.08, 300); break;
      case 'pop':
        this.tone(260, 0.18, 'triangle', 0.25, 620);
        [1319, 1568, 2093].forEach((f, i) => this.tone(f, 0.09, 'sine', 0.07, undefined, 0.06 + i * 0.05));
        break;
      case 'miss': this.noise(0.07, 0.08, 500); break;
      case 'reload': this.tone(300, 0.07, 'square', 0.05); this.tone(420, 0.07, 'square', 0.05, undefined, 0.12); this.noise(0.25, 0.05, 900, 'bandpass', 0.05); break;
      case 'reloaded': this.tone(660, 0.06, 'square', 0.06); this.tone(990, 0.09, 'square', 0.06, undefined, 0.05); break;
      case 'empty': this.tone(180, 0.06, 'square', 0.05); break;
      case 'oink':
        // A friendly cartoon snort: two short, wobbly low tones with a breathy layer.
        this.tone(190, 0.12, 'sawtooth', 0.07, 150); this.noise(0.12, 0.06, 700);
        this.tone(210, 0.14, 'sawtooth', 0.07, 160, 0.16); this.noise(0.12, 0.06, 700, 'lowpass', 0.16);
        break;
      case 'tick': this.tone(1200, 0.04, 'sine', 0.06); break;
      case 'win': [523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.22, 'triangle', 0.14, undefined, i * 0.1)); break;
      case 'lose': [440, 392, 349].forEach((f, i) => this.tone(f, 0.3, 'triangle', 0.12, undefined, i * 0.18)); break;
      case 'click': this.tone(760, 0.04, 'square', 0.05); break;
      case 'escape': this.tone(700, 0.25, 'sine', 0.07, 1400); break;
    }
  }
}
