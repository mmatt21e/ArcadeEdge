/* ============================================================================
 * keyart.js — procedural SVG key-art for every game card
 * ----------------------------------------------------------------------------
 * All artwork in the app is generated here at runtime — no image files, no
 * external URLs, fully offline-safe. Each generator returns a complete
 * <svg> string (640×360, preserveAspectRatio "slice" so it crops like a
 * photo). Star fields and particles use a per-title seeded RNG so the art
 * is identical on every visit.
 *
 * The aesthetic bar: layered gradients, atmospheric turbulence, rim lighting
 * and glow — key-art, not icons.
 * ========================================================================== */

import { mulberry32, strSeed } from './util.js';

const W = 640;
const H = 360;

/** Wrap layers + defs into a card-ready svg element string. */
function svgWrap(defs, layers) {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" ` +
    `preserveAspectRatio="xMidYMid slice" role="img">` +
    `<defs>${defs}</defs>${layers}</svg>`
  );
}

/** Seeded star field: `count` dots inside [0,w]×[0,yMax]. */
function stars(rng, count, yMax, color = '#cfe9ff') {
  let out = '';
  for (let i = 0; i < count; i++) {
    const x = (rng() * W).toFixed(1);
    const y = (rng() * yMax).toFixed(1);
    const r = (0.4 + rng() * 1.1).toFixed(2);
    const o = (0.25 + rng() * 0.65).toFixed(2);
    out += `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}" opacity="${o}"/>`;
  }
  return out;
}

/** Atmospheric noise layer via feTurbulence, tinted through a color matrix. */
function nebulaDefs(id, { freq = 0.006, octaves = 4, seed = 7, r = 0.2, g = 0.6, b = 1, alpha = 0.5 }) {
  return (
    `<filter id="${id}" x="-20%" y="-20%" width="140%" height="140%">` +
    `<feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="${octaves}" seed="${seed}" result="n"/>` +
    `<feColorMatrix in="n" type="matrix" values="` +
    `0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  0 0 0 ${alpha} 0"/>` +
    `</filter>`
  );
}

/** Soft-glow blur filter. */
function glowDefs(id, dev = 6) {
  return (
    `<filter id="${id}" x="-80%" y="-80%" width="260%" height="260%">` +
    `<feGaussianBlur stdDeviation="${dev}"/>` +
    `</filter>`
  );
}

/** Cinematic edge vignette. */
function vignette(p) {
  return (
    `<radialGradient id="${p}-vig" cx="0.5" cy="0.45" r="0.72">` +
    `<stop offset="0.55" stop-color="#000" stop-opacity="0"/>` +
    `<stop offset="1" stop-color="#000" stop-opacity="0.6"/>` +
    `</radialGradient>`
  );
}
const vignetteRect = (p) => `<rect width="${W}" height="${H}" fill="url(#${p}-vig)"/>`;

/* ==========================================================================
 * ASTRO BLASTER ELITE — the flagship.
 * Deep-space vista: cyan nebula, ringed gas giant with rim light, sleek
 * interceptor silhouette running with engines hot.
 * ======================================================================== */
