/* ============================================================================
 * audio.js — shared Web Audio manager
 * ----------------------------------------------------------------------------
 * One AudioContext for the whole app. Everything is synthesized — there are
 * no audio files anywhere in the repo.
 *
 * Graph:
 *   [music bus] ─┐
 *   [sfx bus]   ─┼─► master gain ─► low-pass filter ─► compressor ─► out
 *   [ui bus]    ─┘
 *
 * - The context is created lazily on the FIRST user gesture (browsers block
 *   audio before interaction). Anything requested earlier (e.g. the library
 *   ambient loop) is remembered and started as soon as audio unlocks.
 * - `duck(true)` sweeps the low-pass filter down + drops the master level —
 *   the classic "muffled while paused" effect. Games call it from pause().
 * - Games synthesize their own sounds through `audio.ctx` and route them
 *   into `audio.buses.music` / `audio.buses.sfx` so global mute and pause
 *   ducking always apply.
 * ========================================================================== */

import { settings } from './storage.js';
import { clamp } from './util.js';

class AudioManager {
  constructor() {
    this.ctx = null;
    this.buses = { music: null, sfx: null, ui: null };
    this.master = null;
    this.lowpass = null;
    this._muted = false;
    this._ducked = false;
    this._ambient = null; // running ambient node bundle
    this._ambientWanted = false;
    this._noiseBuffer = null;
    this._unlockHandler = null;
  }

  /* ---------------------------------------------------------------------- */
  /* lifecycle                                                              */
  /* ---------------------------------------------------------------------- */

  /** Call once at boot. Registers the gesture-unlock listeners. */
  init() {
    this._muted = !!settings.get('muted');

    // Any first gesture unlocks audio. {capture:true} so we run even if a
    // child handler stops propagation.
    this._unlockHandler = () => this._unlock();
    window.addEventListener('pointerdown', this._unlockHandler, { capture: true });
    window.addEventListener('keydown', this._unlockHandler, { capture: true });

    // Save battery / stop the ambient pad when the tab is hidden.
    document.addEventListener('visibilitychange', () => {
      if (!this.ctx) return;
      if (document.hidden) this.ctx.suspend();
      else this.ctx.resume();
    });
  }

  _unlock() {
    window.removeEventListener('pointerdown', this._unlockHandler, { capture: true });
    window.removeEventListener('keydown', this._unlockHandler, { capture: true });
    this.ensure();
    if (this._ambientWanted && !this._ambient) this.startAmbient();
  }

  /**
   * Create (or resume) the AudioContext and graph. Returns the context, or
   * null if audio hasn't been unlocked by a user gesture yet.
   */
  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return this.ctx;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;

    try {
      this.ctx = new AC();
    } catch {
      return null;
    }

    const ctx = this.ctx;

    this.master = ctx.createGain();
    this.master.gain.value = this._muted ? 0 : 1;

    this.lowpass = ctx.createBiquadFilter();
    this.lowpass.type = 'lowpass';
    this.lowpass.frequency.value = 18000;
    this.lowpass.Q.value = 0.4;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 24;
    comp.ratio.value = 6;
    comp.attack.value = 0.004;
    comp.release.value = 0.18;

    this.master.connect(this.lowpass);
    this.lowpass.connect(comp);
    comp.connect(ctx.destination);

