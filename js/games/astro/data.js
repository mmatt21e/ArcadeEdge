/* ============================================================================
 * Astro Blaster Elite — data.js
 * ----------------------------------------------------------------------------
 * Pure data + balance math. No THREE, no DOM — everything here is numbers:
 * field geometry, enemy stat blocks, wave composition, upgrade tracks, hull
 * variants, the rival roster, daily-challenge modifiers, and achievements.
 * Tuning lives HERE so the sim code stays readable.
 * ========================================================================== */

/* ---- playfield (world units) --------------------------------------------- */
// X: lateral. Y: depth toward the enemy (player near y≈0, spawns at spawnY).
// Z: height off the play plane (ships fly at z = 0).

export const FIELD = {
  xMin: -26,
  xMax: 26,
  yMin: 0, // player forward limit is separate (PLAYER.yMax)
  spawnY: 78,
  killY: -8, // enemies/bullets past this are culled (they "got through")
};

/* ---- player baselines ----------------------------------------------------- */

export const PLAYER = {
  yMin: 0,
  yMax: 24, // top-down view opens up more vertical maneuvering room
  baseHp: 3,
  baseDamage: 6,
  baseRof: 7.0, // shots per second
  bulletSpeed: 60,
  baseAccel: 150,
  baseMaxSpeed: 27,
  drag: 5.2, // exponential damping lambda
  radius: 1.15, // hit sphere (deliberately small — shmup convention)
  grazeRadius: 3.7, // near-miss detection for score trickle
  invulnAfterHit: 1.6, // seconds
  novaRadius: 40,
  novaDamage: 90,
};

/* ---- enemy stat blocks ----------------------------------------------------
 * hp/speed are wave-1 values; scaled by difficulty multipliers at spawn.
 * alloy: [min,max] salvage dropped. fireEvery: mean seconds between shots.
 * ------------------------------------------------------------------------- */

// Hitboxes track the 1.5× visual scale (kept slightly INSIDE the artwork so
// hits always feel earned; the player's own hit sphere stays small, per
// shmup convention).
export const ENEMIES = {
  drone: {
    hp: 10, speed: 6.8, radius: 1.7, score: 100, alloy: [1, 2],
    fireEvery: 4.6, bulletSpeed: 17, color: 0xff4d6a,
  },
  striker: {
    hp: 14, speed: 17, radius: 1.55, score: 190, alloy: [2, 3],
    fireEvery: 0, bulletSpeed: 24, color: 0xff9a3d, // fires once, aimed, mid-swoop
  },
  warden: {
    hp: 64, speed: 3.4, radius: 2.9, score: 460, alloy: [4, 6],
    fireEvery: 2.6, bulletSpeed: 15, color: 0xc44dff,
  },
  lancer: {
    hp: 22, speed: 9, radius: 1.7, score: 280, alloy: [2, 4],
    fireEvery: 0, bulletSpeed: 0, color: 0x4dff9d, // its body IS the attack
    dashSpeed: 46, telegraph: 0.75,
  },
  seeder: {
    hp: 34, speed: 5.5, radius: 2.4, score: 340, alloy: [3, 5],
    fireEvery: 2.9, bulletSpeed: 0, color: 0xffd24d, // "fire" = lay a mine
  },
  mine: {
    hp: 6, speed: 5.5, radius: 1.15, score: 40, alloy: [0, 1],
    fireEvery: 0, bulletSpeed: 13, color: 0xff8a3d,
    fuseRadius: 3.8, // proximity detonation distance
  },
};

export const BOSS = {
  name: 'GATE SENTINEL',
  baseHp: 950,
  radius: 6.4,
  holdY: 52,
  score: 5200,
  alloy: [110, 150],
  coreOpenEvery: 7.5, // seconds between weak-point windows
  coreOpenFor: 3.2,
  coreDamageMul: 2.6, // damage multiplier while core is open
  armorDamageMul: 0.25,
  bulletSpeed: 19,
};

/* ---- difficulty curves ---------------------------------------------------- */

export function difficultyFor(wave, elite) {
  const w = wave - 1;
  const d = {
    hpMul: 1 + w * 0.085,
    speedMul: Math.min(1.8, 1 + w * 0.022),
    fireMul: Math.min(2.2, 1 + w * 0.05), // multiplies fire FREQUENCY
    bulletMul: Math.min(1.7, 1 + w * 0.03),
    scoreMul: 1,
  };
  if (elite) {
    d.hpMul *= 1.5;
    d.speedMul *= 1.15;
    d.fireMul *= 1.3;
    d.bulletMul *= 1.15;
    d.scoreMul = 1.6;
  }
  return d;
}