function artAstro() {
  const p = 'ka-astro';
  const rng = mulberry32(strSeed('astro'));

  const defs =
    `<linearGradient id="${p}-sky" x1="0" y1="0" x2="0.3" y2="1">` +
    `<stop offset="0" stop-color="#020209"/>` +
    `<stop offset="0.55" stop-color="#0a1030"/>` +
    `<stop offset="1" stop-color="#1b1240"/>` +
    `</linearGradient>` +
    nebulaDefs(`${p}-neb`, { freq: 0.0045, seed: 11, r: 0.18, g: 0.65, b: 1.0, alpha: 0.42 }) +
    `<radialGradient id="${p}-planet" cx="0.32" cy="0.28" r="1">` +
    `<stop offset="0" stop-color="#2a3d66"/>` +
    `<stop offset="0.55" stop-color="#121a36"/>` +
    `<stop offset="1" stop-color="#05070f"/>` +
    `</radialGradient>` +
    `<linearGradient id="${p}-rim" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="#7fe9ff" stop-opacity="0.9"/>` +
    `<stop offset="0.5" stop-color="#3fd9ff" stop-opacity="0.15"/>` +
    `<stop offset="1" stop-color="#3fd9ff" stop-opacity="0"/>` +
    `</linearGradient>` +
    `<linearGradient id="${p}-trail" x1="0" y1="0" x2="1" y2="0">` +
    `<stop offset="0" stop-color="#3fd9ff" stop-opacity="0"/>` +
    `<stop offset="1" stop-color="#8ff2ff" stop-opacity="0.9"/>` +
    `</linearGradient>` +
    `<linearGradient id="${p}-hull" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="#3a4a6e"/>` +
    `<stop offset="0.5" stop-color="#131a2e"/>` +
    `<stop offset="1" stop-color="#05070f"/>` +
    `</linearGradient>` +
    glowDefs(`${p}-glow`, 7) +
    glowDefs(`${p}-soft`, 3) +
    vignette(p);

  const layers =
    `<rect width="${W}" height="${H}" fill="url(#${p}-sky)"/>` +
    // nebula clouds (two turbulence passes, screen-ish layering)
    `<rect width="${W}" height="${H}" filter="url(#${p}-neb)" opacity="0.5"/>` +
    stars(rng, 110, H) +
    // gas giant, lower right, lit from upper-left
    `<circle cx="560" cy="452" r="240" fill="url(#${p}-planet)"/>` +
    `<circle cx="560" cy="452" r="240" fill="none" stroke="url(#${p}-rim)" stroke-width="3"/>` +
    `<ellipse cx="560" cy="440" rx="300" ry="54" fill="none" stroke="#6fd9ff" stroke-opacity="0.18" stroke-width="10" transform="rotate(-14 560 440)"/>` +
    `<ellipse cx="560" cy="440" rx="300" ry="54" fill="none" stroke="#bfeaff" stroke-opacity="0.3" stroke-width="2" transform="rotate(-14 560 440)"/>` +
    // atmosphere glow along the limb
    `<circle cx="560" cy="452" r="242" fill="none" stroke="#3fd9ff" stroke-opacity="0.35" stroke-width="6" filter="url(#${p}-glow)"/>` +
    // engine trail streaking in from the left
    `<rect x="20" y="188" width="150" height="3.5" fill="url(#${p}-trail)" filter="url(#${p}-soft)"/>` +
    `<rect x="60" y="189" width="110" height="1.4" fill="#eaffff" opacity="0.9"/>` +
    // interceptor silhouette (nose right)
    `<g>` +
    `<ellipse cx="176" cy="190" rx="14" ry="6" fill="#9ff4ff" filter="url(#${p}-glow)"/>` +
    `<path d="M304 190 L238 175 L180 183 L166 190 L180 197 L238 205 Z" fill="url(#${p}-hull)"/>` +
    `<path d="M304 190 L238 175 L180 183" fill="none" stroke="#8fb8e8" stroke-opacity="0.7" stroke-width="1.2"/>` +
    `<path d="M232 178 L206 146 L194 150 L214 181 Z" fill="url(#${p}-hull)"/>` +
    `<path d="M232 202 L206 234 L194 230 L214 199 Z" fill="url(#${p}-hull)"/>` +
    `<path d="M262 184 L276 188 L262 191 Z" fill="#bfefff" opacity="0.85"/>` +
    `</g>` +
    // distant escorts
    `<g fill="#9fd9ff">` +
    `<circle cx="392" cy="120" r="1.6" opacity="0.9"/>` +
    `<rect x="380" y="119.4" width="12" height="1" fill="url(#${p}-trail)" opacity="0.7"/>` +
    `<circle cx="352" cy="88" r="1.2" opacity="0.7"/>` +
    `<rect x="343" y="87.6" width="9" height="0.8" fill="url(#${p}-trail)" opacity="0.5"/>` +
    `</g>` +
    vignetteRect(p);

  return svgWrap(defs, layers);
}