    for (const name of ['music', 'sfx', 'ui']) {
      const bus = ctx.createGain();
      bus.gain.value = name === 'music' ? 0.8 : 1;
      bus.connect(this.master);
      this.buses[name] = bus;
    }
    return ctx;
  }

  /* ---------------------------------------------------------------------- */
  /* global state                                                           */
  /* ---------------------------------------------------------------------- */

  get muted() {
    return this._muted;
  }

  setMuted(muted) {
    this._muted = !!muted;
    settings.set('muted', this._muted);
    if (this.ctx && this.master) {
      const t = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(this._muted ? 0 : this._ducked ? 0.55 : 1, t, 0.05);
    }
  }

  toggleMuted() {
    this.setMuted(!this._muted);
    return this._muted;
  }

  /** Muffle everything (paused game). `duck(false)` restores. */
  duck(on) {
    this._ducked = !!on;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.lowpass.frequency.cancelScheduledValues(t);
    this.lowpass.frequency.setTargetAtTime(on ? 620 : 18000, t, 0.12);
    if (!this._muted) {
      this.master.gain.cancelScheduledValues(t);
      this.master.gain.setTargetAtTime(on ? 0.55 : 1, t, 0.12);
    }
  }

  /* ---------------------------------------------------------------------- */
  /* synthesis helpers                                                      */
  /* ---------------------------------------------------------------------- */

  /** 1s cached white-noise buffer for percussive/impact sounds. */
  noiseBuffer() {
    const ctx = this.ensure();
    if (!ctx) return null;
    if (!this._noiseBuffer) {
      const len = ctx.sampleRate;
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      this._noiseBuffer = buf;
    }
    return this._noiseBuffer;
  }

  /**
   * General-purpose one-shot synth voice.
   * spec: { type, freq, freqEnd, dur, vol, attack, noise, filterFreq, bus, delay }
   */
  sfx(spec = {}) {
    const ctx = this.ensure();
    if (!ctx || this._muted) return;

    const {
      type = 'sine',
      freq = 440,
      freqEnd = null,
      dur = 0.15,
      vol = 0.5,
      attack = 0.004,
      noise = false,
      filterFreq = null,
      bus = 'sfx',
      delay = 0,
    } = spec;

    const t0 = ctx.currentTime + delay;
    const out = this.buses[bus] || this.buses.sfx;

    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.linearRampToValueAtTime(clamp(vol, 0, 1), t0 + attack);
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);

    let src;
    if (noise) {
      src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer();
      src.loop = true;
    } else {
      src = ctx.createOscillator();
      src.type = type;
      src.frequency.setValueAtTime(freq, t0);
      if (freqEnd != null) {
        src.frequency.exponentialRampToValueAtTime(Math.max(1, freqEnd), t0 + dur);
      }
    }

    if (filterFreq != null) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = filterFreq;
      src.connect(filter);
      filter.connect(env);
    } else {
      src.connect(env);
    }

    env.connect(out);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
    src.onended = () => {
      src.disconnect();
      env.disconnect();
    };
  }

  /* -- canned UI sounds --------------------------------------------------- */

  click() {
    this.sfx({ type: 'triangle', freq: 660, freqEnd: 990, dur: 0.07, vol: 0.25, bus: 'ui' });
  }

  back() {
    this.sfx({ type: 'triangle', freq: 520, freqEnd: 330, dur: 0.09, vol: 0.22, bus: 'ui' });
  }

  confirm() {
    this.sfx({ type: 'sine', freq: 523, freqEnd: 784, dur: 0.16, vol: 0.3, bus: 'ui' });
    this.sfx({ type: 'sine', freq: 784, freqEnd: 1046, dur: 0.2, vol: 0.2, bus: 'ui', delay: 0.07 });
  }

  toast() {
    this.sfx({ type: 'sine', freq: 880, freqEnd: 1320, dur: 0.22, vol: 0.18, bus: 'ui' });
  }

  /* ---------------------------------------------------------------------- */
  /* library ambient pad                                                    */
  /* ---------------------------------------------------------------------- */

  /**
   * A slow, dark synth pad for the library screen: two detuned saws through
   * a filter swept by an LFO, plus band-passed noise "air". Safe to call
   * before audio unlocks — it will start on the first gesture.
   */
  startAmbient() {
    this._ambientWanted = true;
    const ctx = this.ensure();
    if (!ctx || this._ambient) return;

    const out = ctx.createGain();
    out.gain.value = 0.0001;
    out.connect(this.buses.music);
    out.gain.setTargetAtTime(0.05, ctx.currentTime, 2.5); // slow fade-in

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 320;
    filter.Q.value = 1.1;
    filter.connect(out);

    const oscA = ctx.createOscillator();
    oscA.type = 'sawtooth';
    oscA.frequency.value = 55; // A1
    const oscB = ctx.createOscillator();
    oscB.type = 'sawtooth';
    oscB.frequency.value = 55 * Math.pow(2, 7 / 12); // +7 semitones
    oscB.detune.value = 8;

    const oscGain = ctx.createGain();
    oscGain.gain.value = 0.5;
    oscA.connect(oscGain);
    oscB.connect(oscGain);
    oscGain.connect(filter);

    // LFO breathing the filter open and closed (~45 s cycle)
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.022;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 180;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);

    // airy noise layer
    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer();
    noise.loop = true;
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.value = 900;
    noiseFilter.Q.value = 0.6;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.06;
    noise.connect(noiseFilter);
    noiseFilter.connect(noiseGain);
    noiseGain.connect(out);

    [oscA, oscB, lfo, noise].forEach((n) => n.start());
    this._ambient = { nodes: [oscA, oscB, lfo, noise], out };
  }

  stopAmbient() {
    this._ambientWanted = false;
    if (!this._ambient || !this.ctx) {
      this._ambient = null;
      return;
    }
    const { nodes, out } = this._ambient;
    this._ambient = null;
    const t = this.ctx.currentTime;
    out.gain.cancelScheduledValues(t);
    out.gain.setTargetAtTime(0.0001, t, 0.4);
    setTimeout(() => {
      nodes.forEach((n) => {
        try {
          n.stop();
          n.disconnect();
        } catch {
          /* already stopped */
        }
      });
      out.disconnect();
    }, 2000);
  }
}

/** App-wide singleton. */
export const audio = new AudioManager();
