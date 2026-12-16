/**
 * Central audio manager: background ambience and sound effects for the whole app.
 *
 * - Everything is synthesised with the Web Audio API (original sounds, no audio files to license or download).
 * - Defaults for new players: sound on, music on, effects on. Preferences are saved on this device (cz.audio).
 * - Browsers block audio until the player interacts with the page, so the AudioContext is created or resumed
 *   only on the first pointer or key press. If the browser still refuses, the app carries on silently and tries
 *   again on the next interaction only (never in a loop).
 * - Screens choose a scene (lobby, game, results). Changing scene crossfades; staying in the same scene never
 *   restarts the music.
 * Components call sfx('select') etc. and setScene(); nothing else creates audio.
 */
import { create } from 'zustand';
import { track } from './analytics';

export type Scene = 'none' | 'lobby' | 'game' | 'results';
export type Sfx =
  | 'select'
  | 'deselect'
  | 'reveal'
  | 'type'
  | 'submit'
  | 'correct'
  | 'incorrect'
  | 'modalOpen'
  | 'modalClose'
  | 'win'
  | 'lose'
  | 'start'
  | 'click'
  | 'badgeCommon'
  | 'badgeRare'
  | 'badgeEpic'
  | 'badgeLegendary';

interface Prefs {
  /** Global mute: silences music and effects immediately. */
  muted: boolean;
  music: boolean;
  effects: boolean;
  musicVolume: number;
  effectsVolume: number;
  /** Achievement unlock sounds, switchable on their own (still silenced by the global mute and the effects switch). */
  achievementSounds: boolean;
}
const KEY = 'cz.audio';
const DEFAULTS: Prefs = { muted: false, music: true, effects: true, musicVolume: 0.6, effectsVolume: 0.8, achievementSounds: true };

function readPrefs(): Prefs {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const p = JSON.parse(raw) as Partial<Prefs>;
      return {
        muted: !!p.muted,
        music: p.music !== false,
        effects: p.effects !== false,
        musicVolume: clamp01(p.musicVolume ?? DEFAULTS.musicVolume),
        effectsVolume: clamp01(p.effectsVolume ?? DEFAULTS.effectsVolume),
        achievementSounds: p.achievementSounds !== false,
      };
    }
    // Earlier versions stored only an on/off sound switch. Respect an explicit "off".
    if (localStorage.getItem('cz.sound') === 'off') return { ...DEFAULTS, muted: true };
  } catch {
    /* storage unavailable: defaults */
  }
  return { ...DEFAULTS };
}
function clamp01(n: number) {
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.5;
}

export type AudioStatus = 'idle' | 'running' | 'blocked' | 'unsupported';

interface AudioState extends Prefs {
  status: AudioStatus;
  scene: Scene;
  set: (patch: Partial<Prefs>) => void;
  toggleMute: () => void;
}

export const useAudio = create<AudioState>((set, get) => ({
  ...readPrefs(),
  status: 'idle',
  scene: 'none',
  set: (patch) => {
    const next = { ...pick(get()), ...patch };
    try {
      localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      /* the choice lasts for this visit */
    }
    track('audio_changed', { muted: next.muted, music: next.music, effects: next.effects });
    set(patch);
    engine.applyPrefs();
  },
  toggleMute: () => {
    const muted = !get().muted;
    get().set({ muted });
    // Unmuting is itself a user gesture: start audio right away.
    if (!muted) engine.unlock();
  },
}));

/**
 * Muted by the host (CrazyGames' muteAudio setting, see lib/portal.ts). It wins over the player's own
 * sound settings: the in-game toggle can't turn sound back on while the host has it off.
 */
let hostMuted = false;
const isMuted = (s: Prefs) => s.muted || hostMuted;
export function setHostMuted(on: boolean) {
  if (hostMuted === on) return;
  hostMuted = on;
  engine.applyPrefs();
}

function pick(s: Prefs): Prefs {
  return { muted: s.muted, music: s.music, effects: s.effects, musicVolume: s.musicVolume, effectsVolume: s.effectsVolume, achievementSounds: s.achievementSounds };
}