/* ==========================================================================
 * TURBO TITAN ARENA — floodlit stadium bowl, monster truck catching big air
 * over a row of crushed cars, fireworks over the crowd.
 * ======================================================================== */
function artTitan() {
  const p = 'ka-titan';
  const rng = mulberry32(strSeed('titan'));
  const HZ = 208; // stand rail / dirt line

  // crowd: bands of tiny bright dots above the rail
  const crowdColors = ['#ffce54', '#ff5c8a', '#63e6ff', '#63ff8a', '#ffffff'];
  let crowd = '';
  for (let row = 0; row < 6; row++) {
    const y = HZ - 16 - row * 15;
    for (let i = 0; i < 90; i++) {
      const x = rng() * W;
      const c = crowdColors[Math.floor(rng() * crowdColors.length)];
      crowd += `<circle cx="${x.toFixed(0)}" cy="${(y + (rng() - 0.5) * 7).toFixed(0)}" r="${(1 + rng() * 1.3).toFixed(1)}" fill="${c}" opacity="${(0.25 + rng() * 0.5).toFixed(2)}"/>`;
    }
  }

  // firework bursts in the night sky
  let fireworks = '';
  for (const [fx, fy, fr, fc] of [[112, 52, 26, '#ffce54'], [520, 40, 32, '#ff5c8a'], [430, 84, 18, '#63e6ff']]) {
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      fireworks += `<line x1="${fx}" y1="${fy}" x2="${(fx + Math.cos(a) * fr).toFixed(0)}" y2="${(fy + Math.sin(a) * fr).toFixed(0)}" stroke="${fc}" stroke-opacity="0.75" stroke-width="1.6" stroke-linecap="round"/>`;
    }
    fireworks += `<circle cx="${fx}" cy="${fy}" r="3.2" fill="#fff"/>`;
  }

  const defs =
    `<linearGradient id="${p}-sky" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="#04060f"/>` +
    `<stop offset="0.7" stop-color="#0c1230"/>` +
    `<stop offset="1" stop-color="#1c2740"/>` +
    `</linearGradient>` +
    `<linearGradient id="${p}-dirt" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="#7a5a34"/>` +
    `<stop offset="1" stop-color="#4c3a1c"/>` +
    `</linearGradient>` +
    `<linearGradient id="${p}-truck" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="#4a8aff"/>` +
    `<stop offset="0.6" stop-color="#2a6df4"/>` +
    `<stop offset="1" stop-color="#123a8e"/>` +
    `</linearGradient>` +
    glowDefs(`${p}-glow`, 7) +
    glowDefs(`${p}-soft`, 3) +
    vignette(p);

  const layers =
    `<rect width="${W}" height="${H}" fill="url(#${p}-sky)"/>` +
    fireworks +
    crowd +
    // floodlight masts with hot heads
    `<g>` +
    `<rect x="86" y="18" width="5" height="176" fill="#151b2c"/>` +
    `<rect x="70" y="10" width="38" height="12" rx="3" fill="#fff5d8"/>` +
    `<rect x="70" y="10" width="38" height="12" rx="3" fill="#fff5d8" opacity="0.8" filter="url(#${p}-glow)"/>` +
    `<rect x="548" y="26" width="5" height="168" fill="#151b2c"/>` +
    `<rect x="532" y="18" width="38" height="12" rx="3" fill="#fff5d8"/>` +
    `<rect x="532" y="18" width="38" height="12" rx="3" fill="#fff5d8" opacity="0.8" filter="url(#${p}-glow)"/>` +
    `</g>` +
    // ad-board rail + dirt floor
    `<rect y="${HZ - 10}" width="${W}" height="10" fill="#11141f"/>` +
    `<rect x="20" y="${HZ - 9}" width="70" height="7" fill="#ffce54" opacity="0.8"/>` +
    `<rect x="130" y="${HZ - 9}" width="60" height="7" fill="#ff5c8a" opacity="0.7"/>` +
    `<rect x="250" y="${HZ - 9}" width="80" height="7" fill="#63e6ff" opacity="0.7"/>` +
    `<rect x="400" y="${HZ - 9}" width="64" height="7" fill="#63ff8a" opacity="0.7"/>` +
    `<rect x="520" y="${HZ - 9}" width="76" height="7" fill="#ffce54" opacity="0.8"/>` +
    `<rect y="${HZ}" width="${W}" height="${H - HZ}" fill="url(#${p}-dirt)"/>` +
    // crushed cars to clear
    `<g>` +
    `<rect x="252" y="300" width="88" height="20" rx="7" fill="#8a2a20"/>` +
    `<rect x="264" y="294" width="60" height="10" rx="5" fill="#5c1c14"/>` +
    `<rect x="348" y="302" width="86" height="18" rx="7" fill="#1f6e3c"/>` +
    `<rect x="360" y="296" width="58" height="10" rx="5" fill="#124424"/>` +
    `</g>` +
    // dirt kick behind the launch
    `<ellipse cx="204" cy="308" rx="46" ry="12" fill="#c8a060" opacity="0.35" filter="url(#${p}-glow)"/>` +
    // THE TRUCK — mid-air, nose up, huge wheels
    `<g transform="rotate(-14 330 208)">` +
    `<rect x="270" y="182" width="120" height="34" rx="9" fill="url(#${p}-truck)"/>` +
    `<rect x="298" y="160" width="62" height="30" rx="7" fill="url(#${p}-truck)"/>` +
    `<rect x="304" y="166" width="34" height="17" rx="4" fill="#0e1622"/>` +
    `<rect x="270" y="196" width="120" height="5" fill="#ffa53d"/>` +
    `<rect x="386" y="186" width="7" height="26" rx="2" fill="#ffa53d"/>` +
    `<rect x="386" y="186" width="7" height="26" rx="2" fill="#ffa53d" opacity="0.7" filter="url(#${p}-soft)"/>` +
    // wheels hanging in the air
    `<circle cx="292" cy="228" r="26" fill="#14161c"/>` +
    `<circle cx="292" cy="228" r="12" fill="#b9c2d4"/>` +
    `<circle cx="378" cy="228" r="26" fill="#14161c"/>` +
    `<circle cx="378" cy="228" r="12" fill="#b9c2d4"/>` +
    `</g>` +
    // motion streaks off the launch arc
    `<path d="M 150 296 Q 230 218 300 196" fill="none" stroke="#ffce54" stroke-opacity="0.5" stroke-width="3" stroke-linecap="round" filter="url(#${p}-soft)"/>` +
    `<path d="M 168 306 Q 244 238 306 214" fill="none" stroke="#ffa53d" stroke-opacity="0.3" stroke-width="2" stroke-linecap="round"/>` +
    vignetteRect(p);

  return svgWrap(defs, layers);
}