export const BOSS_EVERY = 5; // waves 5, 10, 15… are boss waves

/* ---- wave generation -------------------------------------------------------
 * makeWave(n, rng) → { boss } or { spawns: [{ t, type, x, opts }] }
 * `t` is seconds after the wave banner. Formations are deterministic given
 * the rng stream (which the daily challenge seeds).
 * ------------------------------------------------------------------------- */

const lerp = (a, b, t) => a + (b - a) * t;

function lineFormation(spawns, t0, type, count, rng) {
  const span = lerp(22, 46, rng()); // wider spacing for the larger hulls
  const x0 = lerp(FIELD.xMin + 6, FIELD.xMax - 6 - span * 0, rng()) - span / 2;
  for (let i = 0; i < count; i++) {
    spawns.push({ t: t0 + i * 0.22, type, x: clampX(x0 + (i / Math.max(1, count - 1)) * span) });
  }
  return t0 + count * 0.22 + 1.2;
}

function veeFormation(spawns, t0, type, count, rng) {
  const cx = lerp(-10, 10, rng());
  const gap = 4.6; // wider spacing for the larger hulls
  spawns.push({ t: t0, type, x: clampX(cx) });
  for (let i = 1; i <= Math.floor((count - 1) / 2); i++) {
    spawns.push({ t: t0 + i * 0.16, type, x: clampX(cx - i * gap) });
    spawns.push({ t: t0 + i * 0.16, type, x: clampX(cx + i * gap) });
  }
  return t0 + count * 0.2 + 1.4;
}

function sweepFormation(spawns, t0, type, count, rng) {
  // strikers pouring in from one flank
  const fromLeft = rng() < 0.5;
  for (let i = 0; i < count; i++) {
    spawns.push({
      t: t0 + i * 0.34,
      type,
      x: fromLeft ? FIELD.xMin - 2 : FIELD.xMax + 2,
      opts: { fromLeft },
    });
  }
  return t0 + count * 0.34 + 1.6;
}

function pairFlank(spawns, t0, type, rng) {
  const inset = lerp(5, 10, rng());
  spawns.push({ t: t0, type, x: FIELD.xMin + inset });
  spawns.push({ t: t0 + 0.3, type, x: FIELD.xMax - inset });
  return t0 + 2.2;
}

const clampX = (x) => Math.max(FIELD.xMin + 2, Math.min(FIELD.xMax - 2, x));

export function makeWave(n, rng) {
  if (n % BOSS_EVERY === 0) return { boss: true };

  const spawns = [];
  let t = 0.6;
  // total hostile budget grows, capped so late waves are dense not infinite
  let budget = Math.min(30, 6 + Math.floor(n * 2.2));

  while (budget > 0) {
    const roll = rng();
    if (n >= 6 && budget >= 5 && roll > 0.82) {
      t = pairFlank(spawns, t, 'seeder', rng);
      budget -= 5;
    } else if (n >= 4 && budget >= 6 && roll > 0.64) {
      t = pairFlank(spawns, t, 'warden', rng);
      budget -= 6;
    } else if (n >= 3 && budget >= 3 && roll > 0.48) {
      const c = Math.min(3, Math.max(2, Math.floor(budget / 2)));
      t = veeFormation(spawns, t, 'lancer', c, rng);
      budget -= c * 2;
    } else if (n >= 2 && budget >= 3 && roll > 0.30) {
      const c = Math.min(5, Math.max(3, Math.floor(budget / 1.5)));
      t = sweepFormation(spawns, t, 'striker', c, rng);
      budget -= c;
    } else {
      const c = Math.min(6, Math.max(3, budget));
      t = (rng() < 0.5 ? lineFormation : veeFormation)(spawns, t, 'drone', c, rng);
      budget -= c;
    }
  }

  spawns.sort((a, b) => a.t - b.t);
  return { spawns };
}

/* ---- upgrade tracks (persistent, bought with alloy) ----------------------- */

