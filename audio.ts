// Procedural sound effects (no external assets needed)
export class Sfx {
  ctx: AudioContext | null = null;
  master!: GainNode;
  noiseBuf!: AudioBuffer;
  enabled = true;
  private lastZap = 0;

  init() {
    if (this.ctx) {
      this.ctx.resume();
      return;
    }
    try {
      const AC = window.AudioContext || (window as any).webkitAudioContext;
      this.ctx = new AC();
      const comp = this.ctx.createDynamicsCompressor();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(comp);
      comp.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 2;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.ambient();
    } catch {
      this.ctx = null;
    }
  }

  private ambient() {
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 380;
    const g = c.createGain();
    g.gain.value = 0.05;
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.12;
    const lg = c.createGain();
    lg.gain.value = 0.03;
    lfo.connect(lg);
    lg.connect(g.gain);
    lfo.start();
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start();
  }

  private noise(dur: number, type: BiquadFilterType, f0: number, f1: number, gain: number, attack = 0.005, q = 1) {
    const c = this.ctx;
    if (!c || !this.enabled) return;
    const t = c.currentTime;
    const s = c.createBufferSource();
    s.buffer = this.noiseBuf;
    s.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = c.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f);
    f.connect(g);
    g.connect(this.master);
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
  }

  private tone(f0: number, f1: number, dur: number, type: OscillatorType, gain: number) {
    const c = this.ctx;
    if (!c || !this.enabled) return;
    const t = c.currentTime;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(10, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  explosion(size = 1) {
    this.noise(1.6 * size + 0.4, 'lowpass', 2400, 70, 1.0, 0.004, 0.7);
    this.noise(0.5, 'bandpass', 900, 200, 0.5, 0.003, 0.8);
    this.tone(110, 28, 1.1 * size + 0.3, 'sine', 0.9);
  }
  whoosh() {
    this.noise(0.6, 'bandpass', 300, 2200, 0.45, 0.12, 1.5);
    this.tone(200, 600, 0.3, 'sawtooth', 0.05);
  }
  charge() {
    this.tone(180, 420, 0.5, 'sawtooth', 0.04);
    this.noise(0.5, 'bandpass', 500, 1400, 0.12, 0.2, 2);
  }
  zap() {
    const c = this.ctx;
    if (!c) return;
    if (c.currentTime - this.lastZap < 0.09) return;
    this.lastZap = c.currentTime;
    this.noise(0.14, 'highpass', 2500, 5000, 0.35, 0.002, 1);
    this.tone(90 + Math.random() * 40, 50, 0.12, 'sawtooth', 0.06);
  }
  slash() {
    this.noise(0.5, 'highpass', 1500, 6000, 0.4, 0.02, 1);
    this.tone(1400, 400, 0.4, 'triangle', 0.08);
  }
  ice() {
    this.noise(0.18, 'highpass', 4000, 7000, 0.22, 0.003, 2);
    this.tone(2400 + Math.random() * 800, 1200, 0.12, 'triangle', 0.04);
  }
  shatter() {
    this.noise(0.35, 'highpass', 3000, 6500, 0.4, 0.002, 1);
  }
  hit() {
    this.noise(0.15, 'lowpass', 900, 200, 0.5, 0.002);
  }
  hurt() {
    this.tone(160, 50, 0.4, 'sawtooth', 0.35);
    this.noise(0.3, 'lowpass', 600, 100, 0.5, 0.002);
  }
  meteor() {
    this.noise(0.9, 'bandpass', 1800, 200, 0.35, 0.05, 1.2);
  }
  wave() {
    this.tone(220, 330, 0.5, 'triangle', 0.15);
    setTimeout(() => this.tone(330, 440, 0.6, 'triangle', 0.15), 200);
  }
  fizzle() {
    this.noise(0.25, 'bandpass', 1500, 300, 0.15, 0.01, 1);
  }
}
