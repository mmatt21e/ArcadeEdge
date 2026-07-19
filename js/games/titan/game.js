/* ============================================================================
 * Turbo Titan Arena — game.js (module entry)
 * ----------------------------------------------------------------------------
 * The orchestrator. Implements the Arcade Edge game interface:
 *   default export: createGame(ctx) → { init, pause, resume, destroy }
 *
 * Owns: the run state machine (garage → playing → paused → game over), the
 * frame loop with slow-mo timescale, truck physics (drive / drift / boost /
 * air tricks / slam), collisions & ram resolution, the trick + combo scoring
 * engine with HUD callouts, rounds & the MegaTitan showcase, the garage
 * (trucks, upgrades, leaderboard, daily challenge, Championship mode),
 * synthesized game audio (engine, crowd, music, impacts), persistence, and
 * complete teardown.
 * ========================================================================== */

/* global THREE */

import {
  ACHIEVEMENTS, ARENA, BOSS, CALLOUTS, COMBO, PROPS, RIVAL, SCORE,
  TRUCK, TRUCKS, UPGRADES, arenaForRound, dailyModFor, difficultyFor, makeRound,
  rivalBoard, truckStats,
} from './data.js';
import { World } from './world.js';
import {
  createAssets, createBossState, createRivalState, updateBoss, updateRival,
} from './entities.js';