export const UPGRADES = [
  {
    key: 'cannons',
    name: 'Cannon Output',
    desc: '+25% bolt damage per stage.',
    costs: [60, 150, 300, 520, 800],
  },
  {
    key: 'firerate',
    name: 'Cycler Coils',
    desc: '+14% fire rate per stage.',
    costs: [70, 170, 340, 560, 860],
  },
  {
    key: 'hull',
    name: 'Hull Integrity',
    desc: '+1 hull segment per stage.',
    costs: [90, 220, 430, 700],
  },
  {
    key: 'engine',
    name: 'Vector Thrusters',
    desc: '+11% thrust and top speed per stage.',
    costs: [80, 190, 380, 620],
  },
  {
    key: 'nova',
    name: 'Nova Capacitors',
    desc: '+1 stored Nova charge per stage.',
    costs: [240, 640],
  },
  {
    key: 'magnet',
    name: 'Salvage Lattice',
    desc: 'Wider salvage pull, +8% alloy value per stage.',
    costs: [70, 160, 320],
  },
];

/* ---- hull variants (unlockable ships; meaningfully different) ------------- */

export const HULLS = [
  {
    id: 'vanguard',
    name: 'SF-01 VANGUARD',
    role: 'Balanced strike frame',
    desc: 'The workhorse of the Meridian picket line. No vices.',
    unlock: { type: 'default' },
    accent: 0x3fd9ff,
    mods: {},
  },
  {
    id: 'specter',
    name: 'SF-07 SPECTER',
    role: 'Interceptor',
    desc: '+30% thrust, +20% fire rate. One less hull segment. For pilots who dodge.',
    unlock: { type: 'achievement', id: 'boss_1', hint: 'Defeat the Gate Sentinel' },
    accent: 0xb266ff,
    mods: { speed: 1.3, rof: 1.2, hp: -1 },
  },
  {
    id: 'bastion',
    name: 'SF-12 BASTION',
    role: 'Assault frame',
    desc: 'Triple spread cannons, +2 hull segments, −20% thrust. A moving wall.',
    unlock: { type: 'achievement', id: 'wave_10', hint: 'Reach wave 10' },
    accent: 0xffb347,
    mods: { hp: 2, speed: 0.8, spread: true, damage: 0.8 },
  },
];

/**
 * Resolve final ship stats from hull + upgrade levels.
 * lvls: { cannons, firerate, hull, engine, nova, magnet } (0-based counts)
 */
export function shipStats(hullId, lvls) {
  const hull = HULLS.find((h) => h.id === hullId) || HULLS[0];
  const m = hull.mods;
  return {
    damage: PLAYER.baseDamage * (1 + 0.25 * (lvls.cannons || 0)) * (m.damage || 1),
    rof: PLAYER.baseRof * (1 + 0.14 * (lvls.firerate || 0)) * (m.rof || 1),
    maxHp: Math.max(1, PLAYER.baseHp + (lvls.hull || 0) + (m.hp || 0)),
    accel: PLAYER.baseAccel * (1 + 0.11 * (lvls.engine || 0)) * (m.speed || 1),
    maxSpeed: PLAYER.baseMaxSpeed * (1 + 0.11 * (lvls.engine || 0)) * (m.speed || 1),
    novaMax: 1 + (lvls.nova || 0),
    magnetRadius: 4.5 * (1 + 0.45 * (lvls.magnet || 0)),
    alloyMul: 1 + 0.08 * (lvls.magnet || 0),
    spread: !!m.spread,
    accent: hull.accent,
  };
}

/* ---- rival roster ----------------------------------------------------------
 * The local leaderboard is seeded with these pilots. Their displayed score
 * is max(floor, skill × playerBest) — so the board is alive on day one and
 * keeps pace as the player improves. VOSKHOD stays just out of reach until
 * the player has a truly great run.
 * ------------------------------------------------------------------------- */

export const RIVALS = [
  { name: 'Irina Malakhova', callsign: 'VOSKHOD', skill: 1.30, floor: 42000 },
  { name: 'Ash Okonkwo-Bell', callsign: 'DUNE', skill: 1.16, floor: 35500 },
  { name: 'Rafael Vasquez', callsign: 'CENOTAPH', skill: 1.06, floor: 29800 },
  { name: 'Mirei Tanaka', callsign: 'HALCYON', skill: 0.97, floor: 24600 },
  { name: 'Tomas Eck', callsign: 'GRAYLINE', skill: 0.87, floor: 19400 },
  { name: 'Sable Ruiz', callsign: 'PALE FIRE', skill: 0.75, floor: 15800 },
  { name: 'Jonah Whitlock', callsign: 'ANTIPODE', skill: 0.62, floor: 11200 },
  { name: 'Petra Voss', callsign: 'LOWLIGHT', skill: 0.50, floor: 7600 },
  { name: 'Dev Chauhan', callsign: 'EMBER', skill: 0.38, floor: 4200 },
];

