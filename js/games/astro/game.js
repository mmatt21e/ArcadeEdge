/* ============================================================================
 * Astro Blaster Elite — game.js (module entry)
 * ----------------------------------------------------------------------------
 * The orchestrator. Implements the Arcade Edge game interface:
 *   default export: createGame(ctx) → { init, pause, resume, destroy }
 *
 * Owns: the run state machine (hangar → playing → paused → game over), the
 * fixed-order frame loop, collisions & scoring, the hangar (upgrades, hulls,
 * leaderboard, daily challenge, Elite mode), the DOM HUD, synthesized game
 * audio (engine, music, sfx), persistence, and complete teardown.
 * ========================================================================== */

/* global THREE */

import {
  ACHIEVEMENTS, BOSS, BOSS_EVERY, COMBO, ENEMIES, FIELD, HULLS, PICKUPS,
  PLAYER, UPGRADES, WEAPON, dailyModFor, difficultyFor, makeWave, rivalBoard, shipStats,
} from './data.js';
import { World } from './world.js';
import {
  bossDamageMul, createAssets, createBossState, createEnemyState, updateBoss, updateEnemy,
} from './entities.js';

/* ---- tiny local helpers (kept here to avoid cross-imports) ---------------- */

const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const fmt = (n) => Math.floor(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');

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
 * `ab-` prefixed so nothing collides with the shell.
 * ======================================================================== */

const GAME_CSS = `
.ab-hud{position:absolute;inset:0;z-index:20;pointer-events:none;font-weight:300;
  color:#e8edf6;text-shadow:0 1px 8px rgba(0,0,0,.6)}
.ab-vignette{position:absolute;inset:0;background:radial-gradient(ellipse at 50% 46%,
  transparent 52%,rgba(0,0,10,.42) 100%)}
.ab-flash{position:absolute;inset:0;background:#bfe9ff;opacity:0;transition:opacity .09s ease}
.ab-hit{position:absolute;inset:0;background:radial-gradient(ellipse at 50% 50%,
  transparent 40%,rgba(255,40,60,.35) 100%);opacity:0;transition:opacity .12s ease}
.ab-topleft{position:absolute;top:calc(12px + env(safe-area-inset-top,0px));
  left:calc(16px + env(safe-area-inset-left,0px))}
.ab-score{font-size:26px;letter-spacing:.08em}
.ab-mult{font-size:12px;letter-spacing:.2em;color:#8fe4ff;margin-top:2px}
.ab-alloy{font-size:11px;letter-spacing:.14em;color:#ffc457;margin-top:6px}
.ab-power{display:flex;align-items:center;gap:7px;margin-top:7px}
.ab-power span{font-size:8.5px;letter-spacing:.26em;color:#8b94a8}
.ab-powpips{display:flex;gap:4px}
.ab-powpips i{width:13px;height:5px;border-radius:2px;background:#1c2a3e;
  box-shadow:inset 0 0 0 1px rgba(99,230,255,.25);transform:skewX(-14deg)}
.ab-powpips i.on{background:linear-gradient(90deg,#63e6ff,#9fd9ff);
  box-shadow:0 0 8px rgba(99,230,255,.55)}
.ab-topcenter{position:absolute;top:calc(12px + env(safe-area-inset-top,0px));left:50%;
  transform:translateX(-50%);text-align:center}
.ab-wave{font-size:12px;letter-spacing:.3em;color:#8b94a8}
.ab-mode{font-size:9.5px;letter-spacing:.3em;color:#c9a6ff;margin-top:3px}
.ab-bossbar{width:min(420px,56vw);height:5px;margin-top:8px;border:1px solid rgba(255,92,106,.4);
  border-radius:4px;overflow:hidden;display:none}
.ab-bossbar i{display:block;height:100%;background:linear-gradient(90deg,#ff5c6a,#c44dff);
  width:100%;transition:width .18s ease}
.ab-bossname{font-size:9px;letter-spacing:.34em;color:#ff8a95;margin-top:5px;display:none}
.ab-bottomleft{position:absolute;bottom:calc(16px + env(safe-area-inset-bottom,0px));
  left:calc(16px + env(safe-area-inset-left,0px));display:flex;align-items:center;gap:10px}
.ab-hp{display:flex;gap:5px}
.ab-hp i{width:20px;height:9px;border-radius:2px;background:#2a3550;
  box-shadow:inset 0 0 0 1px rgba(140,180,230,.25);transform:skewX(-14deg)}
.ab-hp i.on{background:linear-gradient(180deg,#7ae8ff,#2e9dc9);box-shadow:0 0 10px rgba(90,210,255,.5)}
.ab-shield{font-size:10px;letter-spacing:.2em;color:#57c8ff;display:none}
.ab-bottomright{position:absolute;bottom:calc(120px + env(safe-area-inset-bottom,0px));
  right:calc(18px + env(safe-area-inset-right,0px));display:flex;flex-direction:column;
  align-items:flex-end;gap:6px}
@media (pointer:fine){.ab-bottomright{bottom:calc(16px + env(safe-area-inset-bottom,0px))}}
.ab-nova{display:flex;gap:6px}
.ab-nova i{width:11px;height:11px;border-radius:50%;background:#241c3a;
  box-shadow:inset 0 0 0 1px rgba(190,140,255,.35)}
.ab-nova i.on{background:radial-gradient(circle at 35% 30%,#e6d4ff,#9b5cff);
  box-shadow:0 0 12px rgba(178,102,255,.65)}
.ab-novalabel{font-size:8.5px;letter-spacing:.3em;color:#8b94a8}
.ab-banner{position:absolute;top:34%;left:0;right:0;text-align:center;opacity:0;
  transition:opacity .4s ease;pointer-events:none}
.ab-banner h2{font-size:clamp(24px,5vw,40px);font-weight:200;letter-spacing:.5em;text-indent:.5em}
.ab-banner p{margin-top:8px;font-size:11px;letter-spacing:.3em;color:#8b94a8}
.ab-banner.show{opacity:1}
.ab-banner.danger h2{color:#ff8a95}
.ab-esc{position:absolute;bottom:calc(14px + env(safe-area-inset-bottom,0px));right:16px;
  font-size:9.5px;letter-spacing:.2em;color:#565e70}
@media (pointer:coarse){.ab-esc{display:none}}

/* ---- hangar ---- */
.ab-hangar{position:absolute;inset:0;z-index:25;display:flex;flex-direction:column;
  overflow-y:auto;overflow-x:hidden;padding:calc(14px + env(safe-area-inset-top,0px)) 18px
  calc(20px + env(safe-area-inset-bottom,0px));background:linear-gradient(180deg,
  rgba(5,7,13,.86),rgba(5,7,13,.7) 30%,rgba(5,7,13,.88));backdrop-filter:blur(3px);
  -webkit-backdrop-filter:blur(3px);color:#e8edf6;font-weight:300}
.ab-hangar-head{display:flex;align-items:baseline;justify-content:space-between;
  flex-wrap:wrap;gap:8px;max-width:1060px;margin:0 auto;width:100%}
.ab-hangar-head h1{font-size:17px;font-weight:200;letter-spacing:.34em}
.ab-hangar-head .ab-bank{font-size:12px;letter-spacing:.16em;color:#ffc457}
.ab-cols{display:grid;grid-template-columns:1fr;gap:16px;max-width:1060px;margin:14px auto 0;width:100%}
@media (min-width:900px){.ab-cols{grid-template-columns:1.1fr 1.2fr .9fr}}
.ab-panel{border:1px solid rgba(140,160,200,.14);border-radius:14px;
  background:rgba(11,15,26,.72);padding:16px}
.ab-panel h3{font-size:10.5px;font-weight:400;letter-spacing:.3em;color:#8b94a8;margin-bottom:12px}
.ab-shipname{font-size:18px;font-weight:300;letter-spacing:.12em}
.ab-shiprole{font-size:10px;letter-spacing:.24em;color:#8fe4ff;margin-top:3px}
.ab-shipdesc{font-size:12px;color:#8b94a8;line-height:1.55;margin-top:8px;min-height:3em}
.ab-shipnav{display:flex;align-items:center;justify-content:space-between;margin-top:12px}
.ab-shipnav button{pointer-events:auto;width:38px;height:38px;border-radius:50%;
  border:1px solid rgba(140,160,200,.2);color:#8b94a8;font-size:15px;background:rgba(22,30,50,.5);
  cursor:pointer;transition:color .15s,border-color .15s}
.ab-shipnav button:hover{color:#fff;border-color:rgba(140,190,255,.45)}
.ab-locked{font-size:10.5px;letter-spacing:.18em;color:#ff8a95}
.ab-statrow{display:flex;align-items:center;gap:10px;margin-top:7px}
.ab-statrow span{font-size:9px;letter-spacing:.2em;color:#565e70;width:58px;flex:none}
.ab-statbar{flex:1;height:4px;border-radius:3px;background:#1a2236;overflow:hidden}
.ab-statbar i{display:block;height:100%;background:linear-gradient(90deg,#3fd9ff,#b266ff)}
.ab-uprow{display:flex;align-items:center;gap:10px;padding:9px 0;
  border-bottom:1px solid rgba(140,160,200,.08)}
.ab-uprow:last-child{border-bottom:none}
.ab-upinfo{flex:1;min-width:0}
.ab-upname{font-size:12.5px;letter-spacing:.08em}
.ab-updesc{font-size:10.5px;color:#565e70;margin-top:2px}
.ab-pips{display:flex;gap:3px;margin-top:5px}
.ab-pips i{width:14px;height:4px;border-radius:2px;background:#1a2236}
.ab-pips i.on{background:#3fd9ff;box-shadow:0 0 6px rgba(63,217,255,.5)}
.ab-buy{pointer-events:auto;flex:none;padding:8px 12px;border-radius:8px;cursor:pointer;
  border:1px solid rgba(255,196,87,.35);color:#ffc457;font-size:10.5px;letter-spacing:.1em;
  background:rgba(60,44,16,.25);transition:background .15s,border-color .15s}
.ab-buy:hover:not(:disabled){background:rgba(90,66,24,.4);border-color:rgba(255,196,87,.6)}
.ab-buy:disabled{opacity:.38;cursor:default}
.ab-buy.maxed{border-color:rgba(63,217,255,.3);color:#3fd9ff}
.ab-lb{list-style:none;margin:0;padding:0}
.ab-lb li{display:flex;align-items:baseline;gap:8px;padding:5.5px 0;font-size:12px;
  border-bottom:1px solid rgba(140,160,200,.07)}
.ab-lb .rank{width:18px;color:#565e70;font-size:10px}
.ab-lb .cs{flex:1;letter-spacing:.1em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ab-lb .sc{color:#8b94a8}
.ab-lb li.me .cs,.ab-lb li.me .sc{color:#8fe4ff}
.ab-lb li.me .cs::after{content:" — YOU";font-size:9px;color:#3fd9ff}
.ab-daily{margin-top:12px;padding:12px;border-radius:10px;border:1px solid rgba(201,166,255,.22);
  background:rgba(40,28,70,.25)}
.ab-daily h4{font-size:10px;letter-spacing:.26em;color:#c9a6ff}
.ab-daily p{font-size:10.5px;color:#8b94a8;line-height:1.5;margin-top:5px}
.ab-daily .best{font-size:10px;letter-spacing:.12em;color:#8fe4ff;margin-top:6px}
.ab-modes{display:flex;gap:8px;margin-top:12px}
.ab-modebtn{pointer-events:auto;flex:1;padding:10px;border-radius:9px;cursor:pointer;
  border:1px solid rgba(140,160,200,.16);background:rgba(22,30,50,.4);color:#8b94a8;
  font-size:10.5px;letter-spacing:.2em;transition:all .15s}
.ab-modebtn.sel{border-color:rgba(99,230,255,.5);color:#8fe4ff;background:rgba(30,60,84,.4)}
.ab-modebtn.elite.sel{border-color:rgba(201,166,255,.6);color:#c9a6ff;background:rgba(52,36,90,.45)}
.ab-modebtn:disabled{opacity:.35;cursor:default}
.ab-launch{pointer-events:auto;margin-top:14px;width:100%;padding:15px;border-radius:11px;
  cursor:pointer;border:none;font-size:14px;letter-spacing:.3em;color:#04121a;font-weight:400;
  background:linear-gradient(120deg,#63e6ff,#9f7bff);
  box-shadow:0 8px 28px rgba(99,230,255,.3);transition:transform .14s,box-shadow .14s}
.ab-launch:hover{transform:translateY(-2px);box-shadow:0 12px 36px rgba(99,230,255,.45)}
.ab-hangar-foot{max-width:1060px;margin:12px auto 0;width:100%;text-align:center;
  font-size:9.5px;letter-spacing:.2em;color:#565e70}
`;

/* ==========================================================================
 * createGame
 * ======================================================================== */

export default function createGame(ctx) {
  const { audio, store, ui } = ctx;

  /* ---- persistent profile ---- */
  const profile = {
    alloy: store.get('alloy', 0),
    lifetimeAlloy: store.get('lifetimeAlloy', 0),
    lvls: store.get('upgrades', {}),
    hull: store.get('hull', 'vanguard'),
    best: store.get('best.score', 0),
    bestWave: store.get('best.wave', 0),
    runs: store.get('runs', []), // personal top runs [{score,wave,mode,date}]
    daily: store.get('daily', null), // {date,score}
  };
  const saveProfile = () => {
    store.set('alloy', profile.alloy);
    store.set('lifetimeAlloy', profile.lifetimeAlloy);
    store.set('upgrades', profile.lvls);
    store.set('hull', profile.hull);
    store.set('best.score', profile.best);
    store.set('best.wave', profile.bestWave);
    store.set('runs', profile.runs);
    store.set('daily', profile.daily);
  };
  const hasAch = (id) => !!store.get(`ach.${id}`, false);
  function unlockAch(id) {
    if (hasAch(id)) return;
    store.set(`ach.${id}`, true);
    const a = ACHIEVEMENTS.find((x) => x.id === id);
    if (a) ui.toast(`${a.label} — ${a.desc}`, { icon: '◆', duration: 4200 });
  }

  /* ---- module-lifetime objects ---- */
  let container = null;
  let world = null;
  let assets = null;
  let input = null;
  let styleEl = null;
  let hud = null; // {root, refs}
  let hangarEl = null;
  let raf = 0;
  let lastT = 0;
  let elapsed = 0;
  let mode = 'hangar'; // hangar | playing | paused | gameover
  let openOverlay = null;
  let destroyed = false;

  /* ---- run state (rebuilt every launch) ---- */
  let run = null;
  let playerMesh = null;
  const bolts = []; // player bolts {mesh,x,y,vx,vy}
  const ebolts = []; // enemy bolts {mesh,x,y,vx,vy,grazed}
  const enemies = [];
  const pickups = []; // {mesh,kind,x,y,vy,value,life}
  let boss = null;
  const boltPool = { player: [], enemy: new Map() };

  /* ========================================================================
   * AUDIO — engine loop, music scheduler, one-shot sfx (all via ctx.audio)
   * ====================================================================== */

  const gameAudio = {
    engine: null,
    musicTimer: 0,
    musicOn: false,
    beat: 0,
    intensity: 0, // 0 normal, 1 boss

    startEngine() {
      const c = audio.ensure();
      if (!c || this.engine) return;
      const osc = c.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = 42;
      const sub = c.createOscillator();
      sub.type = 'triangle';
      sub.frequency.value = 21;
      const filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 700;
      const gain = c.createGain();
      gain.gain.value = 0.0001;
      osc.connect(filter);
      sub.connect(filter);
      filter.connect(gain);
      gain.connect(audio.buses.sfx);
      osc.start();
      sub.start();
      gain.gain.setTargetAtTime(0.045, c.currentTime, 0.4);
      this.engine = { osc, sub, filter, gain };
    },
    setEngine(throttle) {
      if (!this.engine || !audio.ctx) return;
      const t = audio.ctx.currentTime;
      this.engine.osc.frequency.setTargetAtTime(40 + throttle * 34, t, 0.08);
      this.engine.sub.frequency.setTargetAtTime(20 + throttle * 16, t, 0.08);
      this.engine.filter.frequency.setTargetAtTime(500 + throttle * 2100, t, 0.1);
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
      const beatLen = this.intensity > 0.5 ? 0.42 : 0.6;
      if (c && !audio.muted) {
        const t0 = c.currentTime + 0.06;
        const b = this.beat++;
        // bass pulse: Am pattern, darker under boss
        const notes = this.intensity > 0.5 ? [55, 55, 58.27, 55] : [55, 0, 65.41, 49];
        const f = notes[b % 4];
        if (f > 0) this._pluck(c, f, t0, beatLen * 0.9, 0.16);
        if (b % 8 === 0) this._pad(c, [110, 130.81, 164.81], t0, beatLen * 8);
        if (this.intensity > 0.5 && b % 2 === 1) this._pluck(c, 116.54, t0, 0.2, 0.05);
      }
      this.musicTimer = setTimeout(() => this._schedule(), beatLen * 1000);
    },
    _pluck(c, freq, t0, dur, vol) {
      const o = c.createOscillator();
      o.type = 'triangle';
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
    _pad(c, freqs, t0, dur) {
      for (const f of freqs) {
        const o = c.createOscillator();
        o.type = 'sine';
        o.frequency.value = f;
        o.detune.value = (Math.random() - 0.5) * 10;
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(0.035, t0 + dur * 0.3);
        g.gain.linearRampToValueAtTime(0.0001, t0 + dur);
        o.connect(g);
        g.connect(audio.buses.music);
        o.start(t0);
        o.stop(t0 + dur + 0.1);
        o.onended = () => { o.disconnect(); g.disconnect(); };
      }
    },

    /* one-shots */
    shoot() { audio.sfx({ type: 'square', freq: 920, freqEnd: 1500, dur: 0.06, vol: 0.08, filterFreq: 2600 }); },
    hitEnemy() { audio.sfx({ type: 'triangle', freq: 320, freqEnd: 180, dur: 0.06, vol: 0.1 }); },
    explode(big) {
      audio.sfx({ noise: true, dur: big ? 0.7 : 0.32, vol: big ? 0.5 : 0.3, filterFreq: big ? 900 : 1600 });
      audio.sfx({ type: 'sine', freq: big ? 90 : 140, freqEnd: 34, dur: big ? 0.6 : 0.3, vol: big ? 0.5 : 0.32 });
    },
    playerHit() {
      audio.sfx({ noise: true, dur: 0.4, vol: 0.5, filterFreq: 1100 });
      audio.sfx({ type: 'sawtooth', freq: 300, freqEnd: 60, dur: 0.45, vol: 0.35 });
    },
    nova() {
      audio.sfx({ type: 'sawtooth', freq: 70, freqEnd: 900, dur: 0.5, vol: 0.4, filterFreq: 1800 });
      audio.sfx({ noise: true, dur: 0.9, vol: 0.4, filterFreq: 2400 });
    },
    pickup() { audio.sfx({ type: 'sine', freq: 660, freqEnd: 1320, dur: 0.14, vol: 0.2 }); },
    alloy() { audio.sfx({ type: 'sine', freq: 1180, freqEnd: 1560, dur: 0.07, vol: 0.1 }); },
    graze() { audio.sfx({ type: 'sine', freq: 2200, freqEnd: 2600, dur: 0.04, vol: 0.05 }); },
    klaxon() {
      audio.sfx({ type: 'sawtooth', freq: 220, freqEnd: 160, dur: 0.5, vol: 0.22, filterFreq: 1200 });
      audio.sfx({ type: 'sawtooth', freq: 220, freqEnd: 160, dur: 0.5, vol: 0.22, filterFreq: 1200, delay: 0.65 });
    },
    coreOpen() { audio.sfx({ type: 'sine', freq: 523, freqEnd: 1046, dur: 0.4, vol: 0.2 }); },
    telegraph() { audio.sfx({ type: 'square', freq: 180, freqEnd: 140, dur: 0.22, vol: 0.16, filterFreq: 900 }); },
    waveBanner() { audio.sfx({ type: 'sine', freq: 392, freqEnd: 587, dur: 0.3, vol: 0.16 }); },
  };

  /* ========================================================================
   * HUD
   * ====================================================================== */

  function buildHud() {
    const root = document.createElement('div');
    root.className = 'ab-hud';
    root.innerHTML = `
      <div class="ab-vignette"></div>
      <div class="ab-hit"></div>
      <div class="ab-flash"></div>
      <div class="ab-topleft">
        <div class="ab-score">0</div>
        <div class="ab-mult">×1.0</div>
        <div class="ab-alloy">◆ 0</div>
        <div class="ab-power"><span>WPN</span><div class="ab-powpips"></div></div>
      </div>
      <div class="ab-topcenter">
        <div class="ab-wave"></div>
        <div class="ab-mode"></div>
        <div class="ab-bossname">${BOSS.name}</div>
        <div class="ab-bossbar"><i></i></div>
      </div>
      <div class="ab-bottomleft">
        <div class="ab-hp"></div>
        <div class="ab-shield">SHIELD</div>
      </div>
      <div class="ab-bottomright">
        <div class="ab-nova"></div>
        <div class="ab-novalabel">NOVA — SHIFT/K</div>
      </div>
      <div class="ab-banner"><h2></h2><p></p></div>
      <div class="ab-esc">ESC — PAUSE</div>`;
    container.appendChild(root);
    const q = (s) => root.querySelector(s);
    hud = {
      root,
      score: q('.ab-score'), mult: q('.ab-mult'), alloy: q('.ab-alloy'),
      wave: q('.ab-wave'), modeEl: q('.ab-mode'),
      bossbar: q('.ab-bossbar'), bossfill: q('.ab-bossbar i'), bossname: q('.ab-bossname'),
      hp: q('.ab-hp'), shield: q('.ab-shield'), nova: q('.ab-nova'), powpips: q('.ab-powpips'),
      banner: q('.ab-banner'), bannerH: q('.ab-banner h2'), bannerP: q('.ab-banner p'),
      flash: q('.ab-flash'), hit: q('.ab-hit'),
      bannerT: 0,
    };
  }

  function hudSync() {
    if (!hud || !run) return;
    hud.score.textContent = fmt(run.score);
    hud.mult.textContent = `×${run.mult.toFixed(1)}${run.comboKills ? ` · ${run.comboKills}` : ''}`;
    hud.alloy.textContent = `◆ ${fmt(run.alloyRun)}`;
    hud.wave.textContent = `WAVE ${run.wave}`;
    hud.modeEl.textContent = run.modeLabel;

    if (hud._hp !== `${run.hp}/${run.stats.maxHp}`) {
      hud._hp = `${run.hp}/${run.stats.maxHp}`;
      hud.hp.innerHTML = Array.from({ length: run.stats.maxHp }, (_, i) => `<i class="${i < run.hp ? 'on' : ''}"></i>`).join('');
    }
    hud.shield.style.display = run.shield ? '' : 'none';
    if (hud._pow !== run.weaponLvl) {
      hud._pow = run.weaponLvl;
      hud.powpips.innerHTML = Array.from({ length: WEAPON.max }, (_, i) => `<i class="${i < run.weaponLvl ? 'on' : ''}"></i>`).join('');
    }
    if (hud._nova !== `${run.nova}/${run.stats.novaMax}`) {
      hud._nova = `${run.nova}/${run.stats.novaMax}`;
      hud.nova.innerHTML = Array.from({ length: run.stats.novaMax }, (_, i) => `<i class="${i < run.nova ? 'on' : ''}"></i>`).join('');
    }
    if (boss) {
      hud.bossbar.style.display = hud.bossname.style.display = 'block';
      hud.bossfill.style.width = `${(boss.hp / boss.maxHp) * 100}%`;
    } else {
      hud.bossbar.style.display = hud.bossname.style.display = 'none';
    }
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
   * RUN LIFECYCLE
   * ====================================================================== */

  function startRun(runMode) {
    // runMode: 'standard' | 'elite' | 'daily'
    clearField();
    if (hangarEl) { hangarEl.remove(); hangarEl = null; }

    const daily = runMode === 'daily';
    const seed = daily ? ctx.daily.seed : (Math.random() * 0xffffffff) >>> 0;
    const dailyMod = daily ? dailyModFor(ctx.daily.seed) : null;
    const elite = runMode === 'elite';
    const stats = shipStats(profile.hull, profile.lvls);

    run = {
      modeId: runMode,
      modeLabel: daily ? `DAILY — ${dailyMod.label}` : elite ? 'ELITE' : 'STANDARD',
      elite, dailyMod,
      rng: mulberry32(seed),
      stats,
      score: 0, mult: 1, comboKills: 0, comboTier: 0,
      alloyRun: 0,
      hp: stats.maxHp, shield: false, rapidT: 0,
      nova: stats.novaMax,
      weaponLvl: 0, sinceWeapon: 0, // run-scoped weapon power chain
      inv: 0,
      fireT: 0, muzzleAlt: 0,
      x: 0, y: 3, vx: 0, vy: 0,
      wave: 0, spawnQueue: [], waveT: 0, waveClearT: 0, betweenWaves: true,
      wavesNoDamage: 0, hitThisWave: false,
      kills: 0, grazes: 0, time: 0,
      over: false,
    };

    // player ship
    if (playerMesh) { world.scene.remove(playerMesh); }
    playerMesh = assets.buildPlayer(profile.hull, stats.accent);
    world.scene.add(playerMesh);

    mode = 'playing';
    gameAudio.intensity = 0;
    gameAudio.startEngine();
    if (!gameAudio.musicOn) gameAudio.startMusic();
    nextWave();
    hudSync();
    if (hud) hud.root.style.display = '';
    input.vibrate(20);
  }

  function clearField() {
    for (const b of bolts) freeBolt(b, 'player');
    bolts.length = 0;
    for (const b of ebolts) freeBolt(b, 'enemy');
    ebolts.length = 0;
    for (const e of enemies) if (e.mesh) { world.scene.remove(e.mesh); }
    enemies.length = 0;
    for (const p of pickups) if (p.mesh) world.scene.remove(p.mesh);
    pickups.length = 0;
    if (boss && boss.mesh) world.scene.remove(boss.mesh);
    boss = null;
  }

  function currentDiff() {
    const d = difficultyFor(run.wave, run.elite);
    if (run.dailyMod) {
      const m = run.dailyMod.id;
      if (m === 'tempest') { d.speedMul *= 1.25; d.scoreMul *= 1.25; }
      if (m === 'swarm') d.hpMul *= 0.55;
      if (m === 'ironclad') d.hpMul *= 1.4;
    }
    return d;
  }

  function nextWave() {
    run.wave++;
    run.betweenWaves = false;
    run.hitThisWave = false;
    run.diff = currentDiff();
    const w = makeWave(run.wave, run.rng);
    world.fovPunch(4);

    if (w.boss) {
      banner('GATE SENTINEL', 'PRIORITY THREAT — HOLD THE LINE', true, 3);
      gameAudio.klaxon();
      gameAudio.intensity = 1;
      boss = createBossState(run.diff, run.wave);
      boss.mesh = assets.buildBoss();
      world.scene.add(boss.mesh);
      run.spawnQueue = [];
    } else {
      banner(`WAVE ${run.wave}`, run.modeLabel);
      gameAudio.waveBanner();
      run.spawnQueue = w.spawns.slice();
      if (run.dailyMod && run.dailyMod.id === 'swarm') {
        // half again as many hostiles, staggered copies
        const extra = w.spawns.filter((_, i) => i % 2 === 0).map((s) => ({
          ...s, t: s.t + 0.55, x: clamp(-s.x, FIELD.xMin + 2, FIELD.xMax - 2),
        }));
        run.spawnQueue.push(...extra);
        run.spawnQueue.sort((a, b) => a.t - b.t);
      }
    }
    run.waveT = 0;

    if (run.wave >= 10) unlockAch('wave_10');
  }

  function waveCleared() {
    const bonus = Math.round((60 + run.wave * 22) * run.diff.scoreMul);
    run.score += bonus;
    if (!run.hitThisWave) {
      run.wavesNoDamage++;
      if (run.wavesNoDamage >= 3) unlockAch('untouchable');
    } else {
      run.wavesNoDamage = 0;
    }
    run.betweenWaves = true;
    run.waveClearT = 1.9;
    gameAudio.intensity = 0;
  }

  /* ========================================================================
   * PROJECTILES / PICKUPS (pooled)
   * ====================================================================== */

  /** Scale an enemy's overhead health bar to its current hp. */
  function syncHpBar(e) {
    const hb = e.mesh && e.mesh.userData.hpBar;
    if (!hb) return;
    const s = clamp(e.hp / e.maxHp, 0, 1);
    hb.fill.scale.x = Math.max(0.001, hb.w * s);
    hb.fill.position.x = -hb.w * (1 - s) * 0.5;
  }

  function fireBolt(kind, x, y, vx, vy, colorHex) {
    let b;
    if (kind === 'player') {
      b = boltPool.player.pop();
      if (!b) b = { mesh: assets.buildPlayerBolt() };
    } else {
      let pool = boltPool.enemy.get(colorHex);
      if (!pool) { pool = []; boltPool.enemy.set(colorHex, pool); }
      b = pool.pop();
      if (!b) b = { mesh: assets.buildEnemyBolt(colorHex), color: colorHex };
    }
    b.x = x; b.y = y; b.vx = vx; b.vy = vy; b.grazed = false;
    b.mesh.position.set(x, y, 0);
    b.mesh.rotation.z = Math.atan2(vx, -vy) + Math.PI;
    b.mesh.visible = true;
    world.scene.add(b.mesh);
    (kind === 'player' ? bolts : ebolts).push(b);
  }

  function freeBolt(b, kind) {
    world.scene.remove(b.mesh);
    if (kind === 'player') boltPool.player.push(b);
    else boltPool.enemy.get(b.color).push(b);
  }

  function spawnPickup(kind, x, y, value = 1) {
    pickups.push({
      kind, x, y, value,
      vy: -PICKUPS.driftSpeed, vx: (run.rng() - 0.5) * 3,
      life: PICKUPS.life,
      mesh: (() => {
        const m = assets.buildPickup(kind);
        m.scale.setScalar(1.3); // proportional to the larger fleet
        m.position.set(x, y, 0);
        world.scene.add(m);
        return m;
      })(),
    });
  }

  /* ========================================================================
   * COMBAT EVENTS
   * ====================================================================== */

  function explosion(x, y, colorHex, big = false) {
    world.sparks.burst({ pos: { x, y, z: 0 }, count: big ? 60 : 26, color: colorHex, speed: big ? 28 : 17, life: big ? 0.9 : 0.55, size: big ? 3.1 : 2.2 });
    world.sparks.burst({ pos: { x, y, z: 0 }, count: big ? 30 : 12, color: 0xffffff, speed: big ? 15 : 10, life: 0.3, size: 1.5 });
    world.rings.spawn({ x, y, z: 0 }, colorHex, big ? 19 : 9, big ? 0.7 : 0.45);
    world.lights.flash({ x, y, z: 0 }, colorHex, big ? 6 : 3, big ? 0.5 : 0.3);
    world.addShake(big ? 0.55 : 0.2);
    gameAudio.explode(big);
  }

  function addKillScore(e) {
    run.kills++;
    run.comboKills++;
    if (run.comboKills >= COMBO.killsPerTier && run.mult < COMBO.max) {
      run.comboKills = 0;
      run.mult = Math.min(COMBO.max, run.mult + COMBO.step);
      if (run.mult >= COMBO.max) unlockAch('combo_x8');
    }
    run.score += Math.round(e.score * run.mult * run.diff.scoreMul);
    if (run.kills === 1) unlockAch('first_blood');
    if (run.score >= 50000) unlockAch('score_50k');
    if (run.score >= 150000) unlockAch('score_150k');
  }

  function killEnemy(e, idx) {
    e.dead = true;
    explosion(e.x, e.y, e.def.color, e.type === 'warden' || e.type === 'seeder');
    addKillScore(e);
    input.vibrate(12);

    // salvage
    const [lo, hi] = e.def.alloy;
    const amount = Math.round((lo + run.rng() * (hi - lo)) * run.stats.alloyMul);
    if (amount > 0) spawnPickup('alloy', e.x, e.y, amount);

    // weapon powerup chain: chance grows with every kill since the last
    // drop (pity ramp), so the power curve keeps moving all run
    if (e.type !== 'mine' && run.rng() < WEAPON.baseChance + run.sinceWeapon * WEAPON.pityRamp) {
      run.sinceWeapon = 0;
      spawnPickup('weapon', e.x, e.y);
    } else {
      run.sinceWeapon++;
      if (run.rng() < PICKUPS.dropChance && e.type !== 'mine') {
        spawnPickup(PICKUPS.kinds[Math.floor(run.rng() * PICKUPS.kinds.length)], e.x, e.y);
      }
    }

    // daily "volatile": deaths damage nearby hostiles — chains
    if (run.dailyMod && run.dailyMod.id === 'volatile') {
      for (const other of enemies) {
        if (other === e || other.dead) continue;
        const d = Math.hypot(other.x - e.x, other.y - e.y);
        if (d < 7) {
          other.hp -= 22;
          syncHpBar(other);
        }
      }
    }

    world.scene.remove(e.mesh);
    enemies.splice(idx, 1);
  }

  function damagePlayer() {
    if (run.inv > 0 || run.over) return;
    if (run.shield) {
      run.shield = false;
      explosion(run.x, run.y, 0x57c8ff);
      run.inv = 0.9;
      return;
    }
    run.hp--;
    run.hitThisWave = true;
    run.mult = 1;
    run.comboTier = 0;
    run.comboKills = 0;
    run.inv = PLAYER.invulnAfterHit;
    gameAudio.playerHit();
    world.addShake(0.7);
    flash(hud.hit, 1, 160);
    input.vibrate([30, 40, 60]);
    if (run.hp <= 0) endRun();
    else explosion(run.x, run.y, 0xff5c6a);
  }

  function fireNova() {
    if (run.nova <= 0 || run.over) return;
    run.nova--;
    gameAudio.nova();
    world.fovPunch(10);
    world.addShake(0.8);
    world.rings.spawn({ x: run.x, y: run.y, z: 0 }, 0xc9a6ff, 44, 0.9);
    world.sparks.burst({ pos: { x: run.x, y: run.y, z: 0 }, count: 120, color: 0xc9a6ff, speed: 40, life: 0.8, size: 2.2 });
    flash(hud.flash, 0.55, 120);
    input.vibrate([20, 30, 80]);

    // clear enemy bolts into sparks
    for (let i = ebolts.length - 1; i >= 0; i--) {
      const b = ebolts[i];
      world.sparks.burst({ pos: { x: b.x, y: b.y, z: 0 }, count: 4, color: 0xc9a6ff, speed: 8, life: 0.4, size: 1.2 });
      freeBolt(b, 'enemy');
      ebolts.splice(i, 1);
    }
    // damage everything in radius
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      if (Math.hypot(e.x - run.x, e.y - run.y) < PLAYER.novaRadius) {
        e.hp -= PLAYER.novaDamage;
        if (e.hp <= 0) killEnemy(e, i);
        else syncHpBar(e);
      }
    }
    if (boss && Math.hypot(boss.x - run.x, boss.y - run.y) < PLAYER.novaRadius) {
      boss.hp -= PLAYER.novaDamage * bossDamageMul(boss);
    }
  }

  /* ========================================================================
   * SIM INTERFACE consumed by entities.js
   * ====================================================================== */

  const sim = {
    time: 0, playerX: 0, playerY: 3, diff: null,
    rng: () => run.rng(),
    fireBolt: (x, y, vx, vy, color) => fireBolt('enemy', x, y, vx, vy, color),
    dropMine(x, y) {
      const e = createEnemyState('mine', x, { y }, run.diff, run.rng);
      e.mesh = assets.buildEnemy('mine');
      world.scene.add(e.mesh);
      enemies.push(e);
    },
    spawnMinion(type, x) {
      const e = createEnemyState(type, clamp(x, FIELD.xMin + 2, FIELD.xMax - 2), null, run.diff, run.rng);
      e.y = boss ? boss.y - 4 : FIELD.spawnY;
      e.mesh = assets.buildEnemy(type);
      world.scene.add(e.mesh);
      enemies.push(e);
    },
    detonateMine(e) {
      e.dead = true;
      explosion(e.x, e.y, ENEMIES.mine.color);
      // radial fragment burst
      const sp = ENEMIES.mine.bulletSpeed * run.diff.bulletMul;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + run.rng();
        fireBolt('enemy', e.x, e.y, Math.cos(a) * sp, Math.sin(a) * sp, ENEMIES.mine.color);
      }
      // direct blast damage
      if (Math.hypot(run.x - e.x, run.y - e.y) < 4.2) damagePlayer();
    },
    onLancerDash: () => { gameAudio.telegraph(); },
    onBossArrived: () => { world.addShake(0.4); },
    onBossPhase2: () => {
      banner('SENTINEL CRITICAL', 'DEFENSE PATTERN OMEGA', true, 2.4);
      gameAudio.klaxon();
      world.addShake(0.5);
    },
    onBossCore: (open) => { if (open) { gameAudio.coreOpen(); ui.toast('Core exposed — strike now.', { duration: 1600 }); } },
    onBossTelegraph: () => { gameAudio.telegraph(); },
    bossSlam: () => { world.addShake(0.9); world.fovPunch(7); gameAudio.explode(true); },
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

    const inp = input.poll();

    if (mode === 'playing') {
      if (inp.pause) { openPause(); return; }
      stepSim(dt, inp);
    } else if (mode === 'hangar') {
      world.setScroll(0.35);
      world.followX = 0;
      if (playerMesh) {
        playerMesh.position.set(0, 6, Math.sin(elapsed * 1.2) * 0.3);
        playerMesh.rotation.y = Math.sin(elapsed * 0.5) * 0.25;
      }
    }

    // HUD banner timer
    if (hud && hud.bannerT > 0) {
      hud.bannerT -= dt;
      if (hud.bannerT <= 0) hud.banner.classList.remove('show');
    }

    world.render(dt, elapsed);
  }

  function stepSim(dt, inp) {
    const r = run;
    r.time += dt;
    sim.time = r.time;

    /* ---- player movement (weighty: accel + exponential drag) ---- */
    const st = r.stats;
    r.vx += inp.moveX * st.accel * dt;
    r.vy += -inp.moveY * st.accel * 0.8 * dt; // screen up = forward
    const drag = Math.exp(-PLAYER.drag * dt);
    r.vx *= drag;
    r.vy *= drag;
    const spd = Math.hypot(r.vx, r.vy);
    const maxS = st.maxSpeed;
    if (spd > maxS) { r.vx = (r.vx / spd) * maxS; r.vy = (r.vy / spd) * maxS; }
    r.x = clamp(r.x + r.vx * dt, FIELD.xMin + 1.2, FIELD.xMax - 1.2);
    r.y = clamp(r.y + r.vy * dt, PLAYER.yMin + 1, PLAYER.yMax);
    sim.playerX = r.x;
    sim.playerY = r.y;

    // visual: bank + pitch + engine pulse; blink while invulnerable
    playerMesh.position.set(r.x, r.y, 0);
    playerMesh.rotation.y = -r.vx * 0.028;
    playerMesh.rotation.x = clamp(r.vy * 0.012, -0.3, 0.3);
    const throttle = spd / maxS;
    const refs = playerMesh.userData.refs;
    for (const gl of refs.engineGlows) {
      gl.scale.setScalar(0.5 + throttle * 0.45 + Math.sin(elapsed * 30) * 0.06);
    }
    r.inv = Math.max(0, r.inv - dt);
    playerMesh.visible = r.inv <= 0 || Math.sin(elapsed * 28) > -0.3;
    gameAudio.setEngine(throttle);
    world.followX = r.x;
    world.setScroll(1 + throttle * 0.8 + (boss ? 0.3 : 0));

    // engine trail
    if (Math.random() < 0.6) {
      world.sparks.burst({
        pos: { x: r.x, y: r.y - 2.3, z: 0 }, count: 1, color: st.accent,
        speed: 3, spread: 0.25, dir: { x: 0, y: -1, z: 0 }, life: 0.4, size: 1.1, drag: 0.4,
      });
    }

    /* ---- firing ---- */
    r.rapidT = Math.max(0, r.rapidT - dt);
    r.fireT -= dt;
    if (inp.fire && r.fireT <= 0) {
      const rof = st.rof * (r.rapidT > 0 ? PICKUPS.rapidRofMul : 1);
      r.fireT = 1 / rof;
      const bs = PLAYER.bulletSpeed;
      const lvl = r.weaponLvl;

      // weapon-power firing patterns (see WEAPON in data.js)
      const shots = [];
      if (st.spread) {
        // Bastion: 3-way base, 5-way at L2+, arc widens with level
        const n = lvl >= 2 ? 5 : 3;
        const arc = 0.16 + lvl * 0.015;
        for (let i = 0; i < n; i++) {
          const off = (i / (n - 1) - 0.5) * 2 * arc;
          shots.push({ dx: off * 8, ang: off });
        }
      } else {
        if (lvl === 0) {
          r.muzzleAlt = 1 - r.muzzleAlt;
          shots.push({ dx: r.muzzleAlt ? -1.0 : 1.0, ang: 0 });
        } else {
          shots.push({ dx: -1.0, ang: 0 }, { dx: 1.0, ang: 0 }); // L1: twin streams
        }
        if (lvl >= 2) shots.push({ dx: 0, ang: 0 }); // L2: center stream
        if (lvl >= 3) {
          shots.push({ dx: -1.5, ang: -0.14 }, { dx: 1.5, ang: 0.14 }); // L3: diagonals
        }
      }
      for (const s of shots) {
        fireBolt('player', r.x + s.dx, r.y + 2.0, Math.sin(s.ang) * bs, Math.cos(s.ang) * bs, 0);
      }

      gameAudio.shoot();
      if (world.lights.items.length && Math.random() < 0.3) {
        world.lights.flash({ x: r.x, y: r.y + 2, z: 0 }, 0x7ae8ff, 1.6, 0.12);
      }
    }
    if (inp.altPressed) fireNova();

    /* ---- wave spawning ---- */
    if (!r.betweenWaves) {
      r.waveT += dt;
      while (r.spawnQueue.length && r.spawnQueue[0].t <= r.waveT) {
        const s = r.spawnQueue.shift();
        const e = createEnemyState(s.type, s.x, s.opts, r.diff, r.rng);
        e.mesh = assets.buildEnemy(s.type);
        world.scene.add(e.mesh);
        enemies.push(e);
      }
      if (!boss && !r.spawnQueue.length && !enemies.length) waveCleared();
    } else {
      r.waveClearT -= dt;
      if (r.waveClearT <= 0) nextWave();
    }

    /* ---- entities ---- */
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      sim.diff = run.diff;
      if (!updateEnemy(e, dt, sim) || e.dead) {
        if (!e.dead) world.scene.remove(e.mesh); // slipped past — no reward
        enemies.splice(i, 1);
        continue;
      }
      // body collision with player
      if (r.inv <= 0 && Math.hypot(e.x - r.x, e.y - r.y) < e.radius + PLAYER.radius) {
        e.hp -= 40;
        damagePlayer();
        if (e.hp <= 0) { killEnemy(e, i); continue; }
        syncHpBar(e);
      }
    }

    if (boss) {
      sim.diff = run.diff;
      updateBoss(boss, dt, sim);
      if (r.inv <= 0 && Math.hypot(boss.x - r.x, boss.y - r.y) < boss.radius + PLAYER.radius) {
        damagePlayer();
      }
    }

    /* ---- player bolts ---- */
    // L4 weapon power adds a flat damage multiplier on top of the patterns
    const boltDmg = r.stats.damage * (r.weaponLvl >= WEAPON.max ? WEAPON.maxDamageMul : 1);
    for (let i = bolts.length - 1; i >= 0; i--) {
      const b = bolts[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.mesh.position.set(b.x, b.y, 0);
      let hit = false;

      if (boss && Math.hypot(boss.x - b.x, boss.y - b.y) < boss.radius + 0.6) {
        const mul = bossDamageMul(boss);
        boss.hp -= boltDmg * mul;
        world.sparks.burst({ pos: { x: b.x, y: b.y, z: 0 }, count: 4, color: mul > 1 ? 0x9ff4ff : 0x8b94a8, speed: 7, life: 0.25, size: 1.1 });
        gameAudio.hitEnemy();
        hit = true;
        if (boss.hp <= 0) bossDefeated();
      } else {
        for (let j = enemies.length - 1; j >= 0; j--) {
          const e = enemies[j];
          if (Math.hypot(e.x - b.x, e.y - b.y) < e.radius + 0.5) {
            e.hp -= boltDmg;
            world.sparks.burst({ pos: { x: b.x, y: b.y, z: 0 }, count: 3, color: e.def.color, speed: 6, life: 0.22, size: 1 });
            gameAudio.hitEnemy();
            hit = true;
            if (e.hp <= 0) killEnemy(e, j);
            else syncHpBar(e);
            break;
          }
        }
      }

      if (hit || b.y > FIELD.spawnY + 6) {
        freeBolt(b, 'player');
        bolts.splice(i, 1);
      }
    }

    /* ---- enemy bolts (+ graze detection) ---- */
    for (let i = ebolts.length - 1; i >= 0; i--) {
      const b = ebolts[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.mesh.position.set(b.x, b.y, 0);
      const d = Math.hypot(b.x - r.x, b.y - r.y);
      if (d < PLAYER.radius + 0.45) {
        freeBolt(b, 'enemy');
        ebolts.splice(i, 1);
        damagePlayer();
        continue;
      }
      if (!b.grazed && d < PLAYER.grazeRadius) {
        b.grazed = true;
        r.grazes++;
        r.score += Math.round(15 * run.diff.scoreMul);
        gameAudio.graze();
      }
      if (b.y < FIELD.killY || b.y > FIELD.spawnY + 12 || b.x < FIELD.xMin - 14 || b.x > FIELD.xMax + 14) {
        freeBolt(b, 'enemy');
        ebolts.splice(i, 1);
      }
    }

    /* ---- pickups ---- */
    for (let i = pickups.length - 1; i >= 0; i--) {
      const p = pickups[i];
      p.life -= dt;
      // magnet pull
      const d = Math.hypot(p.x - r.x, p.y - r.y);
      if (d < r.stats.magnetRadius) {
        p.vx += ((r.x - p.x) / d) * 60 * dt;
        p.vy += ((r.y - p.y) / d) * 60 * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.mesh.position.set(p.x, p.y, 0);
      p.mesh.rotation.z += dt * 2.4;
      p.mesh.rotation.x += dt * 1.1;

      if (d < 2.4) {
        collectPickup(p);
        world.scene.remove(p.mesh);
        pickups.splice(i, 1);
      } else if (p.life <= 0 || p.y < FIELD.killY) {
        world.scene.remove(p.mesh);
        pickups.splice(i, 1);
      }
    }

    hudSync();
  }

  function collectPickup(p) {
    if (p.kind === 'alloy') {
      run.alloyRun += p.value;
      gameAudio.alloy();
    } else {
      gameAudio.pickup();
      input.vibrate(15);
      if (p.kind === 'shield') run.shield = true;
      else if (p.kind === 'rapid') run.rapidT = PICKUPS.rapidDuration;
      else if (p.kind === 'nova') run.nova = Math.min(run.stats.novaMax, run.nova + 1);
      else if (p.kind === 'weapon') {
        if (run.weaponLvl < WEAPON.max) {
          run.weaponLvl++;
          audio.confirm();
          world.rings.spawn({ x: run.x, y: run.y, z: 0 }, 0x63e6ff, 6, 0.4);
          ui.toast(
            run.weaponLvl >= WEAPON.max
              ? 'Weapon systems at maximum output.'
              : `Weapon systems upgraded — level ${run.weaponLvl}.`,
            { duration: 1600 }
          );
        } else {
          run.alloyRun += WEAPON.maxedAlloy;
          ui.toast(`Weapon maxed — converted to ◆ ${WEAPON.maxedAlloy} alloy.`, { duration: 1400 });
        }
        return;
      }
      ui.toast(
        p.kind === 'shield' ? 'Shield online.' : p.kind === 'rapid' ? 'Cyclers overclocked.' : 'Nova charge restored.',
        { duration: 1400 }
      );
    }
  }

  function bossDefeated() {
    const b = boss;
    boss = null;
    explosion(b.x, b.y, 0xc44dff, true);
    explosion(b.x - 4, b.y + 2, 0x66f0ff, true);
    explosion(b.x + 4, b.y - 2, 0xff5c6a, true);
    world.addShake(1);
    world.fovPunch(12);
    flash(hud.flash, 0.4, 180);
    world.scene.remove(b.mesh);

    addKillScore({ score: b.score });
    const [lo, hi] = BOSS.alloy;
    for (let i = 0; i < 6; i++) {
      spawnPickup('alloy', b.x + (run.rng() - 0.5) * 10, b.y + (run.rng() - 0.5) * 6,
        Math.round(((lo + run.rng() * (hi - lo)) / 6) * run.stats.alloyMul));
    }
    unlockAch('boss_1');
    banner('SENTINEL DOWN', `+${fmt(Math.round(b.score * run.mult * run.diff.scoreMul))}`, false, 2.6);
    gameAudio.intensity = 0;
    waveCleared();
  }

  /* ========================================================================
   * END OF RUN / PERSISTENCE / LEADERBOARD
   * ====================================================================== */

  function endRun() {
    run.over = true;
    explosion(run.x, run.y, 0x7ae8ff, true);
    playerMesh.visible = false;
    gameAudio.stopEngine();
    gameAudio.intensity = 0;

    // bank everything
    profile.alloy += run.alloyRun;
    profile.lifetimeAlloy += run.alloyRun;
    if (profile.lifetimeAlloy >= 2000) unlockAch('hoarder');

    const isBest = run.score > profile.best;
    if (isBest) profile.best = run.score;
    profile.bestWave = Math.max(profile.bestWave, run.wave);
    profile.runs.push({ score: run.score, wave: run.wave, mode: run.modeId, date: Date.now() });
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

    mode = 'gameover';
    setTimeout(() => {
      if (destroyed || mode !== 'gameover') return;
      showGameOver(isBest);
    }, 1100);
  }

  function leaderboardDom(highlightScore) {
    const board = rivalBoard(profile.best).map((r) => ({ cs: r.callsign, name: r.name, score: r.score, me: false }));
    for (const pr of profile.runs) {
      board.push({ cs: 'MERIDIAN-1', name: 'You', score: pr.score, me: true });
    }
    board.sort((a, b) => b.score - a.score);
    const ol = document.createElement('ol');
    ol.className = 'ab-lb';
    board.slice(0, 10).forEach((r, i) => {
      const li = document.createElement('li');
      if (r.me) li.classList.add('me');
      if (r.me && r.score === highlightScore) li.style.background = 'rgba(63,217,255,0.07)';
      li.innerHTML = `<span class="rank">${String(i + 1).padStart(2, '0')}</span>
        <span class="cs">${r.cs}</span><span class="sc">${fmt(r.score)}</span>`;
      ol.appendChild(li);
    });
    return ol;
  }

  function showGameOver(isBest) {
    audio.duck(true);
    const rankList = leaderboardDom(run.score);
    openOverlay = ui.gameOverPanel({
      headline: isBest ? 'NEW RECORD' : 'SHIP LOST',
      subline: isBest ? 'Logged to the Meridian board.' : run.modeLabel,
      stats: [
        { label: 'Score', value: fmt(run.score), highlight: isBest },
        { label: 'Wave', value: run.wave },
        { label: 'Kills', value: run.kills },
        { label: 'Alloy', value: `◆ ${fmt(run.alloyRun)}` },
      ],
      body: rankList,
      primary: {
        label: 'Retry',
        cb: () => { openOverlay = null; audio.duck(false); startRun(run.modeId); },
      },
      secondary: {
        label: 'Hangar',
        cb: () => { openOverlay = null; audio.duck(false); enterHangar(); },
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
    gameAudio.setEngine(0);
    showPauseMenu();
  }

  function showPauseMenu() {
    openOverlay = ui.pauseMenu({
      title: 'Paused',
      subtitle: `${run.modeLabel} · WAVE ${run.wave} · ${fmt(run.score)}`,
      onResume: () => { openOverlay = null; audio.duck(false); lastT = performance.now(); mode = 'playing'; },
      onRestart: () => { openOverlay = null; audio.duck(false); startRun(run.modeId); },
      onQuit: () => { openOverlay = null; audio.duck(false); ctx.exit(); },
      // Touch devices: drag the on-screen controls anywhere; saved globally.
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
   * HANGAR
   * ====================================================================== */

  function hullUnlocked(h) {
    return h.unlock.type === 'default' || hasAch(h.unlock.id);
  }

  function enterHangar() {
    mode = 'hangar';
    clearField();
    gameAudio.stopEngine();
    if (!gameAudio.musicOn) gameAudio.startMusic();
    gameAudio.intensity = 0;
    if (hud) hud.root.style.display = 'none';

    // showcase ship
    if (playerMesh) world.scene.remove(playerMesh);
    const st = shipStats(profile.hull, profile.lvls);
    playerMesh = assets.buildPlayer(profile.hull, st.accent);
    world.scene.add(playerMesh);

    if (hangarEl) hangarEl.remove();
    hangarEl = document.createElement('div');
    hangarEl.className = 'ab-hangar';
    container.appendChild(hangarEl);
    renderHangar();
  }

  function renderHangar() {
    const st = shipStats(profile.hull, profile.lvls);
    const hull = HULLS.find((h) => h.id === profile.hull);
    const eliteUnlocked = hasAch('boss_1');
    const selMode = hangarEl.dataset.mode || 'standard';
    const dailyMod = dailyModFor(ctx.daily.seed);
    const dailyDone = profile.daily && profile.daily.date === ctx.daily.label;

    const statBar = (label, v) =>
      `<div class="ab-statrow"><span>${label}</span><div class="ab-statbar"><i style="width:${Math.round(v * 100)}%"></i></div></div>`;

    hangarEl.innerHTML = `
      <div class="ab-hangar-head">
        <h1>HANGAR — MERIDIAN GATE</h1>
        <span class="ab-bank">◆ ${fmt(profile.alloy)} ALLOY</span>
      </div>
      <div class="ab-cols">
        <div class="ab-panel" data-p="ship">
          <h3>STRIKE FRAME</h3>
          <div class="ab-shipname">${hull.name}</div>
          <div class="ab-shiprole">${hull.role.toUpperCase()}</div>
          <div class="ab-shipdesc">${hull.desc}</div>
          ${statBar('THRUST', st.maxSpeed / 42)}
          ${statBar('HULL', st.maxHp / 9)}
          ${statBar('OUTPUT', (st.damage * st.rof) / 110)}
          <div class="ab-shipnav">
            <button data-nav="-1" aria-label="Previous ship">‹</button>
            <span class="ab-locked" data-lockmsg></span>
            <button data-nav="1" aria-label="Next ship">›</button>
          </div>
        </div>
        <div class="ab-panel" data-p="upgrades"><h3>REFIT — PERSISTENT UPGRADES</h3></div>
        <div class="ab-panel">
          <h3>MERIDIAN BOARD</h3>
          <div data-p="board"></div>
          <div class="ab-daily">
            <h4>DAILY — ${ctx.daily.label.toUpperCase()} · ${dailyMod.label}</h4>
            <p>${dailyMod.desc}</p>
            <div class="best">${dailyDone ? `TODAY'S BEST — ${fmt(profile.daily.score)}` : 'NOT YET FLOWN TODAY'}</div>
          </div>
          <div class="ab-modes">
            <button class="ab-modebtn ${selMode === 'standard' ? 'sel' : ''}" data-mode="standard">STANDARD</button>
            <button class="ab-modebtn elite ${selMode === 'elite' ? 'sel' : ''}" data-mode="elite"
              ${eliteUnlocked ? '' : 'disabled title="Defeat the Gate Sentinel to unlock"'}>ELITE</button>
            <button class="ab-modebtn ${selMode === 'daily' ? 'sel' : ''}" data-mode="daily">DAILY</button>
          </div>
          <button class="ab-launch">LAUNCH</button>
        </div>
      </div>
      <div class="ab-hangar-foot">WASD / ARROWS — MOVE · SPACE — FIRE · SHIFT/K — NOVA · ESC — PAUSE</div>`;

    /* upgrades panel */
    const upPanel = hangarEl.querySelector('[data-p="upgrades"]');
    for (const up of UPGRADES) {
      const lvl = profile.lvls[up.key] || 0;
      const maxed = lvl >= up.costs.length;
      const cost = maxed ? 0 : up.costs[lvl];
      const row = document.createElement('div');
      row.className = 'ab-uprow';
      row.innerHTML = `
        <div class="ab-upinfo">
          <div class="ab-upname">${up.name}</div>
          <div class="ab-updesc">${up.desc}</div>
          <div class="ab-pips">${up.costs.map((_, i) => `<i class="${i < lvl ? 'on' : ''}"></i>`).join('')}</div>
        </div>
        <button class="ab-buy ${maxed ? 'maxed' : ''}" ${maxed || profile.alloy < cost ? 'disabled' : ''}>
          ${maxed ? 'MAX' : `◆ ${fmt(cost)}`}</button>`;
      if (!maxed) {
        row.querySelector('.ab-buy').addEventListener('click', () => {
          if (profile.alloy < cost) return;
          profile.alloy -= cost;
          profile.lvls[up.key] = lvl + 1;
          saveProfile();
          audio.confirm();
          renderHangar();
        });
      }
      upPanel.appendChild(row);
    }

    /* leaderboard */
    hangarEl.querySelector('[data-p="board"]').appendChild(leaderboardDom(-1));

    /* ship carousel */
    const lockMsg = hangarEl.querySelector('[data-lockmsg]');
    if (!hullUnlocked(hull)) lockMsg.textContent = `LOCKED — ${hull.unlock.hint.toUpperCase()}`;
    hangarEl.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const dir = Number(btn.dataset.nav);
        const i = HULLS.findIndex((h) => h.id === profile.hull);
        const next = HULLS[(i + dir + HULLS.length) % HULLS.length];
        profile.hull = next.id;
        audio.click();
        saveProfile();
        // refresh showcase ship
        world.scene.remove(playerMesh);
        playerMesh = assets.buildPlayer(next.id, shipStats(next.id, profile.lvls).accent);
        world.scene.add(playerMesh);
        renderHangar();
      });
    });

    /* modes + launch */
    hangarEl.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        hangarEl.dataset.mode = btn.dataset.mode;
        audio.click();
        renderHangar();
      });
    });
    hangarEl.querySelector('.ab-launch').addEventListener('click', () => {
      const chosen = HULLS.find((h) => h.id === profile.hull);
      if (!hullUnlocked(chosen)) {
        ui.toast(`${chosen.name} is locked — ${chosen.unlock.hint}.`);
        return;
      }
      audio.confirm();
      startRun(hangarEl.dataset.mode || 'standard');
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
          { action: 'fire', label: 'FIRE' },
          { action: 'alt', label: 'NOVA' },
        ],
      });

      buildHud();
      hud.root.style.display = 'none';
      enterHangar();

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

      if (openOverlay) { openOverlay.close(); openOverlay = null; }
      gameAudio.stopEngine();
      gameAudio.stopMusic();
      audio.duck(false);

      saveProfile();

      input.dispose();
      clearField();
      if (playerMesh) world.scene.remove(playerMesh);
      // pooled bolt meshes not currently in scene share assets' geometries —
      // assets.dispose() below releases them.
      boltPool.player.length = 0;
      boltPool.enemy.clear();

      assets.dispose();
      world.dispose();

      if (hud) hud.root.remove();
      if (hangarEl) hangarEl.remove();
      if (styleEl) styleEl.remove();
      hud = null;
      hangarEl = null;
      container = null;
    },
  };
}