/* ==========================================================================
 * OBSIDIAN PROTOCOL — a sealed monolith, emerald seam light, fog.
 * ======================================================================== */
function artObsidian() {
  const p = 'ka-obsidian';

  const defs =
    `<linearGradient id="${p}-bg" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="#020604"/>` +
    `<stop offset="0.7" stop-color="#061109"/>` +
    `<stop offset="1" stop-color="#030805"/>` +
    `</linearGradient>` +
    `<linearGradient id="${p}-slab" x1="0" y1="0" x2="1" y2="0">` +
    `<stop offset="0" stop-color="#0d1512"/>` +
    `<stop offset="0.12" stop-color="#050a08"/>` +
    `<stop offset="1" stop-color="#010302"/>` +
    `</linearGradient>` +
    `<linearGradient id="${p}-seam" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="#3dffa8" stop-opacity="0"/>` +
    `<stop offset="0.4" stop-color="#3dffa8"/>` +
    `<stop offset="1" stop-color="#3dffa8" stop-opacity="0.15"/>` +
    `</linearGradient>` +
    nebulaDefs(`${p}-fog`, { freq: 0.008, octaves: 3, seed: 23, r: 0.1, g: 0.5, b: 0.3, alpha: 0.22 }) +
    glowDefs(`${p}-glow`, 9) +
    vignette(p);

  // faint rain streaks
  const rng = mulberry32(strSeed('obsidian'));
  let rain = '';
  for (let i = 0; i < 26; i++) {
    const x = rng() * W;
    const y = rng() * H;
    rain += `<line x1="${x.toFixed(0)}" y1="${y.toFixed(0)}" x2="${(x - 6).toFixed(0)}" y2="${(y + 26).toFixed(0)}" stroke="#9fffd4" stroke-opacity="0.05" stroke-width="1"/>`;
  }

  const layers =
    `<rect width="${W}" height="${H}" fill="url(#${p}-bg)"/>` +
    `<rect width="${W}" height="${H}" filter="url(#${p}-fog)" opacity="0.6"/>` +
    // floor sheen
    `<rect y="298" width="${W}" height="62" fill="#020705"/>` +
    `<ellipse cx="402" cy="304" rx="180" ry="10" fill="#3dffa8" opacity="0.06" filter="url(#${p}-glow)"/>` +
    // the monolith
    `<rect x="356" y="52" width="96" height="252" fill="url(#${p}-slab)"/>` +
    `<rect x="356" y="52" width="96" height="252" fill="none" stroke="#10241a" stroke-width="1"/>` +
    // glowing seam on its lit edge
    `<rect x="354" y="52" width="2.4" height="252" fill="url(#${p}-seam)"/>` +
    `<rect x="352" y="80" width="6" height="220" fill="#3dffa8" opacity="0.28" filter="url(#${p}-glow)"/>` +
    // reflection
    `<rect x="356" y="304" width="96" height="40" fill="#04120b" opacity="0.7"/>` +
    `<rect x="354.5" y="304" width="1.6" height="40" fill="#3dffa8" opacity="0.2"/>` +
    // tiny figure for scale, backlit
    `<g fill="#010403">` +
    `<circle cx="252" cy="272" r="4.6"/>` +
    `<rect x="247.6" y="276" width="9" height="26" rx="3.4"/>` +
    `</g>` +
    `<ellipse cx="252" cy="303" rx="14" ry="2.4" fill="#000" opacity="0.6"/>` +
    rain +
    vignetteRect(p);

  return svgWrap(defs, layers);
}