/* ---- tiny local helpers (kept here to avoid cross-imports) ---------------- */

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const fmt = (n) => Math.floor(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
const TAU = Math.PI * 2;

const wrapAngle = (a) => {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
};

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ==========================================================================
 * Module CSS — injected with the game, removed on destroy. All classes are
 * `tt-` prefixed so nothing collides with the shell (or with astro).
 * ======================================================================== */

const GAME_CSS = `
.tt-hud{position:absolute;inset:0;z-index:20;pointer-events:none;font-weight:300;
  color:#f2f5fb;text-shadow:0 1px 8px rgba(0,0,0,.65)}
.tt-vignette{position:absolute;inset:0;background:radial-gradient(ellipse at 50% 48%,
  transparent 54%,rgba(4,4,12,.45) 100%)}
.tt-hit{position:absolute;inset:0;background:radial-gradient(ellipse at 50% 50%,
  transparent 42%,rgba(255,60,40,.38) 100%);opacity:0;transition:opacity .12s ease}
.tt-flash{position:absolute;inset:0;background:#fff3d8;opacity:0;transition:opacity .09s ease}
.tt-topleft{position:absolute;top:calc(12px + env(safe-area-inset-top,0px));
  left:calc(16px + env(safe-area-inset-left,0px))}
.tt-score{font-size:28px;font-weight:400;letter-spacing:.06em}
.tt-multrow{display:flex;align-items:center;gap:8px;margin-top:2px}
.tt-mult{font-size:15px;font-weight:600;letter-spacing:.12em;color:#ffce54;transition:transform .12s}
.tt-mult.hot{color:#ff8a3d}
.tt-combobar{width:78px;height:4px;border-radius:3px;background:rgba(255,255,255,.14);overflow:hidden}
.tt-combobar i{display:block;height:100%;width:100%;background:linear-gradient(90deg,#ffce54,#ff8a3d)}
.tt-scrap{font-size:11px;letter-spacing:.14em;color:#ffce54;margin-top:6px}
.tt-star{font-size:10px;letter-spacing:.22em;color:#ffe9a0;margin-top:4px;display:none}
.tt-topcenter{position:absolute;top:calc(12px + env(safe-area-inset-top,0px));left:50%;
  transform:translateX(-50%);text-align:center}
.tt-round{font-size:12px;letter-spacing:.3em;color:#9aa3b8}
.tt-modeline{font-size:9.5px;letter-spacing:.3em;color:#ffb86b;margin-top:3px}
.tt-quota{font-size:11px;letter-spacing:.2em;color:#e8edf6;margin-top:4px}
.tt-bossbar{width:min(430px,58vw);height:6px;margin:8px auto 0;border:1px solid rgba(255,92,61,.45);
  border-radius:4px;overflow:hidden;display:none}
.tt-bossbar i{display:block;height:100%;background:linear-gradient(90deg,#ff5c3d,#ffce54);
  width:100%;transition:width .18s ease}
.tt-bossname{font-size:9.5px;letter-spacing:.34em;color:#ff8a6b;margin-top:6px;display:none}
.tt-bottomleft{position:absolute;bottom:calc(16px + env(safe-area-inset-bottom,0px));
  left:calc(16px + env(safe-area-inset-left,0px))}
.tt-hplabel{font-size:8.5px;letter-spacing:.28em;color:#8b94a8;margin-bottom:4px}
.tt-hpbar{width:150px;height:9px;border-radius:4px;background:rgba(255,255,255,.1);
  overflow:hidden;box-shadow:inset 0 0 0 1px rgba(140,180,230,.22)}
.tt-hpbar i{display:block;height:100%;width:100%;border-radius:4px;
  background:linear-gradient(90deg,#63ff8a,#c8ff63);transition:width .15s ease}
.tt-hpbar.low i{background:linear-gradient(90deg,#ff5c3d,#ff8a3d)}
.tt-bottomright{position:absolute;bottom:calc(120px + env(safe-area-inset-bottom,0px));
  right:calc(18px + env(safe-area-inset-right,0px));text-align:right}
@media (pointer:fine){.tt-bottomright{bottom:calc(16px + env(safe-area-inset-bottom,0px))}}
.tt-boostlabel{font-size:8.5px;letter-spacing:.28em;color:#8b94a8;margin-bottom:4px}
.tt-boostbar{width:130px;height:9px;border-radius:4px;background:rgba(255,255,255,.1);
  overflow:hidden;box-shadow:inset 0 0 0 1px rgba(99,200,255,.25)}
.tt-boostbar i{display:block;height:100%;width:100%;border-radius:4px;
  background:linear-gradient(90deg,#63c8ff,#63e6ff)}
.tt-callouts{position:absolute;top:26%;left:0;right:0;display:flex;flex-direction:column;
  align-items:center;gap:6px;pointer-events:none}
.tt-callout{font-weight:800;letter-spacing:.14em;font-size:clamp(26px,5.5vw,44px);
  color:#ffce54;text-shadow:0 0 22px rgba(255,160,60,.55),0 2px 10px rgba(0,0,0,.7);
  opacity:0;transform:scale(.6);transition:transform .16s cubic-bezier(.2,1.8,.4,1),opacity .14s}
.tt-callout.show{opacity:1;transform:scale(1)}
.tt-callout.big{font-size:clamp(34px,7vw,58px);color:#ff8a3d}
.tt-callout.cool{color:#63e6ff;text-shadow:0 0 22px rgba(99,230,255,.55),0 2px 10px rgba(0,0,0,.7)}
.tt-callout.gold{color:#ffe9a0;text-shadow:0 0 28px rgba(255,220,120,.8),0 2px 10px rgba(0,0,0,.7)}
.tt-points{font-weight:600;font-size:clamp(15px,2.6vw,20px);letter-spacing:.18em;color:#e8edf6;
  opacity:0;transform:translateY(8px);transition:all .18s ease}
.tt-points.show{opacity:.95;transform:translateY(0)}
.tt-banner{position:absolute;top:33%;left:0;right:0;text-align:center;opacity:0;
  transition:opacity .4s ease;pointer-events:none}
.tt-banner h2{font-size:clamp(26px,5.5vw,44px);font-weight:200;letter-spacing:.5em;text-indent:.5em}
.tt-banner p{margin-top:8px;font-size:11px;letter-spacing:.3em;color:#9aa3b8}
.tt-banner.show{opacity:1}
.tt-banner.danger h2{color:#ff8a6b}
.tt-esc{position:absolute;bottom:calc(14px + env(safe-area-inset-bottom,0px));right:16px;
  font-size:9.5px;letter-spacing:.2em;color:#565e70}
@media (pointer:coarse){.tt-esc{display:none}}

/* ---- garage ---- */
.tt-garage{position:absolute;inset:0;z-index:25;display:flex;flex-direction:column;
  overflow-y:auto;overflow-x:hidden;padding:calc(14px + env(safe-area-inset-top,0px)) 18px
  calc(20px + env(safe-area-inset-bottom,0px));background:linear-gradient(180deg,
  rgba(8,6,4,.86),rgba(8,6,4,.68) 30%,rgba(8,6,4,.9));backdrop-filter:blur(3px);
  -webkit-backdrop-filter:blur(3px);color:#f2f5fb;font-weight:300}
.tt-garage-head{display:flex;align-items:baseline;justify-content:space-between;
  flex-wrap:wrap;gap:8px;max-width:1060px;margin:0 auto;width:100%}
.tt-garage-head h1{font-size:17px;font-weight:200;letter-spacing:.34em}
.tt-garage-head .tt-bank{font-size:12px;letter-spacing:.16em;color:#ffce54}
.tt-cols{display:grid;grid-template-columns:1fr;gap:16px;max-width:1060px;margin:14px auto 0;width:100%}
@media (min-width:900px){.tt-cols{grid-template-columns:1.1fr 1.2fr .9fr}}
.tt-panel{border:1px solid rgba(255,200,120,.14);border-radius:14px;
  background:rgba(20,14,8,.72);padding:16px}
.tt-panel h3{font-size:10.5px;font-weight:400;letter-spacing:.3em;color:#9aa3b8;margin-bottom:12px}
.tt-truckname{font-size:18px;font-weight:300;letter-spacing:.12em}
.tt-truckrole{font-size:10px;letter-spacing:.24em;color:#ffb86b;margin-top:3px}
.tt-truckdesc{font-size:12px;color:#9aa3b8;line-height:1.55;margin-top:8px;min-height:3em}
.tt-trucknav{display:flex;align-items:center;justify-content:space-between;margin-top:12px}
.tt-trucknav button{pointer-events:auto;width:38px;height:38px;border-radius:50%;
  border:1px solid rgba(255,200,120,.22);color:#9aa3b8;font-size:15px;background:rgba(40,28,14,.5);
  cursor:pointer;transition:color .15s,border-color .15s}
.tt-trucknav button:hover{color:#fff;border-color:rgba(255,200,120,.5)}
.tt-locked{font-size:10.5px;letter-spacing:.18em;color:#ff8a6b}
.tt-statrow{display:flex;align-items:center;gap:10px;margin-top:7px}
.tt-statrow span{font-size:9px;letter-spacing:.2em;color:#6b6455;width:58px;flex:none}
.tt-statbar{flex:1;height:4px;border-radius:3px;background:#241a10;overflow:hidden}
.tt-statbar i{display:block;height:100%;background:linear-gradient(90deg,#ffce54,#ff5c3d)}
.tt-uprow{display:flex;align-items:center;gap:10px;padding:9px 0;
  border-bottom:1px solid rgba(255,200,120,.08)}
.tt-uprow:last-child{border-bottom:none}
.tt-upinfo{flex:1;min-width:0}
.tt-upname{font-size:12.5px;letter-spacing:.08em}
.tt-updesc{font-size:10.5px;color:#6b6455;margin-top:2px}
.tt-pips{display:flex;gap:3px;margin-top:5px}
.tt-pips i{width:14px;height:4px;border-radius:2px;background:#241a10}
.tt-pips i.on{background:#ffce54;box-shadow:0 0 6px rgba(255,206,84,.5)}
.tt-buy{pointer-events:auto;flex:none;padding:8px 12px;border-radius:8px;cursor:pointer;
  border:1px solid rgba(255,196,87,.35);color:#ffc457;font-size:10.5px;letter-spacing:.1em;
  background:rgba(60,44,16,.25);transition:background .15s,border-color .15s}
.tt-buy:hover:not(:disabled){background:rgba(90,66,24,.4);border-color:rgba(255,196,87,.6)}
.tt-buy:disabled{opacity:.38;cursor:default}
.tt-buy.maxed{border-color:rgba(99,255,138,.3);color:#63ff8a}
.tt-lb{list-style:none;margin:0;padding:0}
.tt-lb li{display:flex;align-items:baseline;gap:8px;padding:5.5px 0;font-size:12px;
  border-bottom:1px solid rgba(255,200,120,.07)}
.tt-lb .rank{width:18px;color:#6b6455;font-size:10px}
.tt-lb .cs{flex:1;letter-spacing:.1em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tt-lb .sc{color:#9aa3b8}
.tt-lb li.me .cs,.tt-lb li.me .sc{color:#ffce54}
.tt-lb li.me .cs::after{content:" — YOU";font-size:9px;color:#ff8a3d}
.tt-daily{margin-top:12px;padding:12px;border-radius:10px;border:1px solid rgba(255,206,84,.24);
  background:rgba(70,50,16,.22)}
.tt-daily h4{font-size:10px;letter-spacing:.26em;color:#ffce54}
.tt-daily p{font-size:10.5px;color:#9aa3b8;line-height:1.5;margin-top:5px}
.tt-daily .best{font-size:10px;letter-spacing:.12em;color:#ffb86b;margin-top:6px}
.tt-modes{display:flex;gap:8px;margin-top:12px}
.tt-modebtn{pointer-events:auto;flex:1;padding:10px;border-radius:9px;cursor:pointer;
  border:1px solid rgba(255,200,120,.16);background:rgba(40,28,14,.4);color:#9aa3b8;
  font-size:10.5px;letter-spacing:.2em;transition:all .15s}
.tt-modebtn.sel{border-color:rgba(255,206,84,.55);color:#ffce54;background:rgba(84,60,20,.4)}
.tt-modebtn.champ.sel{border-color:rgba(255,92,61,.6);color:#ff8a6b;background:rgba(90,36,20,.45)}
.tt-modebtn:disabled{opacity:.35;cursor:default}
.tt-launch{pointer-events:auto;margin-top:14px;width:100%;padding:15px;border-radius:11px;
  cursor:pointer;border:none;font-size:14px;letter-spacing:.3em;color:#1a0e02;font-weight:500;
  background:linear-gradient(120deg,#ffce54,#ff8a3d);
  box-shadow:0 8px 28px rgba(255,170,60,.3);transition:transform .14s,box-shadow .14s}
.tt-launch:hover{transform:translateY(-2px);box-shadow:0 12px 36px rgba(255,170,60,.45)}
.tt-garage-foot{max-width:1060px;margin:12px auto 0;width:100%;text-align:center;
  font-size:9.5px;letter-spacing:.2em;color:#565e70}
.tt-taunt{margin-top:10px;padding:10px 12px;border-radius:9px;font-size:11.5px;line-height:1.5;
  color:#ffb86b;background:rgba(70,44,16,.35);border:1px solid rgba(255,184,107,.25);font-style:italic}
`;

/* ==========================================================================
 * createGame
 * ======================================================================== */

export default function createGame(ctx) {
  const { audio, store, ui } = ctx;

  /* ---- persistent profile ---- */
  const profile = {
    scrap: store.get('scrap', 0),
    lifetimeScrap: store.get('lifetimeScrap', 0),
    lvls: store.get('upgrades', {}),
    truck: store.get('truck', 'brawler'),
    best: store.get('best.score', 0),
    bestRound: store.get('best.round', 0),
    runs: store.get('runs', []), // personal top runs [{score,round,mode,date}]
    daily: store.get('daily', null), // {date,score}
  };
  const saveProfile = () => {
    store.set('scrap', profile.scrap);
    store.set('lifetimeScrap', profile.lifetimeScrap);
    store.set('upgrades', profile.lvls);
    store.set('truck', profile.truck);
    store.set('best.score', profile.best);
    store.set('best.round', profile.bestRound);
    store.set('runs', profile.runs);
    store.set('daily', profile.daily);
  };
  const hasAch = (id) => !!store.get(`ach.${id}`, false);
  function unlockAch(id) {
    if (hasAch(id)) return;
    store.set(`ach.${id}`, true);
    const a = ACHIEVEMENTS.find((x) => x.id === id);
    if (a) ui.toast(`${a.label} — ${a.desc}`, { icon: '★', duration: 4200 });
  }

  /* ---- module-lifetime objects ---- */
  let container = null;
  let world = null;
  let assets = null;
  let input = null;
  let styleEl = null;
  let hud = null;
  let garageEl = null;
  let raf = 0;
  let lastT = 0;
  let elapsed = 0;
  let mode = 'garage'; // garage | playing | paused | gameover
  let openOverlay = null;
  let destroyed = false;
  let timeScale = 1;
  let slowmoT = 0;

  /* ---- run state (rebuilt every launch) ---- */
  let run = null;
  let playerMesh = null;
  const rivals = [];
  let boss = null;
  const props = []; // solid/destructible {kind,x,z,rot,radius,mesh,def,...}
  let ramps = []; // subset of props for ground-height queries
  let zones = []; // oil / pylon / pad influence zones
  const pickups = []; // {kind,x,z,life,mesh}

  /* ========================================================================
   * AUDIO — engine, crowd bed, music scheduler, one-shots (all via ctx.audio)
   * ====================================================================== */

  const gameAudio = {
    engine: null,
    crowd: null,
    musicTimer: 0,
    musicOn: false,
    beat: 0,
    intensity: 0, // 0 normal, 1 boss round

    startEngine() {
      const c = audio.ensure();
      if (!c || this.engine) return;
      const osc = c.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 46;
      const sub = c.createOscillator();
      sub.type = 'square';
      sub.frequency.value = 23;
      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 640;
      const gain = c.createGain();
      gain.gain.value = 0.0001;
      osc.connect(filter);
      sub.connect(filter);
      filter.connect(gain);
      gain.connect(audio.buses.sfx);
      osc.start();
      sub.start();
      gain.gain.setTargetAtTime(0.05, c.currentTime, 0.4);
      this.engine = { osc, sub, filter, gain };
    },
    setEngine(throttle, boosting) {
      if (!this.engine || !audio.ctx) return;
      const t = audio.ctx.currentTime;
      const f = 42 + throttle * 66 + (boosting ? 26 : 0);
      this.engine.osc.frequency.setTargetAtTime(f, t, 0.07);
      this.engine.sub.frequency.setTargetAtTime(f * 0.5, t, 0.07);
      this.engine.filter.frequency.setTargetAtTime(480 + throttle * 2400 + (boosting ? 900 : 0), t, 0.09);
    },
    stopEngine() {
      if (!this.engine || !audio.ctx) {
        this.engine = null;
        return;
      }
      const { osc, sub, gain } = this.engine;
      gain.gain.setTargetAtTime(0.0001, audio.ctx.currentTime, 0.15);
      setTimeout(() => {
        try { osc.stop(); sub.stop(); gain.disconnect(); } catch { /* gone */ }
      }, 700);
      this.engine = null;
    },

    // continuous crowd murmur; swell() lifts it for big moments
    startCrowd() {
      const c = audio.ensure();
      if (!c || this.crowd) return;
      const noise = c.createBufferSource();
      noise.buffer = audio.noiseBuffer();
      noise.loop = true;
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 620;
      bp.Q.value = 0.5;
      const gain = c.createGain();
      gain.gain.value = 0.0001;
      noise.connect(bp);
      bp.connect(gain);
      gain.connect(audio.buses.music);
      noise.start();
      gain.gain.setTargetAtTime(0.028, c.currentTime, 1.2);
      this.crowd = { noise, bp, gain };
    },
    swell(big = false) {
      if (!this.crowd || !audio.ctx || audio.muted) return;
      const t = audio.ctx.currentTime;
      const g = this.crowd.gain.gain;
      g.cancelScheduledValues(t);
      g.setTargetAtTime(big ? 0.11 : 0.065, t, 0.06);
      g.setTargetAtTime(0.028, t + 0.5, 0.8);
    },
    stopCrowd() {
      if (!this.crowd || !audio.ctx) {
        this.crowd = null;
        return;
      }
      const { noise, gain } = this.crowd;
      gain.gain.setTargetAtTime(0.0001, audio.ctx.currentTime, 0.3);
      setTimeout(() => {
        try { noise.stop(); noise.disconnect(); gain.disconnect(); } catch { /* gone */ }
      }, 1200);
      this.crowd = null;
    },

    startMusic() {
      this.musicOn = true;
      this._schedule();
    },
    stopMusic() {
      this.musicOn = false;
      clearTimeout(this.musicTimer);
    },
    _schedule() {
      if (!this.musicOn || destroyed) return;
      const c = audio.ensure();
      const beatLen = this.intensity > 0.5 ? 0.38 : 0.5;
      if (c && !audio.muted) {
        const t0 = c.currentTime + 0.06;
        const b = this.beat++;
        // driving E-minor stadium groove; darker + faster under the boss
        const bass = this.intensity > 0.5 ? [41.2, 41.2, 46.25, 41.2] : [41.2, 0, 49, 41.2];
        const f = bass[b % 4];
        if (f > 0) this._pluck(c, f, t0, beatLen * 0.9, 0.17, 'square');
        // hat tick every beat, snare on the backbeat
        this._tick(c, t0, 0.03);
        if (b % 4 === 2) this._snare(c, t0, 0.07);
        if (b % 16 === 0) this._pad(c, [82.4, 98, 123.47], t0, beatLen * 8);
      }
      this.musicTimer = setTimeout(() => this._schedule(), beatLen * 1000);
    },
    _pluck(c, freq, t0, dur, vol, type = 'triangle') {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.linearRampToValueAtTime(vol, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g);
      g.connect(audio.buses.music);
      o.start(t0);
      o.stop(t0 + dur + 0.05);
      o.onended = () => { o.disconnect(); g.disconnect(); };
    },
    _tick(c, t0, vol) {
      const s = c.createBufferSource();
      s.buffer = audio.noiseBuffer();
      const f = c.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = 6200;
      const g = c.createGain();
      g.gain.setValueAtTime(vol, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.05);
      s.connect(f);
      f.connect(g);
      g.connect(audio.buses.music);
      s.start(t0);
      s.stop(t0 + 0.07);
      s.onended = () => { s.disconnect(); f.disconnect(); g.disconnect(); };
    },
    _snare(c, t0, vol) {
      const s = c.createBufferSource();
      s.buffer = audio.noiseBuffer();
      const f = c.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = 1900;
      f.Q.value = 0.8;
      const g = c.createGain();
      g.gain.setValueAtTime(vol, t0);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.14);
      s.connect(f);
      f.connect(g);
      g.connect(audio.buses.music);
      s.start(t0);
      s.stop(t0 + 0.18);
      s.onended = () => { s.disconnect(); f.disconnect(); g.disconnect(); };
    },
    _pad(c, freqs, t0, dur) {
      for (const f of freqs) {
        const o = c.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.detune.value = (Math.random() - 0.5) * 9;
        const flt = c.createBiquadFilter();
        flt.type = 'lowpass';
        flt.frequency.value = 900;
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(0.022, t0 + dur * 0.3);
        g.gain.linearRampToValueAtTime(0.0001, t0 + dur);
        o.connect(flt);
        flt.connect(g);
        g.connect(audio.buses.music);
        o.start(t0);
        o.stop(t0 + dur + 0.1);
        o.onended = () => { o.disconnect(); flt.disconnect(); g.disconnect(); };
      }
    },

    /* one-shots */
    impact(big) {
      audio.sfx({ noise: true, dur: big ? 0.5 : 0.22, vol: big ? 0.5 : 0.3, filterFreq: big ? 800 : 1500 });
      audio.sfx({ type: 'sine', freq: big ? 80 : 120, freqEnd: 32, dur: big ? 0.5 : 0.25, vol: big ? 0.5 : 0.3 });
    },
    crush() {
      audio.sfx({ noise: true, dur: 0.3, vol: 0.34, filterFreq: 1100 });
      audio.sfx({ type: 'triangle', freq: 180, freqEnd: 60, dur: 0.3, vol: 0.26 });
    },
    boom() {
      audio.sfx({ noise: true, dur: 0.8, vol: 0.55, filterFreq: 750 });
      audio.sfx({ type: 'sine', freq: 95, freqEnd: 28, dur: 0.7, vol: 0.55 });
    },
    wreck() {
      audio.sfx({ noise: true, dur: 0.7, vol: 0.5, filterFreq: 1000 });
      audio.sfx({ type: 'sawtooth', freq: 220, freqEnd: 40, dur: 0.6, vol: 0.3 });
      audio.sfx({ type: 'sine', freq: 70, freqEnd: 26, dur: 0.65, vol: 0.5 });
    },
    landing(hard) {
      audio.sfx({ noise: true, dur: hard ? 0.32 : 0.16, vol: hard ? 0.38 : 0.2, filterFreq: 900 });
    },
    slam() {
      audio.sfx({ type: 'sine', freq: 220, freqEnd: 36, dur: 0.4, vol: 0.5 });
      audio.sfx({ noise: true, dur: 0.5, vol: 0.42, filterFreq: 1100 });
    },
    nearMiss() { audio.sfx({ type: 'sine', freq: 1600, freqEnd: 2400, dur: 0.09, vol: 0.12 }); },
    boostOn() { audio.sfx({ type: 'sawtooth', freq: 140, freqEnd: 480, dur: 0.3, vol: 0.2, filterFreq: 1600 }); },
    pickup() { audio.sfx({ type: 'sine', freq: 660, freqEnd: 1320, dur: 0.14, vol: 0.2 }); },
    scrapTink() { audio.sfx({ type: 'sine', freq: 1180, freqEnd: 1560, dur: 0.07, vol: 0.1 }); },
    /** Rising tone that tracks the combo multiplier — the dopamine ladder. */
    comboTone(mult) {
      const f = 440 + clamp(mult, 1, 10) * 70;
      audio.sfx({ type: 'triangle', freq: f, freqEnd: f * 1.4, dur: 0.12, vol: 0.14 });
    },
    trickTone(n) {
      audio.sfx({ type: 'sine', freq: 700 + n * 120, freqEnd: 900 + n * 160, dur: 0.16, vol: 0.16 });
    },
    klaxon() {
      audio.sfx({ type: 'sawtooth', freq: 200, freqEnd: 150, dur: 0.5, vol: 0.22, filterFreq: 1100 });
      audio.sfx({ type: 'sawtooth', freq: 200, freqEnd: 150, dur: 0.5, vol: 0.22, filterFreq: 1100, delay: 0.65 });
    },
    fanfare() {
      audio.sfx({ type: 'square', freq: 523, freqEnd: 659, dur: 0.18, vol: 0.16, filterFreq: 2400 });
      audio.sfx({ type: 'square', freq: 659, freqEnd: 784, dur: 0.18, vol: 0.16, filterFreq: 2400, delay: 0.16 });
      audio.sfx({ type: 'square', freq: 784, freqEnd: 1046, dur: 0.3, vol: 0.18, filterFreq: 2600, delay: 0.32 });
    },
    zap() { audio.sfx({ type: 'square', freq: 2100, freqEnd: 900, dur: 0.08, vol: 0.1, filterFreq: 3200 }); },
    telegraph() { audio.sfx({ type: 'square', freq: 160, freqEnd: 120, dur: 0.24, vol: 0.18, filterFreq: 800 }); },
  };

  /* ========================================================================
   * HUD
   * ====================================================================== */

  function buildHud() {
    const root = document.createElement('div');
    root.className = 'tt-hud';
    root.innerHTML = `
      <div class="tt-vignette"></div>
      <div class="tt-hit"></div>
      <div class="tt-flash"></div>
      <div class="tt-topleft">
        <div class="tt-score">0</div>
        <div class="tt-multrow">
          <span class="tt-mult">×1.0</span>
          <div class="tt-combobar"><i></i></div>
        </div>
        <div class="tt-scrap">◆ 0</div>
        <div class="tt-star">×2 SCORE ACTIVE</div>
      </div>
      <div class="tt-topcenter">
        <div class="tt-round"></div>
        <div class="tt-modeline"></div>
        <div class="tt-quota"></div>
        <div class="tt-bossname">${BOSS.name}</div>
        <div class="tt-bossbar"><i></i></div>
      </div>
      <div class="tt-bottomleft">
        <div class="tt-hplabel">HULL</div>
        <div class="tt-hpbar"><i></i></div>
      </div>
      <div class="tt-bottomright">
        <div class="tt-boostlabel">BOOST — SPACE · DRIFT/SLAM — SHIFT</div>
        <div class="tt-boostbar"><i></i></div>
      </div>
      <div class="tt-callouts"></div>
      <div class="tt-banner"><h2></h2><p></p></div>
      <div class="tt-esc">ESC — PAUSE</div>`;
    container.appendChild(root);
    const q = (s) => root.querySelector(s);
    hud = {
      root,
      score: q('.tt-score'), mult: q('.tt-mult'), combofill: q('.tt-combobar i'),
      scrap: q('.tt-scrap'), star: q('.tt-star'),
      round: q('.tt-round'), modeline: q('.tt-modeline'), quota: q('.tt-quota'),
      bossbar: q('.tt-bossbar'), bossfill: q('.tt-bossbar i'), bossname: q('.tt-bossname'),
      hpbar: q('.tt-hpbar'), hpfill: q('.tt-hpbar i'), boostfill: q('.tt-boostbar i'),
      callouts: q('.tt-callouts'),
      banner: q('.tt-banner'), bannerH: q('.tt-banner h2'), bannerP: q('.tt-banner p'),
      flash: q('.tt-flash'), hit: q('.tt-hit'),
      bannerT: 0,
    };
  }

  function hudSync() {
    if (!hud || !run) return;
    hud.score.textContent = fmt(run.score);
    hud.mult.textContent = `×${run.mult.toFixed(1)}`;
    hud.mult.classList.toggle('hot', run.mult >= 4);
    hud.combofill.style.width = `${(run.comboT / run.stats.comboWindow) * 100}%`;
    hud.scrap.textContent = `◆ ${fmt(run.scrapRun)}`;
    hud.star.style.display = run.starT > 0 ? '' : 'none';
    hud.round.textContent = `ROUND ${run.round} — ${run.arena.name}`;
    hud.modeline.textContent = run.modeLabel;
    hud.quota.textContent = run.plan.boss
      ? 'WRECK THE MEGATITAN'
      : `WRECKS ${run.wrecksThisRound}/${run.plan.quota}`;
    hud.hpfill.style.width = `${(run.hp / run.stats.maxHp) * 100}%`;
    hud.hpbar.classList.toggle('low', run.hp / run.stats.maxHp < 0.3);
    hud.boostfill.style.width = `${(run.boost / run.stats.boostMax) * 100}%`;
    if (boss) {
      hud.bossbar.style.display = 'block';
      hud.bossname.style.display = 'block';
      hud.bossfill.style.width = `${(boss.hp / boss.maxHp) * 100}%`;
    } else {
      hud.bossbar.style.display = hud.bossname.style.display = 'none';
    }
  }

  /** Big score-event text pop. cls: '' | 'big' | 'cool' | 'gold' */
  function callout(text, cls = '', points = 0) {
    if (!hud) return;
    const c = document.createElement('div');
    c.className = `tt-callout ${cls}`;
    c.textContent = text;
    hud.callouts.appendChild(c);
    requestAnimationFrame(() => c.classList.add('show'));
    if (points > 0) {
      const p = document.createElement('div');
      p.className = 'tt-points';
      p.textContent = `+${fmt(points)}`;
      hud.callouts.appendChild(p);
      requestAnimationFrame(() => p.classList.add('show'));
      setTimeout(() => { p.classList.remove('show'); setTimeout(() => p.remove(), 220); }, 850);
    }
    // keep the stack short — old callouts get pushed out fast
    while (hud.callouts.children.length > 4) hud.callouts.firstChild.remove();
    setTimeout(() => { c.classList.remove('show'); setTimeout(() => c.remove(), 220); }, 950);
  }

  function banner(title, sub, danger = false, dur = 2.2) {
    if (!hud) return;
    hud.bannerH.textContent = title;
    hud.bannerP.textContent = sub || '';
    hud.banner.classList.toggle('danger', danger);
    hud.banner.classList.add('show');
    hud.bannerT = dur;
  }

  function flash(el, opacity, holdMs) {
    el.style.opacity = opacity;
    setTimeout(() => { el.style.opacity = 0; }, holdMs);
  }

  /* ========================================================================
   * SCORING / COMBO
   * ====================================================================== */

  function addScore(base, { style = false, silent = false } = {}) {
    let pts = base * run.mult * run.diff.scoreMul;
    if (style) pts *= run.stats.trickMul * (run.dailyMod && run.dailyMod.id === 'lowgrav' ? 1.5 : 1);
    if (run.dailyMod && run.dailyMod.id === 'turbo') pts *= 1.25;
    if (run.starT > 0) pts *= 2;
    pts = Math.round(pts);
    run.score += pts;
    if (style) run.styleScore += pts;

    // combo builds on every scoring event
    run.comboT = run.stats.comboWindow;
    if (run.mult < COMBO.max) {
      run.mult = Math.min(COMBO.max, run.mult + COMBO.perEvent);
      if (!silent) gameAudio.comboTone(run.mult);
      hud.mult.style.transform = 'scale(1.35)';
      setTimeout(() => { if (hud) hud.mult.style.transform = ''; }, 130);
    }

    if (run.score >= 100000) unlockAch('score_100k');
    if (run.styleScore >= 25000) unlockAch('style_25k');
    checkOvertakes();
    return pts;
  }

  /** Positive reinforcement: toast when the live score passes a rival. */
  function checkOvertakes() {
    while (run.overtakes.length && run.score > run.overtakes[0].score) {
      const r = run.overtakes.shift();
      ui.toast(`You just passed ${r.callsign} on the board!`, { icon: '▲', duration: 2200 });
      gameAudio.swell(false);
    }
  }

  function slowmo(dur = 0.45) {
    slowmoT = Math.max(slowmoT, dur);
  }

  /* ========================================================================
   * RUN LIFECYCLE
   * ====================================================================== */

  function startRun(runMode) {
    // runMode: 'standard' | 'championship' | 'daily'
    clearField();
    if (garageEl) { garageEl.remove(); garageEl = null; }

    const daily = runMode === 'daily';
    const seed = daily ? ctx.daily.seed : (Math.random() * 0xffffffff) >>> 0;
    const dailyMod = daily ? dailyModFor(ctx.daily.seed) : null;
    const championship = runMode === 'championship';
    const stats = truckStats(profile.truck, profile.lvls);
    if (dailyMod && dailyMod.id === 'derby') stats.maxHp = Math.max(30, Math.round(stats.maxHp * 0.5));

    run = {
      modeId: runMode,
      modeLabel: daily ? `DAILY — ${dailyMod.label}` : championship ? 'CHAMPIONSHIP' : 'STANDARD',
      championship, dailyMod,
      rng: mulberry32(seed),
      stats,
      gravity: ARENA.gravity * (dailyMod && dailyMod.id === 'lowgrav' ? 0.5 : 1),
      score: 0, styleScore: 0, mult: 1, comboT: 0,
      scrapRun: 0, wrecks: 0, crushes: 0,
      hp: stats.maxHp, boost: stats.boostMax, starT: 0, inv: 0,
      // player kinematics
      x: 0, z: -ARENA.radius * 0.55, y: 0, vy: 0, heading: 0, speed: 0,
      pitch: 0, roll: 0, wheelSpin: 0,
      air: false, airT: 0, pitchTotal: 0, yawTotal: 0, slamming: false,
      onRampH: 0, wasOnRamp: false, rampAlign: 1, oiled: false,
      // rounds
      round: 0, plan: null, arena: null, diff: null,
      wrecksThisRound: 0, betweenRounds: false, roundClearT: 0,
      spawnT: 0,
      overtakes: rivalBoard(profile.best).slice().sort((a, b) => a.score - b.score),
      time: 0, over: false,
    };

    // player truck
    if (playerMesh) world.scene.remove(playerMesh);
    playerMesh = assets.buildPlayer(profile.truck);
    world.scene.add(playerMesh);

    mode = 'playing';
    gameAudio.intensity = 0;
    gameAudio.startEngine();
    gameAudio.startCrowd();
    if (!gameAudio.musicOn) gameAudio.startMusic();
    nextRound();
    hudSync();
    if (hud) hud.root.style.display = '';
    input.vibrate(20);
  }

  function clearField() {
    for (const r of rivals) if (r.mesh) world.scene.remove(r.mesh);
    rivals.length = 0;
    for (const p of props) if (p.mesh) world.scene.remove(p.mesh);
    props.length = 0;
    ramps = [];
    zones = [];
    for (const p of pickups) if (p.mesh) world.scene.remove(p.mesh);
    pickups.length = 0;
    if (boss && boss.mesh) world.scene.remove(boss.mesh);
    boss = null;
  }

  function currentDiff() {
    const d = difficultyFor(run.round, run.championship);
    if (run.dailyMod) {
      const m = run.dailyMod.id;
      if (m === 'derby') d.hpMul *= 0.5;
      if (m === 'turbo') d.speedMul *= 1.25;
      if (m === 'goldrush') d.hpMul *= 1.4;
    }
    return d;
  }

  function buildProps(arenaDef) {
    for (const p of props) if (p.mesh) world.scene.remove(p.mesh);
    props.length = 0;
    ramps = [];
    zones = [];
    const layout = arenaDef.layout(run.rng);
    for (const spec of layout) {
      const def = PROPS[spec.kind] || {};
      const p = {
        kind: spec.kind,
        x: spec.x, z: spec.z, rot: spec.rot || 0,
        r: spec.r || def.radius || 1.5,
        def, dead: false, squashT: 0,
        mesh: assets.buildProp(spec.kind, spec, run.rng()),
      };
      p.mesh.position.set(p.x, 0, p.z);
      p.mesh.rotation.y = p.rot;
      world.scene.add(p.mesh);
      if (spec.kind === 'ramp') ramps.push(p);
      else if (spec.kind === 'oil' || spec.kind === 'pad' || spec.kind === 'pylon') zones.push(p);
      else props.push(p); // solid destructibles (car/crate/barrel)
      if (spec.kind === 'pylon') props.push(p); // pylon pole is also solid
    }
  }

  function spawnRival() {
    const r = createRivalState(run.diff, run.rng, (run.rivalSkin = ((run.rivalSkin || 0) + 1)));
    r.mesh = assets.buildRival(r.skinIdx);
    r.mesh.position.set(r.x, 0, r.z);
    world.scene.add(r.mesh);
    rivals.push(r);
    // arrival dust
    world.sparks.burst({ pos: { x: r.x, y: 0.5, z: r.z }, count: 18, color: 0xc8a060, speed: 8, life: 0.7, size: 2.2, grav: 8 });
  }

  function nextRound() {
    // clear leftovers from the previous round before rebuilding the venue
    for (const e of rivals) if (e.mesh) world.scene.remove(e.mesh);
    rivals.length = 0;
    for (const p of pickups) if (p.mesh) world.scene.remove(p.mesh);
    pickups.length = 0;
    if (boss && boss.mesh) world.scene.remove(boss.mesh);
    boss = null;

    run.round++;
    run.betweenRounds = false;
    run.wrecksThisRound = 0;
    run.wreckChainN = 0;
    run.diff = currentDiff();
    run.plan = makeRound(run.round);
    if (run.dailyMod && run.dailyMod.id === 'derby') {
      run.plan = { ...run.plan, quota: run.plan.boss ? run.plan.quota : run.plan.quota * 2, concurrent: Math.min(6, run.plan.concurrent * 2) };
    }
    run.arena = arenaForRound(run.round);
    world.buildArena(run.arena);
    buildProps(run.arena);

    // reset player to the entry position, keep momentum feel light
    run.x = 0;
    run.z = -ARENA.radius * 0.55;
    run.y = 0; run.vy = 0; run.air = false;
    run.heading = 0;
    run.speed = Math.min(run.speed, 10);
    world.fovPunch(5);

    if (run.plan.boss) {
      banner(BOSS.name, 'THE CHAMPION HAS ENTERED THE ARENA', true, 3);
      gameAudio.klaxon();
      gameAudio.intensity = 1;
      boss = createBossState(run.diff);
      boss.mesh = assets.buildBoss();
      boss.mesh.position.set(boss.x, 0, boss.z);
      world.scene.add(boss.mesh);
      world.addShake(0.5);
    } else {
      banner(`ROUND ${run.round}`, `${run.arena.name} — ${run.arena.tag.toUpperCase()}`);
      gameAudio.fanfare();
      gameAudio.intensity = 0;
    }
    // initial pack
    const want = Math.min(run.plan.concurrent, run.plan.boss ? run.plan.concurrent : run.plan.quota);
    for (let i = 0; i < want; i++) spawnRival();

    if (run.round >= 6) unlockAch('round_6');
  }

  function roundCleared() {
    const bonus = SCORE.roundBonus + run.round * 200;
    run.score += Math.round(bonus * run.diff.scoreMul);
    run.betweenRounds = true;
    run.roundClearT = 2.4;
    run.hp = Math.min(run.stats.maxHp, run.hp + Math.round(run.stats.maxHp * 0.35));
    banner('ROUND CLEAR', `+${fmt(Math.round(bonus * run.diff.scoreMul))} — HULL PATCHED`);
    gameAudio.fanfare();
    gameAudio.swell(true);
    world.celebration(4);
    gameAudio.intensity = 0;
    checkOvertakes();
  }

  /* ========================================================================
   * COMBAT / DESTRUCTION EVENTS
   * ====================================================================== */

  function bigExplosion(x, y, z, colorHex, big = false) {
    world.sparks.burst({ pos: { x, y: y + 1.5, z }, count: big ? 60 : 30, color: colorHex, speed: big ? 24 : 15, life: 0.9, size: big ? 3 : 2.2, grav: 10 });
    world.sparks.burst({ pos: { x, y: y + 1.5, z }, count: big ? 26 : 12, color: 0xffffff, speed: big ? 14 : 9, life: 0.35, size: 1.6 });
    world.rings.spawn({ x, y, z }, colorHex, big ? 20 : 11, big ? 0.65 : 0.45);
    world.lights.flash({ x, y, z }, colorHex, big ? 6 : 3.5, big ? 0.5 : 0.3);
    world.addShake(big ? 0.55 : 0.25);
  }

  function dropPickup(x, z) {
    const kind = ['wrench', 'nitro', 'star'][Math.floor(run.rng() * 3)];
    const p = { kind, x, z, life: 12, mesh: assets.buildPickup(kind) };
    p.mesh.position.set(x, 0, z);
    world.scene.add(p.mesh);
    pickups.push(p);
  }

  function wreckRival(r, { slam = false } = {}) {
    r.dead = true;
    run.wrecks++;
    run.wrecksThisRound++;
    bigExplosion(r.x, 0, r.z, 0xff8a3d, true);
    gameAudio.wreck();
    gameAudio.swell(true);
    world.crowdFlash(10);
    input.vibrate([25, 30, 60]);

    // wreck chain — escalating callouts inside the chain window
    run.wreckChainT = SCORE.chainWindow;
    run.wreckChainN = (run.wreckChainN || 0) + 1;
    const n = run.wreckChainN;
    const base = (SCORE.wreck + SCORE.chainBonus * (n - 1)) * (slam ? SCORE.slamWreckMul : 1);
    const pts = addScore(base);
    if (n <= 3) callout(CALLOUTS.wreckChain[n - 1], n >= 2 ? 'big' : '', pts);
    else callout(CALLOUTS.rampage(n), 'big', pts);
    if (n >= 2) { slowmo(0.5); world.fovPunch(6); }
    if (n >= 3) unlockAch('chain_3');
    if (run.wrecks === 1) unlockAch('first_wreck');
    if (slam) callout(CALLOUTS.slam, 'cool');

    // payout + occasional pickup
    const [lo, hi] = RIVAL.scrap;
    let scrap = Math.round(lo + run.rng() * (hi - lo));
    if (run.dailyMod && run.dailyMod.id === 'goldrush') scrap *= 2;
    run.scrapRun += scrap;
    gameAudio.scrapTink();
    if (run.rng() < 0.4) dropPickup(r.x, r.z);

    world.scene.remove(r.mesh);
    const idx = rivals.indexOf(r);
    if (idx >= 0) rivals.splice(idx, 1);

    // keep the arena stocked until the quota is met
    if (!run.plan.boss) {
      const remaining = run.plan.quota - run.wrecksThisRound;
      if (remaining > 0 && rivals.length < Math.min(run.plan.concurrent, remaining)) {
        run.spawnT = 1.2; // brief beat before the next challenger rolls in
      }
      if (remaining <= 0) roundCleared();
    }
  }

  function destroyProp(p, { by = 'player', chain = 0 } = {}) {
    if (p.dead) return;
    p.dead = true;
    const d = p.def;

    if (p.kind === 'car') {
      // squash flat rather than vanish — monster-truck rule #1
      p.squashT = 0.001;
      gameAudio.crush();
      world.sparks.burst({ pos: { x: p.x, y: 0.8, z: p.z }, count: 22, color: 0xc8d4e8, speed: 12, life: 0.6, size: 1.8, grav: 12 });
      world.sparks.burst({ pos: { x: p.x, y: 0.4, z: p.z }, count: 14, color: 0xc8a060, speed: 9, life: 0.7, size: 2.2, grav: 9 });
      if (by === 'player') {
        run.crushes++;
        const pts = addScore(d.score);
        callout(CALLOUTS.crushed, '', pts);
        input.vibrate(18);
      }
    } else if (p.kind === 'barrel') {
      bigExplosion(p.x, 0.6, p.z, 0xffce54, true);
      gameAudio.boom();
      if (by === 'player') { const pts = addScore(d.score); callout(CALLOUTS.boom, 'big', pts); }
      world.scene.remove(p.mesh);
      p.mesh = null;
      // blast: damage + launch everything nearby, chain to other props
      blastAt(p.x, p.z, d.blastRadius, d.blastDamage, d.blastLaunch, by, chain);
    } else if (p.kind === 'crate') {
      gameAudio.impact(false);
      world.sparks.burst({ pos: { x: p.x, y: 1, z: p.z }, count: 16, color: 0xc89b52, speed: 11, life: 0.6, size: 1.9, grav: 12 });
      if (by === 'player') addScore(d.score, { silent: true });
      world.scene.remove(p.mesh);
      p.mesh = null;
    } else if (p.kind === 'pylon') {
      gameAudio.zap();
      bigExplosion(p.x, 2, p.z, 0xb266ff, false);
      world.scene.remove(p.mesh);
      p.mesh = null;
      const zi = zones.indexOf(p);
      if (zi >= 0) zones.splice(zi, 1);
    }

    if (by === 'player' && d.scrap) {
      let s = Math.round(d.scrap[0] + run.rng() * (d.scrap[1] - d.scrap[0]));
      if (run.dailyMod && run.dailyMod.id === 'goldrush') s *= 2;
      run.scrapRun += s;
    }
  }

  function blastAt(x, z, radius, damage, launch, by, chain) {
    if (chain > 4) return; // chains stay spectacular, not infinite
    // player
    const pd = Math.hypot(run.x - x, run.z - z);
    if (pd < radius) {
      damagePlayer(damage * (1 - pd / radius) + 4, 'blast');
      run.vy = Math.max(run.vy, launch * (1 - pd / radius * 0.6));
      run.air = run.air || run.vy > 2;
      if (run.air && run.airT === 0) beginAir();
    }
    // rivals + boss
    for (let i = rivals.length - 1; i >= 0; i--) {
      const r = rivals[i];
      const d = Math.hypot(r.x - x, r.z - z);
      if (d < radius) {
        r.hp -= damage * 1.4;
        r.stun = Math.max(r.stun, 0.8);
        if (r.hp <= 0) wreckRival(r);
      }
    }
    if (boss) {
      const d = Math.hypot(boss.x - x, boss.z - z);
      if (d < radius) damageBoss(damage * 0.8);
    }
    // chain to nearby destructibles (barrels chain hardest)
    for (const p of props) {
      if (p.dead) continue;
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < radius && (p.kind === 'barrel' || p.kind === 'crate' || p.kind === 'car')) {
        setTimeout(() => { if (!destroyed && !p.dead && mode === 'playing') destroyProp(p, { by, chain: chain + 1 }); }, 90 + chain * 60);
      }
    }
  }

  function damagePlayer(amount, source) {
    if (run.inv > 0 || run.over) return;
    run.hp -= amount;
    run.inv = TRUCK.invulnAfterHit;
    run.mult = 1;
    run.comboT = 0;
    gameAudio.impact(amount > 15);
    world.addShake(clamp(amount / 30, 0.25, 0.8));
    flash(hud.hit, 1, 170);
    input.vibrate(amount > 15 ? [30, 40, 60] : 25);
    if (run.hp <= 0) endRun(source);
  }

  function damageBoss(amount) {
    if (!boss) return;
    // armored while cruising; wide open right after a slam (counter window)
    const mul = boss.state === 'recover' ? 3 : 0.55;
    boss.hp -= amount * mul;
    if (mul > 1) {
      world.sparks.burst({ pos: { x: boss.x, y: 3, z: boss.z }, count: 14, color: 0xffe9a0, speed: 12, life: 0.4, size: 2 });
    }
    if (boss.hp <= 0) bossDefeated();
  }

  function bossDefeated() {
    const b = boss;
    boss = null;
    bigExplosion(b.x, 0, b.z, 0xff5c3d, true);
    bigExplosion(b.x - 4, 1, b.z + 3, 0xffce54, true);
    bigExplosion(b.x + 4, 2, b.z - 3, 0x63e6ff, true);
    world.scene.remove(b.mesh);
    world.addShake(1);
    world.fovPunch(12);
    slowmo(0.8);
    flash(hud.flash, 0.45, 200);
    gameAudio.wreck();
    gameAudio.swell(true);
    world.celebration(8);
    world.crowdFlash(20);
    input.vibrate([40, 50, 90]);

    const pts = addScore(BOSS.score);
    callout(CALLOUTS.bossDown, 'gold', pts);
    const [lo, hi] = BOSS.scrap;
    let s = Math.round(lo + run.rng() * (hi - lo));
    if (run.dailyMod && run.dailyMod.id === 'goldrush') s *= 2;
    run.scrapRun += s;
    unlockAch('boss_1');
    banner('CHAMPION DETHRONED', `◆ ${fmt(s)} SCRAP SALVAGED`, false, 2.8);
    roundCleared();
  }

  /* ========================================================================
   * TRICKS
   * ====================================================================== */

  function beginAir() {
    run.air = true;
    run.airT = 0.0001;
    run.pitchTotal = 0;
    run.yawTotal = 0;
    run.slamming = false;
  }

  function landTricks(hard) {
    const airT = run.airT;
    run.air = false;
    run.airT = 0;
    run.slamming = false;
    const flips = Math.floor((Math.abs(run.pitchTotal) + 1.2) / TAU);
    const spins = Math.floor((Math.abs(run.yawTotal) + 1.4) / TAU);
    const backflip = run.pitchTotal > 0;

    // crooked landing → sketchy (no combo, small thud); the run stays fun.
    // The zone matches the flip allowance: a 85%-complete flip snaps clean,
    // a half-flip belly-up lands sketchy.
    const spinFrac = Math.abs(run.pitchTotal) % TAU;
    const sketchy = spinFrac > 1.0 && spinFrac < TAU - 1.2;

    gameAudio.landing(hard);
    world.sparks.burst({
      pos: { x: run.x, y: 0.3, z: run.z }, count: hard ? 26 : 12,
      color: 0xc8a060, speed: hard ? 13 : 8, life: 0.7, size: 2.4, grav: 10,
    });
    if (hard) { world.addShake(0.35); input.vibrate(20); }

    if (sketchy) {
      callout(CALLOUTS.sketchy, '');
      run.pitch = 0;
      return;
    }

    let trickN = 0;
    if (flips >= 2) {
      const pts = addScore(SCORE.flip * flips, { style: true });
      callout(CALLOUTS.doubleFlip, 'big', pts);
      unlockAch('big_air');
      trickN++;
      slowmo(0.4);
    } else if (flips === 1) {
      const pts = addScore(SCORE.flip, { style: true });
      callout(backflip ? CALLOUTS.backflip : CALLOUTS.frontflip, 'cool', pts);
      trickN++;
    }
    if (spins >= 2) {
      const pts = addScore(SCORE.spin * spins, { style: true });
      callout(CALLOUTS.spin720, 'big', pts);
      trickN++;
    } else if (spins === 1) {
      const pts = addScore(SCORE.spin, { style: true });
      callout(CALLOUTS.spin360, 'cool', pts);
      trickN++;
    }
    if (airT >= SCORE.airThreshold) {
      const pts = addScore(SCORE.airPerSec * airT, { style: true });
      if (trickN === 0) callout(airT >= 1.3 ? CALLOUTS.hugeAir : CALLOUTS.bigAir, 'cool', pts);
      trickN++;
    }
    if (trickN >= 1) {
      gameAudio.trickTone(trickN);
      addScore(SCORE.cleanLanding, { style: true, silent: true });
      if (trickN >= 2) world.crowdFlash(8);
      gameAudio.swell(trickN >= 2);
    }
    run.pitch = 0;
  }

  function doSlam() {
    if (!run.air || run.slamming) return;
    run.slamming = true;
    run.vy = -TRUCK.slamSpeed;
    gameAudio.telegraph();
  }

  function landSlam() {
    // shockwave: wreck-adjacent everything
    gameAudio.slam();
    world.rings.spawn({ x: run.x, y: 0, z: run.z }, 0xffce54, 16, 0.55);
    world.addShake(0.6);
    world.fovPunch(7);
    input.vibrate([20, 30, 50]);
    world.sparks.burst({ pos: { x: run.x, y: 0.4, z: run.z }, count: 40, color: 0xc8a060, speed: 18, life: 0.8, size: 2.6, grav: 11 });
    addScore(SCORE.slam, { style: true, silent: true });

    const R = 8.5;
    for (let i = rivals.length - 1; i >= 0; i--) {
      const r = rivals[i];
      const d = Math.hypot(r.x - run.x, r.z - run.z);
      if (d < R) {
        r.hp -= 55 * (1 - d / R * 0.5);
        r.stun = Math.max(r.stun, 1.0);
        if (r.hp <= 0) wreckRival(r, { slam: true });
      }
    }
    if (boss && Math.hypot(boss.x - run.x, boss.z - run.z) < R + 2) damageBoss(40);
    for (const p of props) {
      if (!p.dead && Math.hypot(p.x - run.x, p.z - run.z) < R * 0.8) destroyProp(p, { by: 'player' });
    }
  }

  /* ========================================================================
   * SIM INTERFACE for entities.js AIs
   * ====================================================================== */

  const sim = {
    playerX: 0, playerZ: 0, playerY: 0, diff: null,
    rng: () => run.rng(),
    onCharge: (r) => {
      gameAudio.telegraph();
      if (r.mesh) {
        world.sparks.burst({
          pos: { x: r.x, y: 1.6, z: r.z }, count: 10, color: 0xff5c3d, speed: 6, life: 0.4, size: 1.8,
        });
      }
    },
    onBossWindup: () => {
      gameAudio.klaxon();
      banner('INCOMING SLAM', 'GET CLEAR — OR GET AIRBORNE', true, 1.1);
      world.addShake(0.3);
    },
    bossSlam: (b) => {
      gameAudio.slam();
      gameAudio.boom();
      world.rings.spawn({ x: b.x, y: 0, z: b.z }, 0xff5c3d, BOSS.slamRadius * 1.5, 0.7);
      world.addShake(0.9);
      world.fovPunch(8);
      world.sparks.burst({ pos: { x: b.x, y: 0.6, z: b.z }, count: 55, color: 0xc8a060, speed: 22, life: 0.9, size: 2.8, grav: 11 });
      // shockwave hurts only grounded players — jump it
      const d = Math.hypot(run.x - b.x, run.z - b.z);
      if (d < BOSS.slamRadius && run.y < 1.2) {
        damagePlayer(BOSS.slamDamage * (1 - d / BOSS.slamRadius * 0.5), 'slam');
      }
      // and flattens props
      for (const p of props) {
        if (!p.dead && Math.hypot(p.x - b.x, p.z - b.z) < BOSS.slamRadius) destroyProp(p, { by: 'boss' });
      }
    },
  };

  /* ========================================================================
   * FRAME LOOP
   * ====================================================================== */

  function loop(t) {
    if (destroyed) return;
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, (t - lastT) / 1000 || 0.016);
    lastT = t;
    elapsed += dt;

    // cinematic slow-mo eases back to full speed
    if (slowmoT > 0) {
      slowmoT -= dt;
      timeScale += (0.35 - timeScale) * Math.min(1, dt * 12);
    } else {
      timeScale += (1 - timeScale) * Math.min(1, dt * 5);
    }
    const sdt = dt * timeScale;

    const inp = input.poll();

    if (mode === 'playing') {
      if (inp.pause) { openPause(); return; }
      stepSim(sdt, inp);
    } else if (mode === 'garage') {
      // showcase orbit: camera slowly circles the truck on the arena floor
      const a = elapsed * 0.14;
      world.follow.x = Math.sin(a) * 2;
      world.follow.z = Math.cos(a) * 2;
      world.follow.y = 0;
      world.follow.heading = a + Math.PI;
      world.follow.speed = 4;
      world.follow.air = false;
      if (playerMesh) {
        playerMesh.position.set(0, 0, 0);
        playerMesh.rotation.y = elapsed * 0.4;
        const refs = playerMesh.userData.refs;
        for (const w of refs.wheels) w.rotation.x += sdt * 1.2;
      }
      animateZones(sdt);
    }

    if (hud && hud.bannerT > 0) {
      hud.bannerT -= dt;
      if (hud.bannerT <= 0) hud.banner.classList.remove('show');
    }

    world.render(sdt, elapsed);
  }

  function animateZones(sdt) {
    for (const z of zones) {
      const pulse = z.mesh && z.mesh.userData.pulse;
      if (pulse) pulse.scale.setScalar(1 + Math.sin(elapsed * 4 + z.x) * 0.08);
    }
    for (const p of pickups) {
      const spin = p.mesh && p.mesh.userData.spin;
      if (spin) { spin.rotation.y += sdt * 2.6; spin.position.y = 1.6 + Math.sin(elapsed * 3 + p.x) * 0.25; }
    }
  }

  function stepSim(dt, inp) {
    const r = run;
    const st = r.stats;
    r.time += dt;
    sim.playerX = r.x;
    sim.playerZ = r.z;
    sim.playerY = r.y;
    sim.diff = r.diff;

    /* ---- player driving model ---- */
    const throttle = clamp(-inp.moveY, -1, 1); // stick up = accelerate
    const steer = clamp(inp.moveX, -1, 1);
    const infiniteBoost = r.dailyMod && r.dailyMod.id === 'turbo';
    const wantBoost = inp.fire && (r.boost > 1 || infiniteBoost) && !r.air;
    if (wantBoost && !r.boosting) gameAudio.boostOn();
    r.boosting = wantBoost;

    const drifting = inp.alt && !r.air && Math.abs(r.speed) > 10;

    if (!r.air) {
      // ground drive: accelerate along heading, arcade drag, steer scaled
      // by speed so the truck carves instead of pivoting on the spot
      const accel = st.accel * (r.boosting ? TRUCK.boostAccelMul : 1);
      const maxF = st.maxSpeed * (r.boosting ? TRUCK.boostSpeedMul : 1);
      if (throttle >= 0) r.speed += throttle * accel * dt;
      else r.speed += throttle * accel * 0.7 * dt;
      r.speed *= Math.exp(-TRUCK.drag * dt * (r.oiled ? 0.4 : 1));
      r.speed = clamp(r.speed, -TRUCK.reverseMax, maxF);

      const speedK = clamp(Math.abs(r.speed) / 14, 0, 1);
      let steerRate = st.steer * speedK * (drifting ? 1.7 : 1) * (r.oiled ? 0.45 : 1);
      if (r.speed < 0) steerRate = -steerRate; // reversing steers naturally
      // camera looks along +z, so +x is screen-LEFT: negate stick x so
      // pressing right turns the truck toward screen right
      r.heading -= steer * steerRate * dt;

      r.x += Math.sin(r.heading) * r.speed * dt;
      r.z += Math.cos(r.heading) * r.speed * dt;

      // boost management
      if (r.boosting && !infiniteBoost) r.boost = Math.max(0, r.boost - TRUCK.boostDrain * dt);
      let regen = TRUCK.boostRegen * st.boostRegenMul;
      if (drifting) regen += TRUCK.driftBoostRegen;
      r.boost = Math.min(st.boostMax, r.boost + regen * dt);

      // visual pitch/roll from drive forces (roll sign tracks the corrected steering)
      r.pitch += ((-throttle * 0.09 * speedK) - r.pitch) * Math.min(1, dt * 7);
      r.roll += ((steer * 0.14 * speedK * (drifting ? 1.6 : 1)) - r.roll) * Math.min(1, dt * 7);

      // drift dirt + boost flames
      if (drifting && Math.random() < 0.85) {
        world.sparks.burst({
          pos: { x: r.x - Math.sin(r.heading) * 2, y: 0.3, z: r.z - Math.cos(r.heading) * 2 },
          count: 2, color: 0xc8a060, speed: 7, life: 0.55, size: 2.2, grav: 9,
        });
      }
      if (r.boosting && Math.random() < 0.8) {
        world.sparks.burst({
          pos: { x: r.x - Math.sin(r.heading) * 3, y: 1.6, z: r.z - Math.cos(r.heading) * 3 },
          count: 2, color: [0x63c8ff, 0x9fe8ff], speed: 9, life: 0.3, size: 2.0,
          dir: { x: -Math.sin(r.heading), y: 0.1, z: -Math.cos(r.heading) }, spread: 0.3,
        });
      }
      if (r.boosting) world.fovPunch(1.2 * dt * 30);
    } else {
      /* ---- airborne: gravity + air control = tricks ---- */
      r.airT += dt;
      r.y += r.vy * dt;
      r.vy -= r.gravity * dt;
      r.x += Math.sin(r.heading) * r.speed * dt;
      r.z += Math.cos(r.heading) * r.speed * dt;

      const yawIn = -steer * TRUCK.airSteer * st.airControl * dt;
      r.heading += yawIn;
      r.yawTotal += yawIn;
      const pitchIn = clamp(-inp.moveY, -1, 1) * TRUCK.airPitch * st.airControl * dt;
      r.pitch += pitchIn;
      r.pitchTotal += pitchIn;

      if (inp.altPressed) doSlam();

      // touchdown
      const groundH = groundHeightAt(r.x, r.z);
      if (r.y <= groundH && r.vy <= 0) {
        const hard = r.vy < -18 || r.slamming;
        const wasSlam = r.slamming;
        r.y = groundH;
        r.vy = 0;
        landTricks(hard);
        if (wasSlam) landSlam();
      }
    }

    /* ---- ramps & ground height ---- */
    if (!r.air) {
      const h = groundHeightAt(r.x, r.z, r.heading);
      if (h > 0.01) {
        r.y = h;
        r.wasOnRamp = true;
      } else if (r.wasOnRamp) {
        // launched off a ramp lip
        r.wasOnRamp = false;
        if (r.y > 0.4 && Math.abs(r.speed) > PROPS.ramp.minSpeed) {
          beginAir();
          r.vy = Math.abs(r.speed) * PROPS.ramp.slope * st.launchPower * r.rampAlign;
          gameAudio.boostOn();
          world.sparks.burst({
            pos: { x: r.x, y: r.y, z: r.z }, count: 14, color: 0xffce54, speed: 8, life: 0.5, size: 2,
          });
        } else {
          r.y = 0; // rolled off the side — just drop
        }
      } else {
        r.y = 0;
      }
      blockWrongWayRamps(r);
    }

    /* ---- zones: oil / pads / pylons ---- */
    r.oiled = false;
    for (const z of zones) {
      const d = Math.hypot(r.x - z.x, r.z - z.z);
      if (z.kind === 'oil' && d < z.r && !r.air) {
        r.oiled = true;
      } else if (z.kind === 'pad' && d < PROPS.pad.radius + 1 && !r.air && r.y < 0.5) {
        beginAir();
        r.vy = PROPS.pad.launch;
        world.rings.spawn({ x: z.x, y: 0.3, z: z.z }, 0x63e6ff, 8, 0.4);
        gameAudio.boostOn();
        world.fovPunch(4);
      } else if (z.kind === 'pylon' && !z.dead && d < PROPS.pylon.zapRadius && r.y < 2) {
        r.zapT = (r.zapT || 0) + dt;
        if (r.zapT > 0.25) {
          r.zapT = 0;
          damagePlayer(PROPS.pylon.dps * 0.25, 'pylon');
          gameAudio.zap();
          world.sparks.burst({
            pos: { x: r.x, y: 2, z: r.z }, count: 8, color: 0xb266ff, speed: 10, life: 0.25, size: 1.6,
          });
        }
      }
    }
    animateZones(dt);

    /* ---- arena wall ---- */
    {
      const d = Math.hypot(r.x, r.z);
      if (d > ARENA.radius - 2.2) {
        const nx = r.x / d;
        const nz = r.z / d;
        r.x = nx * (ARENA.radius - 2.2);
        r.z = nz * (ARENA.radius - 2.2);
        const vin = Math.sin(r.heading) * nx + Math.cos(r.heading) * nz; // outward speed
        if (vin > 0 && Math.abs(r.speed) > 6) {
          gameAudio.impact(Math.abs(r.speed) > 22);
          world.addShake(clamp(Math.abs(r.speed) / 60, 0.1, 0.4));
          world.sparks.burst({
            pos: { x: r.x, y: 1.2, z: r.z }, count: 12, color: 0xffe9a0, speed: 10, life: 0.4, size: 1.7,
          });
          input.vibrate(12);
        }
        r.speed *= ARENA.wallBounce;
        // glance along the wall
        const tangent = Math.atan2(nz, -nx); // heading convention: atan2(dx, dz)
        const alt = Math.atan2(-nz, nx);
        r.heading = Math.abs(wrapAngle(tangent - r.heading)) < Math.abs(wrapAngle(alt - r.heading)) ? tangent : alt;
      }
    }

    /* ---- destructible props vs player (skip while flying overhead) ---- */
    for (const p of props) {
      if (p.dead) continue;
      const d = Math.hypot(p.x - r.x, p.z - r.z);
      if (d < p.r + TRUCK.radius * 0.8 && r.y < 2.2) {
        if (p.kind === 'pylon') {
          // solid pole: shove out
          pushOut(r, p, d, p.r + TRUCK.radius * 0.8);
          r.speed *= 0.75;
        } else if (Math.abs(r.speed) > 7 || r.air) {
          destroyProp(p, { by: 'player' });
          r.speed *= p.kind === 'car' ? 0.88 : 0.96;
        } else {
          pushOut(r, p, d, p.r + TRUCK.radius * 0.8);
        }
      }
    }

    /* ---- pickups ---- */
    for (let i = pickups.length - 1; i >= 0; i--) {
      const p = pickups[i];
      p.life -= dt;
      if (Math.hypot(p.x - r.x, p.z - r.z) < 3.2) {
        collectPickup(p);
        world.scene.remove(p.mesh);
        pickups.splice(i, 1);
      } else if (p.life <= 0) {
        world.scene.remove(p.mesh);
        pickups.splice(i, 1);
      }
    }
    r.starT = Math.max(0, r.starT - dt);

    /* ---- rivals ---- */
    if (run.spawnT > 0) {
      run.spawnT -= dt;
      if (run.spawnT <= 0 && !run.betweenRounds && !run.plan.boss) {
        const remaining = run.plan.quota - run.wrecksThisRound;
        if (remaining > 0 && rivals.length < Math.min(run.plan.concurrent, remaining)) spawnRival();
        if (remaining > rivals.length && rivals.length < run.plan.concurrent) run.spawnT = 1.2;
      }
    }

    for (let i = rivals.length - 1; i >= 0; i--) {
      const e = rivals[i];
      updateRival(e, dt, sim);
      collideTrucks(e, dt);
      syncTruckMesh(e, dt);
      // damage smoke
      if (e.hp / e.maxHp < 0.4 && Math.random() < 0.3) {
        world.sparks.burst({
          pos: { x: e.x, y: 2.6, z: e.z }, count: 1, color: 0x2c2c34, speed: 2.5, life: 0.8, size: 2.6, drag: 0.8,
        });
      }
      // near-miss: skim past a charging rival at speed
      const d = Math.hypot(e.x - r.x, e.z - r.z);
      const closing = Math.abs(r.speed) + e.speed;
      if (!e.nearCd && d < 5.6 && d > e.radius + TRUCK.radius * 0.8 && closing > 30 && e.state === 'charge') {
        e.nearCd = 2.2;
        const pts = addScore(SCORE.nearMiss, { style: true });
        callout(CALLOUTS.nearMiss, 'cool', pts);
        r.boost = Math.min(st.boostMax, r.boost + SCORE.nearMissBoost);
        gameAudio.nearMiss();
      }
      if (e.nearCd) e.nearCd = Math.max(0, e.nearCd - dt);
    }

    // rivals plow through destructibles too (no score — it's YOUR arena)
    for (const e of rivals) {
      for (const p of props) {
        if (p.dead || p.kind === 'pylon') continue;
        if (Math.hypot(p.x - e.x, p.z - e.z) < p.r + e.radius * 0.7 && e.speed > 8) {
          destroyProp(p, { by: 'rival' });
        }
      }
    }

    /* ---- boss ---- */
    if (boss) {
      updateBoss(boss, dt, sim);
      collideTrucks(boss, dt);
      syncTruckMesh(boss, dt);
      if (boss && boss.state === 'recover' && Math.random() < 0.35) {
        // glowing tell: the counter-attack window is OPEN
        world.sparks.burst({
          pos: { x: boss.x, y: 3.5, z: boss.z }, count: 2, color: 0xffe9a0, speed: 4, life: 0.4, size: 2.4,
        });
      }
      if (boss) {
        for (const p of props) {
          if (!p.dead && p.kind !== 'pylon' && Math.hypot(p.x - boss.x, p.z - boss.z) < p.r + boss.radius * 0.7) {
            destroyProp(p, { by: 'boss' });
          }
        }
      }
    }

    /* ---- rounds ---- */
    if (r.betweenRounds) {
      r.roundClearT -= dt;
      if (r.roundClearT <= 0) nextRound();
    }

    /* ---- timers & visuals ---- */
    r.inv = Math.max(0, r.inv - dt);
    if (r.wreckChainT > 0) {
      r.wreckChainT -= dt;
      if (r.wreckChainT <= 0) r.wreckChainN = 0;
    }
    if (r.comboT > 0) {
      r.comboT -= dt;
      if (r.comboT <= 0) r.mult = 1;
    }

    updateSquashes(dt);
    syncPlayerMesh(dt);
    const throttleVis = clamp(Math.abs(r.speed) / st.maxSpeed, 0, 1);
    gameAudio.setEngine(throttleVis, r.boosting);

    // camera follow
    world.follow.x = r.x;
    world.follow.y = r.y;
    world.follow.z = r.z;
    world.follow.heading = r.heading;
    world.follow.speed = Math.abs(r.speed);
    world.follow.air = r.air;
    world.follow.roll = r.roll * 0.5;

    hudSync();
  }

  function pushOut(r, p, d, minD) {
    if (d < 0.01) return;
    const nx = (r.x - p.x) / d;
    const nz = (r.z - p.z) / d;
    r.x = p.x + nx * minD;
    r.z = p.z + nz * minD;
  }

  /**
   * Ramp deck height under (x,z); also records launch alignment.
   * Ramps are ONE-WAY: when a heading is given (grounded driving), the deck
   * only carries a truck approaching from the low side — wrong-way and
   * sideways entries get no ride-up (blockWrongWayRamps() makes them solid).
   * With no heading (airborne landing query) the deck always catches you.
   */
  function groundHeightAt(x, z, heading = null) {
    let h = 0;
    for (const rp of ramps) {
      const dx = x - rp.x;
      const dz = z - rp.z;
      const cos = Math.cos(rp.rot);
      const sin = Math.sin(rp.rot);
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;
      if (Math.abs(lx) <= 3.9 && lz >= -3.2 && lz <= 3.2) {
        if (heading != null && run) {
          const fwd = run.speed < 0 ? heading + Math.PI : heading;
          if (Math.cos(fwd - rp.rot) < 0.25) continue; // wrong side — no ride
        }
        const hh = clamp(((lz + 3) / 6) * 3.7, 0, 3.7);
        if (hh > h) {
          h = hh;
          if (heading != null && run) {
            run.rampAlign = clamp(Math.cos(heading - rp.rot), 0.15, 1);
          }
        }
      }
    }
    return h;
  }

  /** Wrong-way ramp entries are solid: shove the truck back out. */
  function blockWrongWayRamps(r) {
    if (r.air || r.y > 0.4) return;
    for (const rp of ramps) {
      const dx = r.x - rp.x;
      const dz = r.z - rp.z;
      const cos = Math.cos(rp.rot);
      const sin = Math.sin(rp.rot);
      const lx = dx * cos - dz * sin;
      const lz = dx * sin + dz * cos;
      if (Math.abs(lx) > 3.9 || lz < -3.2 || lz > 3.2) continue;
      const fwd = r.speed < 0 ? r.heading + Math.PI : r.heading;
      if (Math.cos(fwd - rp.rot) >= 0.25) continue; // riding it legitimately
      const d = Math.hypot(dx, dz) || 0.01;
      pushOut(r, rp, d, 5.4);
      if (Math.abs(r.speed) > 12) {
        gameAudio.impact(false);
        world.addShake(0.15);
        world.sparks.burst({
          pos: { x: r.x, y: 0.8, z: r.z }, count: 8, color: 0xffe9a0, speed: 8, life: 0.35, size: 1.6,
        });
      }
      r.speed *= 0.45;
    }
  }

  /** Player ⇄ rival/boss collision with ram resolution. */
  function collideTrucks(e, dt) {
    const r = run;
    const d = Math.hypot(e.x - r.x, e.z - r.z);
    const minD = e.radius + TRUCK.radius;
    if (d >= minD || d < 0.01) return;
    // vertical separation: a truck sailing overhead only connects on a slam
    const dy = Math.abs((e.y || 0) - r.y);
    if (dy > 2.6 && !(r.slamming && r.vy < 0)) return;

    const nx = (e.x - r.x) / d; // player → other
    const nz = (e.z - r.z) / d;
    const pAlong = (Math.sin(r.heading) * nx + Math.cos(r.heading) * nz) * r.speed;
    const eAlong = (Math.sin(e.heading) * -nx + Math.cos(e.heading) * -nz) * e.speed;
    const impact = Math.max(0, pAlong) + Math.max(0, eAlong);

    // separate
    const overlap = minD - d;
    const totalMass = r.stats.mass + e.mass;
    r.x -= nx * overlap * (e.mass / totalMass);
    r.z -= nz * overlap * (e.mass / totalMass);
    e.x += nx * overlap * (r.stats.mass / totalMass);
    e.z += nz * overlap * (r.stats.mass / totalMass);

    if (impact < 6) { r.speed *= 0.96; return; }

    const playerAggressor = pAlong > eAlong + 3;
    const crunch = clamp(impact / 55, 0.2, 1);

    // landing on top of someone while slamming is an instant statement
    const slamHit = r.slamming && r.y > 0.5;

    if (playerAggressor || slamHit) {
      const boostMul = r.boosting ? 1.55 : 1;
      let dmg = (impact / 10) * (r.stats.ram / 10) * boostMul;
      if (slamHit) dmg += 60;
      if (e.kind === 'boss') {
        damageBoss(dmg);
        damagePlayer(impact * 0.16, 'boss');
      } else {
        e.hp -= dmg;
        e.stun = Math.max(e.stun, 0.5);
        e.state = 'retreat';
        e.t = RIVAL.retreatFor;
        damagePlayer(dmg * TRUCK.selfRam * 0.35, 'ram');
        if (e.hp <= 0) {
          wreckRival(e, { slam: slamHit });
        }
      }
      gameAudio.impact(crunch > 0.6);
      world.addShake(crunch * 0.5);
      world.lights.flash({ x: (r.x + e.x) / 2, y: 1.5, z: (r.z + e.z) / 2 }, 0xffce54, 3, 0.25);
      world.sparks.burst({
        pos: { x: (r.x + e.x) / 2, y: 1.4, z: (r.z + e.z) / 2 }, count: Math.round(10 + crunch * 16),
        color: 0xffd080, speed: 13, life: 0.5, size: 1.9, grav: 6,
      });
      input.vibrate(Math.round(10 + crunch * 25));
      r.speed *= 0.72;
      e.speed *= 0.5;
    } else {
      // they hit us
      if (e.hitCd <= 0) {
        e.hitCd = 0.8;
        const dmg = (impact / 10) * ((e.kind === 'boss' ? BOSS.ram : RIVAL.ram) / 10);
        damagePlayer(dmg, e.kind);
        if (e.kind !== 'boss') { e.hp -= dmg * 0.4; if (e.hp <= 0) { wreckRival(e); return; } }
      }
      gameAudio.impact(crunch > 0.6);
      world.sparks.burst({
        pos: { x: (r.x + e.x) / 2, y: 1.4, z: (r.z + e.z) / 2 }, count: 10,
        color: 0xff9060, speed: 11, life: 0.45, size: 1.8, grav: 6,
      });
      r.speed *= 0.6;
      e.speed *= 0.7;
    }
  }

  function collectPickup(p) {
    gameAudio.pickup();
    input.vibrate(15);
    if (p.kind === 'wrench') {
      run.hp = Math.min(run.stats.maxHp, run.hp + 25);
      ui.toast('Hull patched +25.', { duration: 1400 });
    } else if (p.kind === 'nitro') {
      run.boost = run.stats.boostMax;
      ui.toast('Boost tank filled.', { duration: 1400 });
    } else {
      run.starT = 8;
      ui.toast('×2 score — 8 seconds. GO.', { duration: 1600 });
      world.crowdFlash(6);
    }
  }

  /* ---- mesh sync -------------------------------------------------------- */

  function syncPlayerMesh(dt) {
    const r = run;
    playerMesh.position.set(r.x, r.y, r.z);
    playerMesh.rotation.y = r.heading;
    const refs = playerMesh.userData.refs;
    refs.body.rotation.x = r.air ? -wrapAngle(r.pitch) : -r.pitch;
    refs.body.rotation.z = r.roll;
    r.wheelSpin += (r.speed / 1.05) * dt;
    for (const w of refs.wheels) w.rotation.x = r.wheelSpin;
    for (const f of refs.flames) {
      f.visible = r.boosting;
      if (r.boosting) f.scale.setScalar(0.8 + Math.random() * 0.5);
    }
    playerMesh.visible = r.inv <= 0 || Math.sin(elapsed * 28) > -0.3;
  }

  function syncTruckMesh(e, dt) {
    if (!e.mesh) return;
    e.mesh.position.set(e.x, e.y, e.z);
    e.mesh.rotation.y = e.heading;
    const refs = e.mesh.userData.refs;
    for (const w of refs.wheels) w.rotation.x = e.wheelSpin;
    if (e.kind === 'boss' && e.state === 'windup') {
      // shudder during the slam telegraph
      e.mesh.position.x += (Math.random() - 0.5) * 0.3;
      e.mesh.position.z += (Math.random() - 0.5) * 0.3;
    }
  }

  /* ---- car squash animation (crushed cars flatten over 0.3s) -------------- */
  function updateSquashes(dt) {
    for (const p of props) {
      if (p.kind === 'car' && p.squashT > 0 && p.mesh) {
        p.squashT = Math.min(0.3, p.squashT + dt);
        const k = p.squashT / 0.3;
        p.mesh.scale.y = 1 - k * 0.72;
        p.mesh.scale.x = 1 + k * 0.18;
        p.mesh.scale.z = 1 + k * 0.12;
      }
    }
  }

  /* ========================================================================
   * END OF RUN / PERSISTENCE / LEADERBOARD
   * ====================================================================== */

  function endRun(source) {
    run.over = true;
    bigExplosion(run.x, run.y, run.z, 0xffa53d, true);
    playerMesh.visible = false;
    gameAudio.stopEngine();
    gameAudio.intensity = 0;
    slowmo(0.9);

    profile.scrap += run.scrapRun;
    profile.lifetimeScrap += run.scrapRun;
    if (profile.lifetimeScrap >= 2000) unlockAch('scrap_2k');

    const isBest = run.score > profile.best;
    if (isBest) profile.best = run.score;
    profile.bestRound = Math.max(profile.bestRound, run.round);
    profile.runs.push({ score: run.score, round: run.round, mode: run.modeId, date: Date.now() });
    profile.runs.sort((a, b) => b.score - a.score);
    profile.runs = profile.runs.slice(0, 5);

    if (run.modeId === 'daily') {
      unlockAch('daily_run');
      const today = ctx.daily.label;
      if (!profile.daily || profile.daily.date !== today || run.score > profile.daily.score) {
        profile.daily = { date: today, score: run.score };
      }
    }
    saveProfile();

    if (isBest && profile.runs.length > 1) {
      callout(CALLOUTS.pb, 'gold');
      world.celebration(8);
      gameAudio.fanfare();
      gameAudio.swell(true);
    }

    mode = 'gameover';
    setTimeout(() => {
      if (destroyed || mode !== 'gameover') return;
      showGameOver(isBest);
    }, 1300);
  }

  function leaderboardDom(highlightScore) {
    const board = rivalBoard(profile.best).map((r) => ({ cs: r.callsign, score: r.score, me: false }));
    for (const pr of profile.runs) {
      board.push({ cs: 'TITAN-ONE', score: pr.score, me: true });
    }
    board.sort((a, b) => b.score - a.score);
    const ol = document.createElement('ol');
    ol.className = 'tt-lb';
    board.slice(0, 10).forEach((r, i) => {
      const li = document.createElement('li');
      if (r.me) li.classList.add('me');
      if (r.me && r.score === highlightScore) li.style.background = 'rgba(255,206,84,0.07)';
      li.innerHTML = `<span class="rank">${String(i + 1).padStart(2, '0')}</span>
        <span class="cs">${r.cs}</span><span class="sc">${fmt(r.score)}</span>`;
      ol.appendChild(li);
    });
    return ol;
  }

  /** The rival who finished just above you gets one line of trash talk. */
  function tauntDom(score) {
    const above = rivalBoard(profile.best)
      .filter((r) => r.score > score)
      .sort((a, b) => a.score - b.score)[0];
    if (!above) return null;
    const div = document.createElement('div');
    div.className = 'tt-taunt';
    div.textContent = `${above.callsign}: “${above.taunt}”`;
    return div;
  }

  function showGameOver(isBest) {
    audio.duck(true);
    const body = document.createElement('div');
    body.appendChild(leaderboardDom(run.score));
    const taunt = isBest ? null : tauntDom(run.score);
    if (taunt) body.appendChild(taunt);

    openOverlay = ui.gameOverPanel({
      headline: isBest ? 'NEW PERSONAL BEST' : 'TRUCK TOTALED',
      subline: isBest ? 'The crowd will remember this one.' : run.modeLabel,
      stats: [
        { label: 'Score', value: fmt(run.score), highlight: isBest },
        { label: 'Round', value: run.round },
        { label: 'Wrecks', value: run.wrecks },
        { label: 'Style', value: fmt(run.styleScore) },
        { label: 'Scrap', value: `◆ ${fmt(run.scrapRun)}` },
      ],
      body,
      primary: {
        label: 'Retry',
        cb: () => { openOverlay = null; audio.duck(false); startRun(run.modeId); },
      },
      secondary: {
        label: 'Garage',
        cb: () => { openOverlay = null; audio.duck(false); enterGarage(); },
      },
      onQuit: () => { openOverlay = null; audio.duck(false); ctx.exit(); },
    });
  }

  /* ========================================================================
   * PAUSE
   * ====================================================================== */

  function openPause() {
    if (mode !== 'playing') return;
    mode = 'paused';
    audio.duck(true);
    gameAudio.setEngine(0, false);
    showPauseMenu();
  }

  function showPauseMenu() {
    openOverlay = ui.pauseMenu({
      title: 'Paused',
      subtitle: `${run.modeLabel} · ROUND ${run.round} · ${fmt(run.score)}`,
      onResume: () => { openOverlay = null; audio.duck(false); lastT = performance.now(); mode = 'playing'; },
      onRestart: () => { openOverlay = null; audio.duck(false); startRun(run.modeId); },
      onQuit: () => { openOverlay = null; audio.duck(false); ctx.exit(); },
      extraButtons: input.hasTouch()
        ? [{
            label: 'Adjust Controls',
            cb: () => {
              openOverlay = null;
              input.enterLayoutEdit(() => showPauseMenu());
            },
          }]
        : [],
    });
  }

  /* ========================================================================
   * GARAGE
   * ====================================================================== */

  function truckUnlocked(t) {
    return t.unlock.type === 'default' || hasAch(t.unlock.id);
  }

  function enterGarage() {
    mode = 'garage';
    clearField();
    gameAudio.stopEngine();
    if (!gameAudio.musicOn) gameAudio.startMusic();
    gameAudio.startCrowd();
    gameAudio.intensity = 0;
    if (hud) hud.root.style.display = 'none';

    // showcase venue + truck
    world.buildArena(arenaForRound(1));
    if (playerMesh) world.scene.remove(playerMesh);
    playerMesh = assets.buildPlayer(profile.truck);
    world.scene.add(playerMesh);

    if (garageEl) garageEl.remove();
    garageEl = document.createElement('div');
    garageEl.className = 'tt-garage';
    container.appendChild(garageEl);
    renderGarage();
  }

  function renderGarage() {
    const st = truckStats(profile.truck, profile.lvls);
    const truck = TRUCKS.find((t) => t.id === profile.truck);
    const champUnlocked = hasAch('boss_1');
    const selMode = garageEl.dataset.mode || 'standard';
    const dailyMod = dailyModFor(ctx.daily.seed);
    const dailyDone = profile.daily && profile.daily.date === ctx.daily.label;

    const statBar = (label, v) =>
      `<div class="tt-statrow"><span>${label}</span><div class="tt-statbar"><i style="width:${Math.round(clamp(v, 0, 1) * 100)}%"></i></div></div>`;

    garageEl.innerHTML = `
      <div class="tt-garage-head">
        <h1>GARAGE — TITAN CIRCUIT</h1>
        <span class="tt-bank">◆ ${fmt(profile.scrap)} SCRAP</span>
      </div>
      <div class="tt-cols">
        <div class="tt-panel" data-p="truck">
          <h3>YOUR MACHINE</h3>
          <div class="tt-truckname">${truck.name}</div>
          <div class="tt-truckrole">${truck.role.toUpperCase()}</div>
          <div class="tt-truckdesc">${truck.desc}</div>
          ${statBar('SPEED', st.maxSpeed / 42)}
          ${statBar('ARMOR', st.maxHp / 200)}
          ${statBar('RAM', st.ram / 65)}
          ${statBar('BOOST', st.boostMax / 190)}
          <div class="tt-trucknav">
            <button data-nav="-1" aria-label="Previous truck">‹</button>
            <span class="tt-locked" data-lockmsg></span>
            <button data-nav="1" aria-label="Next truck">›</button>
          </div>
        </div>
        <div class="tt-panel" data-p="upgrades"><h3>WORKSHOP — PERSISTENT UPGRADES</h3></div>
        <div class="tt-panel">
          <h3>CIRCUIT STANDINGS</h3>
          <div data-p="board"></div>
          <div class="tt-daily">
            <h4>DAILY — ${ctx.daily.label.toUpperCase()} · ${dailyMod.label}</h4>
            <p>${dailyMod.desc}</p>
            <div class="best">${dailyDone ? `TODAY'S BEST — ${fmt(profile.daily.score)}` : 'NOT YET DRIVEN TODAY'}</div>
          </div>
          <div class="tt-modes">
            <button class="tt-modebtn ${selMode === 'standard' ? 'sel' : ''}" data-mode="standard">STANDARD</button>
            <button class="tt-modebtn champ ${selMode === 'championship' ? 'sel' : ''}" data-mode="championship"
              ${champUnlocked ? '' : 'disabled title="Wreck the MegaTitan to unlock"'}>CHAMPIONSHIP</button>
            <button class="tt-modebtn ${selMode === 'daily' ? 'sel' : ''}" data-mode="daily">DAILY</button>
          </div>
          <button class="tt-launch">START ENGINE</button>
        </div>
      </div>
      <div class="tt-garage-foot">WASD / ARROWS — DRIVE · SPACE — BOOST · SHIFT/K — DRIFT (GROUND) / SLAM (AIR) · ESC — PAUSE</div>`;

    /* upgrades panel */
    const upPanel = garageEl.querySelector('[data-p="upgrades"]');
    for (const up of UPGRADES) {
      const lvl = profile.lvls[up.key] || 0;
      const maxed = lvl >= up.costs.length;
      const cost = maxed ? 0 : up.costs[lvl];
      const row = document.createElement('div');
      row.className = 'tt-uprow';
      row.innerHTML = `
        <div class="tt-upinfo">
          <div class="tt-upname">${up.name}</div>
          <div class="tt-updesc">${up.desc}</div>
          <div class="tt-pips">${up.costs.map((_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</div>
        </div>
        <button class="tt-buy ${maxed ? 'maxed' : ''}" ${maxed || profile.scrap < cost ? 'disabled' : ''}>
          ${maxed ? 'MAX' : `◆ ${fmt(cost)}`}</button>`;
      if (!maxed) {
        row.querySelector('.tt-buy').addEventListener('click', () => {
          if (profile.scrap < cost) return;
          profile.scrap -= cost;
          profile.lvls[up.key] = lvl + 1;
          saveProfile();
          audio.confirm();
          renderGarage();
        });
      }
      upPanel.appendChild(row);
    }

    /* leaderboard */
    garageEl.querySelector('[data-p="board"]').appendChild(leaderboardDom(-1));

    /* truck carousel */
    const lockMsg = garageEl.querySelector('[data-lockmsg]');
    if (!truckUnlocked(truck)) lockMsg.textContent = `LOCKED — ${truck.unlock.hint.toUpperCase()}`;
    garageEl.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dir = Number(btn.dataset.nav);
        const i = TRUCKS.findIndex((t) => t.id === profile.truck);
        const next = TRUCKS[(i + dir + TRUCKS.length) % TRUCKS.length];
        profile.truck = next.id;
        audio.click();
        saveProfile();
        world.scene.remove(playerMesh);
        playerMesh = assets.buildPlayer(next.id);
        world.scene.add(playerMesh);
        renderGarage();
      });
    });

    /* modes + launch */
    garageEl.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        garageEl.dataset.mode = btn.dataset.mode;
        audio.click();
        renderGarage();
      });
    });
    garageEl.querySelector('.tt-launch').addEventListener('click', () => {
      const chosen = TRUCKS.find((t) => t.id === profile.truck);
      if (!truckUnlocked(chosen)) {
        ui.toast(`${chosen.name} is locked — ${chosen.unlock.hint}.`);
        return;
      }
      audio.confirm();
      startRun(garageEl.dataset.mode || 'standard');
    });
  }

  /* ========================================================================
   * GAME INTERFACE
   * ====================================================================== */

  return {
    async init(el) {
      container = el;

      styleEl = document.createElement('style');
      styleEl.textContent = GAME_CSS;
      container.appendChild(styleEl);

      world = new World(container, ctx.quality);
      assets = createAssets();
      input = new ctx.InputClass();
      input.attachTouch(container, {
        stick: true,
        buttons: [
          { action: 'fire', label: 'BOOST' },
          { action: 'alt', label: 'DRIFT' },
        ],
      });

      buildHud();
      hud.root.style.display = 'none';
      enterGarage();

      // Debug handle for console inspection (harmless in production; the
      // astro world exposes an equivalent). Removed in destroy().
      window.__titanDebug = {
        get mode() { return mode; },
        get run() { return run; },
        get boss() { return boss; },
        get rivals() { return rivals; },
        get props() { return props.concat(ramps, zones); },
        get world() { return world; },
        addScore: (n, o) => addScore(n, o),
        wreckOne: () => { if (rivals[0]) wreckRival(rivals[0]); },
        damageBoss: (n) => damageBoss(n),
      };

      lastT = performance.now();
      raf = requestAnimationFrame(loop);
    },

    pause() {
      // shell-driven pause (e.g. tab hidden) — same as user pause
      if (mode === 'playing') openPause();
    },

    resume() {
      /* resume happens through the pause overlay */
    },

    async destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      delete window.__titanDebug;

      if (openOverlay) { openOverlay.close(); openOverlay = null; }
      gameAudio.stopEngine();
      gameAudio.stopCrowd();
      gameAudio.stopMusic();
      audio.duck(false);

      saveProfile();

      input.dispose();
      clearField();
      if (playerMesh) world.scene.remove(playerMesh);
      playerMesh = null;

      assets.dispose();
      world.dispose();

      if (hud) hud.root.remove();
      if (garageEl) garageEl.remove();
      if (styleEl) styleEl.remove();
      hud = null;
      garageEl = null;
      container = null;
    },
  };
}
