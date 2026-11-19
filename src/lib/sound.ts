/**
 * Optional UI sound. The typing sound is synthesised with the Web Audio API (no audio files),
 * starts muted until the player turns it on, and the choice is remembered on this device.
 */
import { create } from 'zustand';
import { track } from './analytics';

const KEY = 'cz.sound';
function read(): boolean {
  try {
    return localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
}

interface SoundState {
  enabled: boolean;
  toggle: () => void;
}
export const useSound = create<SoundState>((set, get) => ({
  enabled: read(),
  toggle: () => {
    const enabled = !get().enabled;
    try {
      localStorage.setItem(KEY, enabled ? 'on' : 'off');
    } catch {
      /* storage unavailable: the choice lasts for this visit */
    }
    track('sound_toggled', { enabled });
    set({ enabled });
    if (enabled) void ctx()?.resume();
  },
}));

let audio: AudioContext | null = null;
function ctx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  audio ??= new AC();
  return audio;
}

/** A short, quiet key click. Does nothing when sound is off or audio is unavailable. */
export function typeTick() {
  if (!useSound.getState().enabled) return;
  const ac = ctx();
  if (!ac || ac.state !== 'running') return;
  const t = ac.currentTime;
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = 'square';
  osc.frequency.setValueAtTime(1800 + Math.random() * 600, t);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(0.025, t + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
  osc.connect(gain).connect(ac.destination);
  osc.start(t);
  osc.stop(t + 0.035);
}
