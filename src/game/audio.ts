import { getSettings, subscribeSettings } from '../lib/storage';

/**
 * All audio is synthesised at runtime with the Web Audio API — no audio files
 * to download, and everything is tuned to sit together in one mix.
 */

export type Sfx =
  | 'shoot'
  | 'hit'
  | 'explode'
  | 'bigExplode'
  | 'shard'
  | 'power'
  | 'hurt'
  | 'dash'
  | 'wave'
  | 'boss'
  | 'gameover'
  | 'nova'
  | 'click'
  | 'countdown'
  | 'go'
  | 'enemyShot'
  | 'rail'
  | 'scatter'
  | 'missile'
  | 'arc';

const MIN_GAP: Partial<Record<Sfx, number>> = {
  shoot: 0.055,
  hit: 0.03,
  explode: 0.04,
  shard: 0.035,
  enemyShot: 0.08,
};

const midi = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

// i – VI – III – VII in A minor: Am, F, C, G
const PROGRESSION = [
  { root: 45, tones: [0, 3, 7] },
  { root: 41, tones: [0, 4, 7] },
  { root: 48, tones: [0, 4, 7] },
  { root: 43, tones: [0, 4, 7] },
];
const ARP_PATTERN = [0, 1, 2, 3, 2, 1, 2, 4, 0, 1, 2, 3, 4, 3, 2, 1];
const BPM = 116;