export function rivalBoard(playerBest) {
  return RIVALS.map((r) => ({
    ...r,
    score: Math.round(Math.max(r.floor, r.skill * playerBest)),
  })).sort((a, b) => b.score - a.score);
}

/* ---- daily challenge modifiers -------------------------------------------- */

export const DAILY_MODS = [
  {
    id: 'volatile',
    label: 'VOLATILE CORES',
    desc: 'Destroyed enemies detonate, damaging nearby hostiles. Chain reactions pay.',
  },
  {
    id: 'tempest',
    label: 'TEMPEST PROTOCOL',
    desc: 'All hostiles move 25% faster. Score ×1.25.',
  },
  {
    id: 'swarm',
    label: 'SWARM DIRECTIVE',
    desc: 'Half hull strength on hostiles — but half again as many of them.',
  },
  {
    id: 'ironclad',
    label: 'IRONCLAD ADVANCE',
    desc: 'Hostiles carry 40% more hull. Salvage yield ×1.5.',
  },
];

export function dailyModFor(seed) {
  return DAILY_MODS[seed % DAILY_MODS.length];
}

/* ---- achievements ----------------------------------------------------------
 * Checked by the game after relevant events; shown as shared toasts and
 * persisted under store key 'ach.<id>'. Two of them gate hull unlocks.
 * ------------------------------------------------------------------------- */

export const ACHIEVEMENTS = [
  { id: 'first_blood', label: 'First Contact', desc: 'Destroy your first hostile.' },
  { id: 'combo_x8', label: 'Cold Streak', desc: 'Reach a ×8 score multiplier.' },
  { id: 'boss_1', label: 'Gatebreaker', desc: 'Defeat the Gate Sentinel. Unlocks the SF-07 Specter and Elite mode.' },
  { id: 'wave_10', label: 'Deep Picket', desc: 'Reach wave 10. Unlocks the SF-12 Bastion.' },
  { id: 'score_50k', label: 'Ace of the Gate', desc: 'Score 50,000 in one run.' },
  { id: 'score_150k', label: 'Meridian Legend', desc: 'Score 150,000 in one run.' },
  { id: 'untouchable', label: 'Untouchable', desc: 'Clear three consecutive waves without taking a hit.' },
  { id: 'daily_run', label: 'Standing Orders', desc: 'Complete a daily challenge run.' },
  { id: 'hoarder', label: 'Quartermaster', desc: 'Collect 2,000 lifetime alloy.' },
];

/* ---- misc tuning ----------------------------------------------------------- */

export const COMBO = {
  step: 0.5, // multiplier gained per tier
  killsPerTier: 7, // kills to advance a tier
  max: 8,
};

export const ELITE = { id: 'elite', label: 'ELITE', scoreMul: 1.6 };

export const PICKUPS = {
  dropChance: 0.055, // chance per kill of a utility powerup (alloy always drops)
  kinds: ['shield', 'rapid', 'nova'],
  rapidDuration: 7,
  rapidRofMul: 1.7,
  driftSpeed: 6.5,
  life: 13,
};

/* ---- weapon power system ---------------------------------------------------
 * Kills randomly release weapon powerups that tier the player's guns up for
 * the REST OF THE RUN (classic shmup power chain; resets next launch):
 *   L0  hull default (twin alternating / Bastion 3-way)
 *   L1  twin simultaneous streams
 *   L2  + center stream (Bastion: 5-way)
 *   L3  + angled side shots
 *   L4  + 30% bolt damage (max output)
 * A pity ramp guarantees drops keep coming; at max level, weapon drops
 * convert to bonus alloy.
 * ------------------------------------------------------------------------- */

export const WEAPON = {
  max: 4,
  baseChance: 0.06, // per-kill drop chance…
  pityRamp: 0.004, // …growing per kill since the last weapon drop
  maxedAlloy: 15, // consolation salvage when already at max
  maxDamageMul: 1.3,
};