// ------------------------------------------------------------------ music theory helpers
const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
interface SceneDef {
  /** Chord tones (MIDI) per bar. */
  chords: number[][];
  barSeconds: number;
  /** Notes for the sparse melody / arpeggio. */
  scale: number[];
  /** Arpeggio steps per bar (0 = sparse random bells only). */
  arp: number;
  bass: boolean;
  padCutoff: number;
  level: number;
}
const SCENES: Record<Exclude<Scene, 'none'>, SceneDef> = {
  // Calm and open: D major colours, slow bells.
  lobby: {
    chords: [
      [50, 57, 62, 66, 69],
      [47, 54, 59, 62, 66],
      [43, 50, 55, 59, 66],
      [45, 52, 57, 61, 64],
    ],
    barSeconds: 8,
    scale: [74, 76, 78, 81, 83, 86],
    arp: 0,
    bass: false,
    padCutoff: 1400,
    level: 0.9,
  },
  // A little richer for concentration: E minor colours, soft bass and a gentle arpeggio.
  game: {
    chords: [
      [52, 59, 62, 66, 67],
      [48, 55, 59, 64, 67],
      [43, 50, 55, 59, 62],
      [50, 57, 62, 66, 69],
    ],
    barSeconds: 6.4,
    scale: [64, 66, 67, 71, 74, 76],
    arp: 8,
    bass: true,
    padCutoff: 1100,
    level: 0.75,
  },
  // Bright and resolved for the score screen.
  results: {
    chords: [
      [48, 55, 60, 64, 67],
      [45, 52, 57, 60, 64],
      [41, 48, 53, 57, 64],
      [43, 50, 55, 59, 62],
    ],
    barSeconds: 7,
    scale: [72, 74, 76, 79, 81, 84],
    arp: 0,
    bass: false,
    padCutoff: 1700,
    level: 0.85,
  },
};

// ------------------------------------------------------------------ engine
class AudioEngine {
  ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  private sceneGain: GainNode | null = null;
  private current: Scene = 'none';
  private bar = 0;
  private nextBarAt = 0;
  private timer: number | null = null;
  private lastSfx = new Map<Sfx, number>();
  private voices = 0;
  lastPlayed: Sfx | null = null;
  /** When any effect last played (performance.now ms), so the generic button click can stay out of the way. */
  lastAnyAt = 0;

  supported() {
    return typeof window !== 'undefined' && !!(window.AudioContext ?? (window as unknown as { webkitAudioContext?: unknown }).webkitAudioContext);
  }

  /** Create or resume the context. Only ever called from a user gesture. */
  unlock() {
    if (!this.supported()) {
      useAudio.setState({ status: 'unsupported' });
      return;
    }
    try {
      if (!this.ctx) this.build();
      const ctx = this.ctx!;
      // iOS Safari only unlocks output when a sound starts inside the gesture itself: play one silent sample.
      this.primeOutput();
      if (ctx.state === 'running') {
        useAudio.setState({ status: 'running' });
        this.applyPrefs();
        return;
      }
      ctx
        .resume()
        .then(() => {
          useAudio.setState({ status: ctx.state === 'running' ? 'running' : 'blocked' });
          this.applyPrefs();
        })
        .catch(() => useAudio.setState({ status: 'blocked' }));
    } catch {
      useAudio.setState({ status: 'blocked' });
    }
  }

  private primed = false;
  private primeOutput() {
    const ctx = this.ctx;
    if (!ctx || this.primed) return;
    try {
      const src = ctx.createBufferSource();
      src.buffer = ctx.createBuffer(1, 1, ctx.sampleRate);
      src.connect(ctx.destination);
      src.start(0);
      this.primed = true;
    } catch {
      /* retried on the next gesture */
    }
  }

  /** Called when the tab becomes visible again: browsers (iOS especially) may have suspended the context. */
  wake() {
    const ctx = this.ctx;
    if (ctx && ctx.state !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => undefined);
    this.applyPrefs();
  }

  /** True while the audio context exists and is actually producing sound. */
  running() {
    return this.ctx?.state === 'running';
  }

  private build() {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AC({ latencyHint: 'interactive' });
    this.ctx = ctx;
    // Keep the status honest: the browser can suspend or interrupt the context at any time
    // (phone calls, backgrounding, autoplay policy). When it stops, the next gesture resumes it.
    ctx.onstatechange = () => {
      useAudio.setState({ status: ctx.state === 'running' ? 'running' : 'blocked' });
      this.applyPrefs();
    };
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.ratio.value = 3;
    this.master.connect(comp).connect(ctx.destination);
    this.musicBus = ctx.createGain();
    this.sfxBus = ctx.createGain();
    this.reverb = ctx.createConvolver();
    this.reverb.buffer = impulse(ctx, 3.2, 2.6);
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    this.musicBus.connect(this.master);
    this.musicBus.connect(this.reverb);
    this.reverb.connect(wet).connect(this.master);
    this.sfxBus.connect(this.master);
  }

