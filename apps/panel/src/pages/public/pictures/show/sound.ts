// The sound of a draw: wind over the snow and a soft bell, made here with Web Audio. Off until someone
// switches it on; the browser remembers that.

import { useSyncExternalStore } from "react";
import type { Stars } from "./timeline";

const KEY = "miyoria.cards.sound";

function kept(): boolean {
  try {
    return window.localStorage.getItem(KEY) === "on";
  } catch {
    return false;
  }
}

let wanted: boolean | null = null;
let audio: { context: AudioContext; out: GainNode } | null = null;
let wind: { gain: GainNode; source: AudioBufferSourceNode } | null = null;
let windy = false;
const listeners = new Set<() => void>();

const isOn = () => {
  wanted ??= kept();
  return wanted;
};

function open() {
  if (!isOn() || typeof AudioContext === "undefined") return null;
  if (!audio) {
    const context = new AudioContext();
    const out = context.createGain();
    out.gain.value = 0.5;
    out.connect(context.destination);
    audio = { context, out };
  }
  // Suspended until a press; every way to the stage is one.
  if (audio.context.state === "suspended") void audio.context.resume().catch(() => undefined);
  return audio;
}

/** One bell: a few partials that die away, the higher ones first. */
function bell(pitch: number, loud: number, after = 0) {
  const a = open();
  if (!a) return;
  const { context, out } = a;
  const start = context.currentTime + 0.01 + after;
  for (const [times, share, seconds] of [
    [1, 1, 2.6],
    [2.01, 0.4, 1.6],
    [3.02, 0.16, 0.9],
    [4.7, 0.07, 0.5],
  ] as const) {
    const tone = context.createOscillator();
    const gain = context.createGain();
    tone.frequency.value = pitch * times;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(loud * share, start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    tone.connect(gain).connect(out);
    tone.start(start);
    tone.stop(start + seconds);
  }
}

/** Five notes that go together in any order. */
const NOTES = [523.25, 587.33, 698.46, 783.99, 1046.5];

function blow() {
  const a = windy ? open() : null;
  if (!a) {
    if (wind && audio) {
      const { gain, source } = wind;
      gain.gain.linearRampToValueAtTime(0, audio.context.currentTime + 0.8);
      source.stop(audio.context.currentTime + 0.9);
      wind = null;
    }
    return;
  }
  if (wind) return;
  const { context, out } = a;
  const buffer = context.createBuffer(1, context.sampleRate * 6, context.sampleRate);
  const data = buffer.getChannelData(0);
  let low = 0;
  for (let i = 0; i < data.length; i++) {
    low += 0.03 * (Math.random() * 2 - 1 - low);
    // Swells twice in its six seconds, and meets its own beginning.
    data[i] = low * (0.7 + 0.3 * Math.sin((i / data.length) * Math.PI * 4)) * Math.min(1, i / 9000, (data.length - i) / 9000);
  }
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  const soft = context.createBiquadFilter();
  soft.type = "bandpass";
  soft.frequency.value = 420;
  soft.Q.value = 0.6;
  const gain = context.createGain();
  gain.gain.setValueAtTime(0, context.currentTime);
  gain.gain.linearRampToValueAtTime(0.55, context.currentTime + 1.5);
  source.connect(soft).connect(gain).connect(out);
  source.start();
  wind = { gain, source };
}

export const sound = {
  on: isOn,
  set(on: boolean) {
    wanted = on;
    try {
      window.localStorage.setItem(KEY, on ? "on" : "off");
    } catch {
      // Not remembered, then.
    }
    blow();
    if (on) bell(NOTES[2] as number, 0.12);
    for (const tell of listeners) tell();
  },
  /** The stage is open: the wind blows. */
  stage(on: boolean) {
    windy = on;
    blow();
  },
  lands: () => bell(NOTES[0] as number, 0.2),
  turns() {
    bell(NOTES[2] as number, 0.16);
    bell(NOTES[4] as number, 0.14, 0.09);
  },
  /** The stars of a card as they land on it. */
  stars(n: Stars) {
    for (let i = 0; i < n; i++) bell(NOTES[i] as number, 0.09, 0.2 + i * 0.17);
  },
};

const subscribe = (tell: () => void) => {
  listeners.add(tell);
  return () => {
    listeners.delete(tell);
  };
};
export const useSound = (): boolean => useSyncExternalStore(subscribe, isOn);