class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private noise!: AudioBuffer;
  private lastPlayed = new Map<Sfx, number>();

  private musicWanted = false;
  private musicTimer: number | null = null;
  private nextNoteTime = 0;
  private step = 0;
  private intensity = 0;

  constructor() {
    subscribeSettings(() => this.applySettings());
  }

  /** Must be called from a user gesture before the browser lets audio play. */
  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      try {
        this.ctx = new Ctor();
      } catch {
        return;
      }
      const ctx = this.ctx;
      this.master = ctx.createGain();
      this.master.gain.value = 0.9;
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 4;
      this.master.connect(comp).connect(ctx.destination);
      this.sfxBus = ctx.createGain();
      this.musicBus = ctx.createGain();
      this.sfxBus.connect(this.master);
      this.musicBus.connect(this.master);
      const len = ctx.sampleRate;
      this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this.applySettings();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private applySettings(): void {
    if (!this.ctx) return;
    const s = getSettings();
    const t = this.ctx.currentTime;
    this.sfxBus.gain.setTargetAtTime(s.sound ? s.sfxVolume : 0, t, 0.02);
    this.musicBus.gain.setTargetAtTime(s.music ? s.musicVolume * 0.55 : 0, t, 0.05);
    this.updateMusicState();
  }

  /* --------------------------- primitives --------------------------- */

  private tone(
    freq: number,
    dur: number,
    opts: { type?: OscillatorType; vol?: number; slideTo?: number; when?: number; attack?: number; bus?: GainNode; filter?: number } = {},
  ): void {
    const ctx = this.ctx!;
    const when = opts.when ?? ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = opts.type ?? 'sine';
    osc.frequency.setValueAtTime(freq, when);
    if (opts.slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.slideTo), when + dur);
    const vol = opts.vol ?? 0.2;
    const attack = opts.attack ?? 0.004;
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.linearRampToValueAtTime(vol, when + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    let node: AudioNode = osc;
    if (opts.filter) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = opts.filter;
      osc.connect(f);
      node = f;
    }
    node.connect(gain).connect(opts.bus ?? this.sfxBus);
    osc.start(when);
    osc.stop(when + dur + 0.02);
  }

  private burst(
    dur: number,
    opts: { vol?: number; type?: BiquadFilterType; freq?: number; freqTo?: number; when?: number; bus?: GainNode; q?: number } = {},
  ): void {
    const ctx = this.ctx!;
    const when = opts.when ?? ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = opts.type ?? 'lowpass';
    filter.frequency.setValueAtTime(opts.freq ?? 2000, when);
    if (opts.freqTo) filter.frequency.exponentialRampToValueAtTime(opts.freqTo, when + dur);
    filter.Q.value = opts.q ?? 0.8;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(opts.vol ?? 0.2, when);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + dur);
    src.connect(filter).connect(gain).connect(opts.bus ?? this.sfxBus);
    src.start(when, Math.random() * 0.5);
    src.stop(when + dur + 0.02);
  }

  /* ------------------------------ SFX ------------------------------ */

  play(name: Sfx): void {
    if (!this.ctx || this.ctx.state !== 'running' || !getSettings().sound) return;
    const now = this.ctx.currentTime;
    const gap = MIN_GAP[name];
    if (gap) {
      const last = this.lastPlayed.get(name) ?? -1;
      if (now - last < gap) return;
      this.lastPlayed.set(name, now);
    }
    switch (name) {
      case 'shoot':
        this.tone(980, 0.07, { type: 'square', vol: 0.035, slideTo: 420, filter: 3200 });
        break;
      case 'rail':
        this.tone(1900, 0.38, { type: 'sawtooth', vol: 0.16, slideTo: 60, filter: 3200 });
        this.burst(0.28, { vol: 0.22, freq: 5000, freqTo: 300 });
        this.tone(90, 0.3, { type: 'sine', vol: 0.2, slideTo: 40 });
        break;
      case 'scatter':
        this.burst(0.22, { vol: 0.26, freq: 3500, freqTo: 300 });
        this.tone(170, 0.2, { type: 'square', vol: 0.1, slideTo: 60, filter: 1400 });
        break;
      case 'missile':
        this.tone(240, 0.35, { type: 'sawtooth', vol: 0.09, slideTo: 720, filter: 1500 });
        this.burst(0.3, { vol: 0.1, type: 'bandpass', freq: 800, freqTo: 2500 });
        break;
      case 'arc':
        this.tone(2300, 0.14, { type: 'square', vol: 0.06, slideTo: 420, filter: 5000 });
        this.burst(0.12, { vol: 0.12, type: 'highpass', freq: 4000 });
        break;
      case 'enemyShot':
        this.tone(320, 0.16, { type: 'sawtooth', vol: 0.06, slideTo: 640, filter: 1800 });
        break;
      case 'hit':
        this.tone(340, 0.05, { type: 'triangle', vol: 0.07, slideTo: 160 });
        break;
      case 'explode':
        this.burst(0.28, { vol: 0.22, freq: 2400, freqTo: 200 });
        this.tone(140, 0.25, { type: 'sine', vol: 0.16, slideTo: 40 });
        break;
      case 'bigExplode':
        this.burst(1.1, { vol: 0.4, freq: 3000, freqTo: 80 });
        this.tone(90, 1.0, { type: 'sine', vol: 0.32, slideTo: 25 });
        this.tone(180, 0.6, { type: 'sawtooth', vol: 0.08, slideTo: 40, filter: 900 });
        break;
      case 'shard':
        this.tone(1320 + Math.random() * 200, 0.07, { type: 'sine', vol: 0.06, slideTo: 2100 });
        break;
      case 'power':
        [0, 4, 7, 12].forEach((n, i) => this.tone(midi(72 + n), 0.16, { type: 'square', vol: 0.06, when: now + i * 0.055, filter: 4000 }));
        break;
      case 'hurt':
        this.tone(220, 0.3, { type: 'sawtooth', vol: 0.16, slideTo: 70, filter: 1400 });
        this.burst(0.18, { vol: 0.16, freq: 1200, freqTo: 300 });
        break;
      case 'dash':
        this.burst(0.18, { vol: 0.14, type: 'bandpass', freq: 600, freqTo: 4000, q: 2 });
        this.tone(300, 0.15, { type: 'sine', vol: 0.08, slideTo: 900 });
        break;
      case 'nova':
        this.tone(1400, 0.7, { type: 'sine', vol: 0.22, slideTo: 60 });
        this.burst(0.9, { vol: 0.3, freq: 5000, freqTo: 120 });
        break;
      case 'wave':
        this.tone(midi(76), 0.18, { type: 'triangle', vol: 0.14 });
        this.tone(midi(83), 0.3, { type: 'triangle', vol: 0.14, when: now + 0.12 });
        this.tone(midi(88), 0.45, { type: 'triangle', vol: 0.12, when: now + 0.24 });
        break;
      case 'boss':
        for (let i = 0; i < 3; i++) this.tone(110, 0.32, { type: 'sawtooth', vol: 0.12, slideTo: 220, when: now + i * 0.38, filter: 1200 });
        break;
      case 'gameover':
        [67, 63, 60, 55].forEach((n, i) =>
          this.tone(midi(n), 0.42, { type: 'sawtooth', vol: 0.11, when: now + i * 0.22, filter: 1600 }),
        );
        break;
      case 'click':
        this.tone(1100, 0.05, { type: 'square', vol: 0.04, filter: 3000 });
        break;
      case 'countdown':
        this.tone(660, 0.14, { type: 'square', vol: 0.07, filter: 2400 });
        break;
      case 'go':
        this.tone(990, 0.35, { type: 'square', vol: 0.08, filter: 3000 });
        this.tone(1320, 0.35, { type: 'sine', vol: 0.06 });
        break;
    }
  }

  /* ----------------------------- Music ----------------------------- */

  setMusic(on: boolean): void {
    this.musicWanted = on;
    this.updateMusicState();
  }

  setIntensity(level: number): void {
    this.intensity = Math.max(0, Math.min(3, level));
  }

  private updateMusicState(): void {
    const shouldPlay = this.musicWanted && getSettings().music && !!this.ctx;
    if (shouldPlay && this.musicTimer === null) {
      this.nextNoteTime = this.ctx!.currentTime + 0.08;
      this.step = 0;
      this.musicTimer = window.setInterval(() => this.schedule(), 25);
    } else if (!shouldPlay && this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const sixteenth = 60 / BPM / 4;
    // Never try to catch up after the tab was in the background.
    if (this.nextNoteTime < ctx.currentTime - 0.2) this.nextNoteTime = ctx.currentTime + 0.05;
    while (this.nextNoteTime < ctx.currentTime + 0.12) {
      this.note(this.step, this.nextNoteTime, sixteenth);
      this.nextNoteTime += sixteenth;
      this.step = (this.step + 1) % 64;
    }
  }

  private note(step: number, t: number, len: number): void {
    const bus = this.musicBus;
    const bar = Math.floor(step / 16);
    const pos = step % 16;
    const chord = PROGRESSION[bar];
    const lvl = this.intensity;

    // Kick
    if (pos % 4 === 0) this.tone(150, 0.28, { type: 'sine', vol: 0.5, slideTo: 42, when: t, bus });
    // Snare / clap
    if (pos === 4 || pos === 12) this.burst(0.16, { vol: 0.14, type: 'bandpass', freq: 1800, when: t, bus, q: 0.7 });
    // Hats
    if (lvl >= 1 && pos % 2 === 1) this.burst(0.04, { vol: 0.05, type: 'highpass', freq: 7000, when: t, bus });
    if (lvl >= 3 && pos % 2 === 0) this.burst(0.03, { vol: 0.03, type: 'highpass', freq: 9000, when: t, bus });
    // Bass: driving eighths with octave bounce
    if (pos % 2 === 0) {
      const note = chord.root - 12 + (pos % 4 === 2 ? 12 : 0);
      this.tone(midi(note), len * 1.8, { type: 'sawtooth', vol: 0.16, when: t, bus, filter: 420 + lvl * 160 });
    }
    // Arpeggio
    const idx = ARP_PATTERN[pos];
    const tone = chord.tones[idx % 3] + (idx >= 3 ? 12 : 0);
    const arpVol = lvl >= 2 ? 0.05 : 0.032;
    this.tone(midi(chord.root + 24 + tone), len * 0.9, { type: 'square', vol: arpVol, when: t, bus, filter: 2200 + lvl * 500 });
    // Pad on the downbeat of each bar
    if (pos === 0) {
      chord.tones.forEach((n) => {
        this.tone(midi(chord.root + 12 + n), len * 15, { type: 'sawtooth', vol: 0.025, when: t, bus, attack: 0.25, filter: 1100 });
      });
    }
  }
}

export const audio = new AudioEngine();

if (typeof window !== 'undefined') {
  const unlock = () => audio.unlock();
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock);
  window.addEventListener('touchend', unlock, { passive: true });
}