/* ==========================================================================
 * HALCYON DEEP — abyssal light shafts and a lone submersible.
 * ======================================================================== */
function artHalcyon() {
  const p = 'ka-halcyon';
  const rng = mulberry32(strSeed('halcyon'));

  const defs =
    `<linearGradient id="${p}-sea" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="#07293c"/>` +
    `<stop offset="0.5" stop-color="#031624"/>` +
    `<stop offset="1" stop-color="#01060c"/>` +
    `</linearGradient>` +
    `<linearGradient id="${p}-ray" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="#9fe8ff" stop-opacity="0.32"/>` +
    `<stop offset="1" stop-color="#9fe8ff" stop-opacity="0"/>` +
    `</linearGradient>` +
    `<linearGradient id="${p}-beam" x1="0" y1="0" x2="1" y2="0">` +
    `<stop offset="0" stop-color="#ffe9b0" stop-opacity="0.5"/>` +
    `<stop offset="1" stop-color="#ffe9b0" stop-opacity="0"/>` +
    `</linearGradient>` +
    `<linearGradient id="${p}-hull" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="#1d3242"/>` +
    `<stop offset="0.6" stop-color="#0a141d"/>` +
    `<stop offset="1" stop-color="#04080d"/>` +
    `</linearGradient>` +
    glowDefs(`${p}-glow`, 6) +
    vignette(p);

  // drifting particulate
  let motes = '';
  for (let i = 0; i < 60; i++) {
    motes += `<circle cx="${(rng() * W).toFixed(1)}" cy="${(rng() * H).toFixed(1)}" r="${(0.5 + rng() * 1).toFixed(2)}" fill="#bfe9ff" opacity="${(0.06 + rng() * 0.18).toFixed(2)}"/>`;
  }

  const layers =
    `<rect width="${W}" height="${H}" fill="url(#${p}-sea)"/>` +
    // god rays slanting from the surface
    `<polygon points="120,0 210,0 60,360 -30,360" fill="url(#${p}-ray)"/>` +
    `<polygon points="300,0 350,0 240,360 170,360" fill="url(#${p}-ray)" opacity="0.6"/>` +
    `<polygon points="470,0 505,0 430,360 380,360" fill="url(#${p}-ray)" opacity="0.4"/>` +
    motes +
    // seabed ridge silhouettes
    `<path d="M0 330 L70 300 L150 336 L240 312 L340 344 L470 318 L560 340 L640 322 L640 360 L0 360 Z" fill="#010509"/>` +
    // submersible, nose right, headlight cutting the dark
    `<g>` +
    `<polygon points="404,208 620,178 620,252 404,240" fill="url(#${p}-beam)"/>` +
    `<ellipse cx="356" cy="222" rx="52" ry="20" fill="url(#${p}-hull)"/>` +
    `<ellipse cx="356" cy="214" rx="50" ry="12" fill="#22394d" opacity="0.5"/>` +
    `<rect x="322" y="196" width="26" height="14" rx="6" fill="url(#${p}-hull)"/>` +
    `<circle cx="376" cy="218" r="4.5" fill="#ffd98a"/>` +
    `<circle cx="376" cy="218" r="7" fill="#ffd98a" opacity="0.55" filter="url(#${p}-glow)"/>` +
    `<circle cx="352" cy="222" r="3" fill="#8adfff" opacity="0.9"/>` +
    `<circle cx="336" cy="224" r="2.4" fill="#8adfff" opacity="0.7"/>` +
    `</g>` +
    // rising bubbles
    `<g fill="none" stroke="#bfe9ff" stroke-opacity="0.25">` +
    `<circle cx="310" cy="186" r="2.2"/><circle cx="316" cy="164" r="1.6"/><circle cx="308" cy="140" r="1.2"/>` +
    `</g>` +
    vignetteRect(p);

  return svgWrap(defs, layers);
}