  /** Apply the saved preferences to the running graph (mute is immediate). */
  applyPrefs() {
    const s = useAudio.getState();
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.musicBus || !this.sfxBus) return;
    const now = ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setTargetAtTime(isMuted(s) ? 0 : 1, now, isMuted(s) ? 0.01 : 0.15);
    this.musicBus.gain.setTargetAtTime(s.music ? 0.22 * s.musicVolume : 0, now, 0.2);
    this.sfxBus.gain.setTargetAtTime(s.effects ? 0.5 * s.effectsVolume : 0, now, 0.02);
    const wantMusic = !isMuted(s) && s.music && this.current !== 'none' && ctx.state === 'running' && document.visibilityState !== 'hidden';
    if (wantMusic) this.startMusic();
    else this.stopMusic(isMuted(s) ? 0.05 : 1.2);
  }

  setScene(scene: Scene) {
    if (scene === this.current) return; // same screen family: keep the music going
    this.current = scene;
    useAudio.setState({ scene });
    if (!this.ctx) return;
    // Crossfade: fade the old scene out, start the new one fresh on the next bar.
    this.stopMusic(1.6);
    this.applyPrefs();
  }

  private startMusic() {
    const ctx = this.ctx!;
    if (this.timer !== null || this.current === 'none') return;
    this.sceneGain = ctx.createGain();
    this.sceneGain.gain.setValueAtTime(0.0001, ctx.currentTime);
    this.sceneGain.gain.exponentialRampToValueAtTime(SCENES[this.current as Exclude<Scene, 'none'>].level, ctx.currentTime + 2.5);
    this.sceneGain.connect(this.musicBus!);
    this.bar = 0;
    this.nextBarAt = ctx.currentTime + 0.1;
    const tick = () => {
      if (!this.ctx || !this.sceneGain) return;
      // Schedule a little ahead so timers never cause gaps.
      while (this.nextBarAt < this.ctx.currentTime + 1.5) {
        this.scheduleBar(this.nextBarAt);
        this.nextBarAt += SCENES[this.current as Exclude<Scene, 'none'>]?.barSeconds ?? 8;
        this.bar++;
      }
    };
    tick();
    this.timer = window.setInterval(tick, 400);
  }

  private stopMusic(fade: number) {
    if (this.timer !== null) window.clearInterval(this.timer);
    this.timer = null;
    const g = this.sceneGain;
    this.sceneGain = null;
    if (g && this.ctx) {
      const now = this.ctx.currentTime;
      g.gain.cancelScheduledValues(now);
      g.gain.setValueAtTime(Math.max(0.0001, g.gain.value), now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + Math.max(0.03, fade));
      window.setTimeout(() => g.disconnect(), (fade + 0.2) * 1000);
    }
  }

  private scheduleBar(t: number) {
    const def = SCENES[this.current as Exclude<Scene, 'none'>];
    if (!def || !this.ctx || !this.sceneGain) return;
    const ctx = this.ctx;
    const out = this.sceneGain;
    const chord = def.chords[this.bar % def.chords.length];
    const len = def.barSeconds;
    // Pad: two detuned voices per chord tone through a soft low-pass filter.
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(def.padCutoff * 0.7, t);
    filter.frequency.linearRampToValueAtTime(def.padCutoff, t + len * 0.5);
    filter.frequency.linearRampToValueAtTime(def.padCutoff * 0.7, t + len);
    filter.connect(out);
    for (const n of chord.slice(1)) {
      for (const [type, detune, vol] of [
        ['sine', -6, 0.05],
        ['triangle', 7, 0.025],
      ] as const) {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.value = midi(n);
        o.detune.value = detune;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(vol, t + len * 0.35);
        g.gain.setValueAtTime(vol, t + len * 0.75);
        g.gain.exponentialRampToValueAtTime(0.0001, t + len + 1.2);
        o.connect(g).connect(filter);
        o.start(t);
        o.stop(t + len + 1.3);
      }
    }
    if (def.bass) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = midi(chord[0] - 12);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.09, t + 0.4);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + len + 0.1);
    }
    if (def.arp > 0) {
      const step = len / def.arp;
      const tones = chord.slice(1).map((n) => n + 12);
      for (let i = 0; i < def.arp; i++) this.pluck(tones[(i * 2 + this.bar) % tones.length], t + i * step, 0.018, out);
    } else {
      // Sparse bells at random moments in the bar.
      const count = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < count; i++) this.pluck(def.scale[Math.floor(Math.random() * def.scale.length)], t + Math.random() * len, 0.028, out);
    }
  }

  private pluck(n: number, t: number, vol: number, out: AudioNode) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = midi(n);
    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.value = midi(n) * 2.01;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 2.2);
    const g2 = ctx.createGain();
    g2.gain.value = 0.25;
    o.connect(g);
    o2.connect(g2).connect(g);
    g.connect(out);
    o.start(t);
    o2.start(t);
    o.stop(t + 2.3);
    o2.stop(t + 2.3);
  }

  // ------------------------------------------------------------------ effects
  play(name: Sfx) {
    const s = useAudio.getState();
    if (isMuted(s) || !s.effects) return;
    if (name.startsWith('badge') && !s.achievementSounds) return;
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running' || !this.sfxBus) return;
    const nowMs = performance.now();
    // Avoid machine-gun repeats and pile-ups of overlapping effects.
    const min = name === 'type' ? 35 : 70;
    if (nowMs - (this.lastSfx.get(name) ?? 0) < min) return;
    if (this.voices > 6 && name !== 'win' && name !== 'lose' && !name.startsWith('badge')) return;
    this.lastSfx.set(name, nowMs);
    this.lastPlayed = name;
    this.lastAnyAt = nowMs;
    const t = ctx.currentTime + 0.005;
    const bus = this.sfxBus;
    const tone = (freq: number, at: number, dur: number, vol: number, type: OscillatorType = 'sine', slideTo?: number) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(freq, at);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, at + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(vol, at + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      o.connect(g).connect(bus);
      o.start(at);
      o.stop(at + dur + 0.02);
      this.voices++;
      o.onended = () => (this.voices = Math.max(0, this.voices - 1));
    };
    const noise = (at: number, dur: number, vol: number, from: number, to: number) => {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(ctx);
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.Q.value = 1.2;
      f.frequency.setValueAtTime(from, at);
      f.frequency.exponentialRampToValueAtTime(to, at + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(vol, at + dur * 0.3);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      src.connect(f).connect(g).connect(bus);
      src.start(at);
      src.stop(at + dur + 0.02);
    };
    switch (name) {
      case 'select':
        tone(midi(79), t, 0.09, 0.22, 'triangle', midi(84));
        break;
      case 'deselect':
        tone(midi(84), t, 0.09, 0.16, 'triangle', midi(77));
        break;
      // Button presses: a short, soft whoosh (Ahmad 2026-12-16: no tick).
      case 'click':
        noise(t, 0.14, 0.06, 700, 2200);
        break;
      case 'type':
        tone(1800 + Math.random() * 500, t, 0.025, 0.03, 'square');
        break;
      case 'reveal':
        tone(midi(76), t, 0.5, 0.12);
        tone(midi(83), t + 0.07, 0.6, 0.09);
        break;
      case 'submit':
        tone(midi(55), t, 0.16, 0.3, 'sine', midi(48));
        noise(t, 0.12, 0.12, 2400, 600);
        break;
      case 'correct':
        tone(midi(72), t, 0.18, 0.2, 'triangle');
        tone(midi(79), t + 0.1, 0.32, 0.2, 'triangle');
        break;
      case 'incorrect':
        tone(midi(60), t, 0.22, 0.16, 'triangle', midi(57));
        tone(midi(56), t + 0.12, 0.3, 0.12, 'triangle', midi(53));
        break;
      case 'modalOpen':
        noise(t, 0.22, 0.09, 500, 2600);
        break;
      case 'modalClose':
        noise(t, 0.2, 0.07, 2400, 450);
        break;
      case 'start':
        tone(midi(67), t, 0.14, 0.14, 'triangle');
        tone(midi(74), t + 0.09, 0.14, 0.14, 'triangle');
        tone(midi(79), t + 0.18, 0.3, 0.16, 'triangle');
        break;
      case 'win':
        [72, 76, 79, 84, 88].forEach((n, i) => tone(midi(n), t + i * 0.11, 0.5, 0.2, 'triangle'));
        [84, 88, 91].forEach((n) => tone(midi(n), t + 0.62, 1.4, 0.12));
        noise(t + 0.6, 0.6, 0.05, 6000, 9000);
        break;
      // Achievement unlocks: a brighter, longer fanfare for rarer badges.
      case 'badgeCommon':
        [76, 83].forEach((n, i) => tone(midi(n), t + i * 0.09, 0.45, 0.16, 'triangle'));
        break;
      case 'badgeRare':
        [74, 79, 86].forEach((n, i) => tone(midi(n), t + i * 0.09, 0.55, 0.18, 'triangle'));
        noise(t + 0.2, 0.4, 0.04, 5000, 9000);
        break;
      case 'badgeEpic':
        [72, 76, 79, 84].forEach((n, i) => tone(midi(n), t + i * 0.08, 0.6, 0.19, 'triangle'));
        [84, 91].forEach((n) => tone(midi(n), t + 0.36, 1.2, 0.1));
        noise(t + 0.32, 0.7, 0.05, 6000, 10000);
        break;
      case 'badgeLegendary':
        tone(midi(48), t, 1.4, 0.16);
        [72, 76, 79, 84, 88, 91].forEach((n, i) => tone(midi(n), t + i * 0.08, 0.7, 0.2, 'triangle'));
        [84, 88, 91, 96].forEach((n) => tone(midi(n), t + 0.5, 1.8, 0.1));
        noise(t + 0.45, 1, 0.06, 5000, 11000);
        break;
      case 'lose':
        [67, 63, 60].forEach((n, i) => tone(midi(n), t + i * 0.22, 0.6, 0.16, 'triangle'));
        tone(midi(48), t + 0.66, 1.2, 0.14);
        break;
    }
  }
}

