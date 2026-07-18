/* ============================================================================
 * util.js — shared math, RNG, and DOM helpers
 * Used by the core shell and by game modules alike. Zero dependencies.
 * ========================================================================== */

// ---------------------------------------------------------------------------
// Math
// ---------------------------------------------------------------------------

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export const lerp = (a, b, t) => a + (b - a) * t;

/**
 * Frame-rate independent exponential smoothing. Use instead of
 * `lerp(a, b, 0.1)` inside a variable-timestep loop:
 *   x = damp(x, target, 8, dt)
 * `lambda` ≈ responsiveness (higher = snappier).
 */
export const damp = (a, b, lambda, dt) => lerp(a, b, 1 - Math.exp(-lambda * dt));

export const rand = (lo = 0, hi = 1) => lo + Math.random() * (hi - lo);

export const randInt = (lo, hi) => Math.floor(rand(lo, hi + 1));

export const pick = (arr, rng = Math.random) => arr[Math.floor(rng() * arr.length)];

// ---------------------------------------------------------------------------
// Seeded RNG — deterministic streams for key-art layouts and the daily
// challenge. mulberry32 is small, fast, and statistically fine for games.
// ---------------------------------------------------------------------------

/** Returns a () => float [0,1) generator seeded with a 32-bit integer. */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Hash an arbitrary string to a 32-bit seed (xmur3 finaliser). */
export function strSeed(str) {
  let h = 1779033703 ^ str.length;
  for (let i = 0; i < str.length; i++) {
    h = Math.imul(h ^ str.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^= h >>> 16) >>> 0;
}

/**
 * Seed for today's daily challenge — identical for every session on the
 * same calendar day (local time), different tomorrow.
 */
export function dailySeed() {
  const d = new Date();
  return strSeed(`arcade-edge-${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`);
}

/** Human-readable date label for the daily challenge ("Jul 18"). */
export function dailyLabel() {
  return new Date().toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

/** 1234567.8 → "1,234,567" */
export const fmtScore = (n) =>
  Math.floor(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** 83.2 → "1:23" (seconds → m:ss) */
export function fmtTime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// ---------------------------------------------------------------------------
// DOM
// ---------------------------------------------------------------------------

/** Create an element with optional class and innerHTML. */
export function el(tag, className, html) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (html != null) node.innerHTML = html;
  return node;
}

/**
 * addEventListener that returns its own remover — makes leak-free teardown
 * trivial: collect the returned functions and call them all in destroy().
 */
export function on(target, type, fn, opts) {
  target.addEventListener(type, fn, opts);
  return () => target.removeEventListener(type, fn, opts);
}

/** Promise that resolves after `ms` milliseconds. */
export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Resolves on the next animation frame. */
export const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