/* ==========================================================================
 * VECTOR SIEGE — holographic war-table: wireframe terrain, amber threat.
 * ======================================================================== */
function artVector() {
  const p = 'ka-vector';

  const defs =
    `<linearGradient id="${p}-bg" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="#04070f"/>` +
    `<stop offset="1" stop-color="#0b1322"/>` +
    `</linearGradient>` +
    `<linearGradient id="${p}-fade" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="#39c4d8" stop-opacity="0"/>` +
    `<stop offset="1" stop-color="#39c4d8" stop-opacity="0.5"/>` +
    `</linearGradient>` +
    glowDefs(`${p}-glow`, 7) +
    vignette(p);

  // holo terrain: perspective wireframe converging on (320,150)
  let wire = '';
  const HZ = 150;
  for (let i = -10; i <= 10; i++) {
    wire += `<line x1="320" y1="${HZ}" x2="${320 + i * 90}" y2="${H + 30}" stroke="#39c4d8" stroke-opacity="0.14" stroke-width="1"/>`;
  }
  for (let i = 1; i <= 9; i++) {
    const y = HZ + Math.pow(i / 9, 1.9) * (H - HZ + 20);
    wire += `<line x1="0" y1="${y.toFixed(1)}" x2="${W}" y2="${y.toFixed(1)}" stroke="#39c4d8" stroke-opacity="${(0.06 + i * 0.02).toFixed(2)}" stroke-width="1"/>`;
  }

  const layers =
    `<rect width="${W}" height="${H}" fill="url(#${p}-bg)"/>` +
    `<rect y="${HZ}" width="${W}" height="${H - HZ}" fill="url(#${p}-fade)" opacity="0.25"/>` +
    wire +
    // horizon glow line
    `<line x1="0" y1="${HZ}" x2="${W}" y2="${HZ}" stroke="#39c4d8" stroke-opacity="0.5" stroke-width="1.4" filter="url(#${p}-glow)"/>` +
    // the threat: amber wireframe obelisk rising from the grid
    `<g fill="none" stroke="#ffb347" stroke-width="1.6">` +
    `<polygon points="320,86 268,236 372,236" stroke-opacity="0.95"/>` +
    `<polygon points="320,86 296,236 344,236" stroke-opacity="0.5"/>` +
    `<line x1="320" y1="86" x2="320" y2="236" stroke-opacity="0.35"/>` +
    `</g>` +
    `<polygon points="320,86 268,236 372,236" fill="#ffb347" opacity="0.06"/>` +
    `<circle cx="320" cy="86" r="3" fill="#ffd98a"/>` +
    `<circle cx="320" cy="86" r="6" fill="#ffb347" opacity="0.5" filter="url(#${p}-glow)"/>` +
    // targeting reticle locked on
    `<g fill="none" stroke="#ff6a4d" stroke-opacity="0.85" stroke-width="1.3">` +
    `<circle cx="320" cy="168" r="64"/>` +
    `<circle cx="320" cy="168" r="70" stroke-opacity="0.3"/>` +
    `<line x1="320" y1="94" x2="320" y2="112"/>` +
    `<line x1="320" y1="224" x2="320" y2="242"/>` +
    `<line x1="246" y1="168" x2="264" y2="168"/>` +
    `<line x1="376" y1="168" x2="394" y2="168"/>` +
    `</g>` +
    // data glyph rows, upper corners
    `<g fill="#39c4d8" opacity="0.5" font-family="monospace" font-size="9">` +
    `<text x="18" y="26">SIEGE-GRID // SECTOR 07</text>` +
    `<text x="18" y="40" opacity="0.6">THREAT CLASS: OMEGA</text>` +
    `<text x="500" y="26" fill="#ff6a4d">LOCK 98.4%</text>` +
    `</g>` +
    vignetteRect(p);

  return svgWrap(defs, layers);
}

/* ========================================================================== */

const GENERATORS = {
  astro: artAstro,
  titan: artTitan,
  obsidian: artObsidian,
  halcyon: artHalcyon,
  vector: artVector,
};

/** Key-art svg string for a registry id (falls back to the astro vista). */
export function keyArt(id) {
  const gen = GENERATORS[id] || artAstro;
  return gen();
}

/** Small Arcade Edge chevron mark for headers / splash (inherits size). */
export function brandMark(size = 30) {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${size}" height="${size}" aria-hidden="true">` +
    `<defs><linearGradient id="bm-g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="#63e6ff"/><stop offset="1" stop-color="#b266ff"/>` +
    `</linearGradient></defs>` +
    `<g fill="url(#bm-g)">` +
    `<polygon points="256,103 303,103 176,409 129,409"/>` +
    `<polygon points="256,103 303,103 383,409 336,409"/>` +
    `<polygon points="205.5,311.7 306.5,311.7 324,353.4 188,353.4"/>` +
    `</g></svg>`
  );
}