let noiseBuf: AudioBuffer | null = null;
function noiseBuffer(ctx: AudioContext) {
  if (noiseBuf) return noiseBuf;
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return noiseBuf;
}
function impulse(ctx: AudioContext, seconds: number, decay: number) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

const engine = new AudioEngine();

/** Play a sound effect (does nothing when muted, effects are off or audio is not yet allowed). */
export function sfx(name: Sfx) {
  engine.play(name);
}

/** Choose the background ambience for the current screen. */
export function setScene(scene: Scene) {
  engine.setScene(scene);
}

let installed = false;
/**
 * Installs the one-time listeners: unlock on the first interaction (and again later only if the
 * browser blocked it), pause music while the tab is hidden. Called once from main.tsx.
 */
export function installAudio() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const onGesture = () => {
    if (useAudio.getState().status === 'unsupported' || engine.running()) return;
    engine.unlock();
  };
  // Browsers only allow audio to start from certain events. A touch's pointerdown is not one of them on
  // mobile Chrome, so listen for the end of a tap and clicks as well; whichever is allowed starts the music.
  for (const ev of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const) {
    window.addEventListener(ev, onGesture, { capture: true, passive: true });
  }
  // A soft whoosh for every button, link and tab across the app (the 'click' sound existed but nothing
  // played it). It waits a tick and stays silent when the action already played its own sound
  // (submit, start, select, dialog open...), so effects never double up. Opt out with data-sfx="off".
  document.addEventListener('click', (e) => {
    const el = (e.target as Element | null)?.closest?.('button, a[href], [role="button"], [role="tab"], [role="radio"], [role="menuitem"], [role="option"], summary, label');
    if (!el || el.closest('[data-sfx="off"]') || (el as HTMLButtonElement).disabled) return;
    const at = performance.now();
    window.setTimeout(() => {
      if (engine.lastAnyAt >= at - 5) return;
      engine.play('click');
    }, 0);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') engine.wake();
    else engine.applyPrefs();
  });
  if (import.meta.env.VITE_E2E_HOOKS === '1') {
    (window as unknown as { __czAudio?: unknown }).__czAudio = {
      state: () => {
        const s = useAudio.getState();
        return { status: s.status, scene: s.scene, muted: s.muted, music: s.music, effects: s.effects, ctx: engine.ctx?.state ?? null, lastSfx: engine.lastPlayed };
      },
    };
  }
}
