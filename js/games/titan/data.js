/* ============================================================================
 * Turbo Titan Arena — data.js
 * ----------------------------------------------------------------------------
 * Pure data + balance math. No THREE, no DOM — everything here is numbers:
 * arena definitions and prop layouts, truck stat blocks, rival AI tuning,
 * upgrade tracks, the rival roster (with taunts), daily modifiers, trick and
 * combo scoring, callout copy, and achievements. Tuning lives HERE so the
 * sim code stays readable.
 * ========================================================================== */

/* ---- arena (world units, ground plane = XZ, Y is up) ---------------------- */

export const ARENA = {
  radius: 84, // playable floor radius; the wall ring sits here
  wallBounce: 0.55, // velocity kept after hitting the wall
  gravity: 34,
};

/* ---- player truck baselines ------------------------------------------------ */

export const TRUCK = {
  baseHp: 100,
  accel: 34,
  maxSpeed: 32,
  reverseMax: 12,
  steer: 2.3, // rad/s at full lock (scaled down at low speed)
  drag: 0.9, // exponential damping lambda
  radius: 2.9, // collision circle
  boostAccelMul: 1.8,
  boostSpeedMul: 1.45,
  boostMax: 100,
  boostDrain: 34, // per second while held
  boostRegen: 4, // passive trickle
  driftBoostRegen: 26, // extra regen while drifting at speed
  ramBase: 26, // damage scalar: impactSpeed/10 * ramBase-ish
  selfRam: 0.32, // fraction of dealt ram damage taken back
  launchPower: 0.7, // ramp exit: vy = speed * slope * launchPower
  airSteer: 4.2, // yaw rate in air (spins)
  airPitch: 5.6, // pitch rate in air (flips — a boosted ramp hit fits one full flip)
  slamSpeed: 55, // downward velocity of an air slam
  invulnAfterHit: 0.5,
};

/* ---- trucks (unlockable, meaningfully different) --------------------------- */

export const TRUCKS = [
  {
    id: 'brawler',
    name: 'TT-8 BRAWLER',
    role: 'All-round wrecker',
    desc: 'The people’s champion. Even power, even armor, always fun.',
    unlock: { type: 'default' },
    accent: 0xffa53d,
    body: 0x2a6df4,
    mods: {},
  },
  {
    id: 'viper',
    name: 'VX-1 VIPER',
    role: 'Speed demon',
    desc: '+20% top speed, +30% boost recharge. Paper armor. Never lift.',
    unlock: { type: 'achievement', id: 'boss_1', hint: 'Wreck the MegaTitan' },
    accent: 0x63ff8a,
    body: 0x18d06a,
    mods: { speed: 1.2, accel: 1.15, boostRegen: 1.3, hp: 0.75, mass: 0.85 },
  },
  {
    id: 'mammoth',
    name: 'M-90 MAMMOTH',
    role: 'Rolling fortress',
    desc: '+40% armor, +50% ram damage, −15% speed. You ARE the hazard.',
    unlock: { type: 'achievement', id: 'round_6', hint: 'Reach round 6' },
    accent: 0xff5c8a,
    body: 0xc42d5a,
    mods: { hp: 1.4, ram: 1.5, speed: 0.85, steer: 0.9, mass: 1.4 },
  },
];

/* ---- upgrade tracks (persistent, bought with scrap) ------------------------ */

export const UPGRADES = [
  {
    key: 'engine',
    name: 'Nitro V12',
    desc: '+6% top speed and acceleration per stage.',
    costs: [50, 120, 260, 450, 700],
  },
  {
    key: 'armor',
    name: 'Plate Armor',
    desc: '+15 max hull per stage.',
    costs: [60, 140, 300, 520],
  },
  {
    key: 'boost',
    name: 'Boost Tank',
    desc: '+20% boost capacity per stage.',
    costs: [50, 110, 240, 420],
  },
  {
    key: 'ram',
    name: 'Ram Plates',
    desc: '+18% ram damage per stage.',
    costs: [70, 160, 340, 560],
  },
  {
    key: 'suspension',
    name: 'Sky Springs',
    desc: '+8% launch power, +12% air control per stage.',
    costs: [60, 150, 320],
  },
  {
    key: 'hype',
    name: 'Hype Module',
    desc: '+0.6s combo window, +6% trick score per stage.',
    costs: [80, 200, 400],
  },
];

/**
 * Resolve final truck stats from truck + upgrade levels.
 * lvls: { engine, armor, boost, ram, suspension, hype } (0-based counts)
 */
export function truckStats(truckId, lvls) {
  const t = TRUCKS.find((x) => x.id === truckId) || TRUCKS[0];
  const m = t.mods;
  const eng = 1 + 0.06 * (lvls.engine || 0);
  return {
    maxHp: Math.round(TRUCK.baseHp * (m.hp || 1)) + 15 * (lvls.armor || 0),
    accel: TRUCK.accel * eng * (m.accel || 1),
    maxSpeed: TRUCK.maxSpeed * eng * (m.speed || 1),
    steer: TRUCK.steer * (m.steer || 1),
    mass: m.mass || 1,
    boostMax: TRUCK.boostMax * (1 + 0.2 * (lvls.boost || 0)),
    boostRegenMul: m.boostRegen || 1,
    ram: TRUCK.ramBase * (1 + 0.18 * (lvls.ram || 0)) * (m.ram || 1),
    launchPower: TRUCK.launchPower * (1 + 0.08 * (lvls.suspension || 0)),
    airControl: 1 + 0.12 * (lvls.suspension || 0),
    comboWindow: 4 + 0.6 * (lvls.hype || 0),
    trickMul: 1 + 0.06 * (lvls.hype || 0),
    accent: t.accent,
    body: t.body,
  };
}

/* ---- rival trucks ----------------------------------------------------------
 * hp/speed are round-1 values; scaled by difficulty at spawn. Rivals cruise
 * between waypoints, periodically lock on and charge the player, and shy off
 * after a hard hit.
 * ------------------------------------------------------------------------- */

export const RIVAL = {
  hp: 62,
  maxSpeed: 24,
  accel: 22,
  steer: 1.9,
  radius: 2.9,
  mass: 1,
  ram: 16, // damage scalar vs the player
  score: 1000,
  scrap: [8, 14],
  chargeEvery: [3.5, 6.5], // seconds between charge attempts
  chargeFor: 2.6,
  retreatFor: 1.6,
};

export const BOSS = {
  name: 'MEGATITAN',
  hp: 900,
  maxSpeed: 20,
  accel: 16,
  steer: 1.25,
  radius: 5.2,
  mass: 3.2,
  ram: 30,
  score: 8000,
  scrap: [120, 160],
  slamEvery: [7, 10], // leap-slam windup cadence
  slamRadius: 15, // shockwave damage radius (jump to dodge)
  slamDamage: 22,
  scale: 1.9,
};

export const BOSS_EVERY = 4; // rounds 4, 8, 12… are champion rounds

/* ---- difficulty ------------------------------------------------------------ */

export function difficultyFor(round, championship) {
  const r = round - 1;
  const d = {
    hpMul: 1 + r * 0.16,
    speedMul: Math.min(1.5, 1 + r * 0.045),
    aggroMul: Math.min(2.2, 1 + r * 0.1), // charge frequency
    scoreMul: 1,
  };
  if (championship) {
    d.hpMul *= 1.5;
    d.speedMul *= 1.15;
    d.aggroMul *= 1.35;
    d.scoreMul = 1.6;
  }
  return d;
}

/**
 * Round plan: quota of rivals to wreck, concurrent cap, or a boss round.
 */
export function makeRound(n) {
  if (n % BOSS_EVERY === 0) {
    return { boss: true, quota: 1, concurrent: Math.min(2, 1 + Math.floor(n / 8)) };
  }
  return {
    boss: false,
    quota: Math.min(10, 2 + n),
    concurrent: Math.min(4, 2 + Math.floor(n / 3)),
  };
}

/* ---- arenas ----------------------------------------------------------------
 * Three venues rotating per round. Each declares a palette (used by world.js
 * to bake ground/stand textures) and a prop layout generator. Props:
 *   car    — crushable sedan (big score, squashes flat)
 *   crate  — breakable box (debris)
 *   barrel — explosive; blast launches trucks and chains
 *   ramp   — oriented launch ramp (the trick economy)
 *   pad    — bounce pad, fixed super-launch
 *   oil    — slick circle, loose grip
 *   pylon  — shock pylon, zaps trucks that linger close
 * ------------------------------------------------------------------------- */

export const ARENAS = [
  {
    id: 'thunderdome',
    name: 'THUNDERDOME',
    tag: 'Saturday night main event',
    palette: {
      dirt: '#7a5a34', dirtDark: '#5d431f', line: '#ffce54',
      stand: '#1c2740', crowd: ['#ffce54', '#ff5c8a', '#63e6ff', '#63ff8a', '#ffffff'],
      sky: 0x0a1026, glow: 0xffa53d, fog: 0x0c1230,
    },
    layout(rng) {
      const props = [];
      const R = ARENA.radius;
      // ring of crushable cars around the center
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + rng() * 0.3;
        props.push({ kind: 'car', x: Math.cos(a) * R * 0.3, z: Math.sin(a) * R * 0.3, rot: a + Math.PI / 2 });
      }
      // four big ramps facing the center (jump the car ring)
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        props.push({ kind: 'ramp', x: Math.cos(a) * R * 0.55, z: Math.sin(a) * R * 0.55, rot: faceCenter(a) });
      }
      scatter(props, 'crate', 14, R * 0.42, R * 0.86, rng);
      scatter(props, 'barrel', 6, R * 0.46, R * 0.8, rng);
      return props;
    },
  },
  {
    id: 'scrapyard',
    name: 'SCRAPYARD SMASH',
    tag: 'Everything here is already broken',
    palette: {
      dirt: '#6d5c2e', dirtDark: '#4c3e1b', line: '#ffb03d',
      stand: '#26221c', crowd: ['#ffb03d', '#ff6a4d', '#e8edf6', '#63e6ff', '#ffce54'],
      sky: 0x120e08, glow: 0xff8a3d, fog: 0x171208,
    },
    layout(rng) {
      const props = [];
      const R = ARENA.radius;
      // barrel clusters — chain explosions are the arena gimmick
      for (let c = 0; c < 5; c++) {
        const a = rng() * Math.PI * 2;
        const r = R * (0.32 + rng() * 0.43);
        const cx = Math.cos(a) * r;
        const cz = Math.sin(a) * r;
        for (let i = 0; i < 3; i++) {
          props.push({ kind: 'barrel', x: cx + (rng() - 0.5) * 6, z: cz + (rng() - 0.5) * 6 });
        }
      }
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + rng();
        props.push({ kind: 'ramp', x: Math.cos(a) * R * 0.5, z: Math.sin(a) * R * 0.5, rot: faceCenter(a) });
        props.push({ kind: 'oil', x: Math.cos(a + 1.0) * R * 0.36, z: Math.sin(a + 1.0) * R * 0.36, r: 8 });
      }
      scatter(props, 'car', 6, R * 0.21, R * 0.71, rng);
      scatter(props, 'crate', 16, R * 0.25, R * 0.86, rng);
      return props;
    },
  },
  {
    id: 'neon',
    name: 'NEON HEIGHTS',
    tag: 'Rooftop showdown over the city',
    palette: {
      dirt: '#232a44', dirtDark: '#161c33', line: '#63e6ff',
      stand: '#141a30', crowd: ['#63e6ff', '#ff5c8a', '#b266ff', '#63ff8a', '#ffffff'],
      sky: 0x070a1a, glow: 0x63e6ff, fog: 0x0a0e22,
    },
    layout(rng) {
      const props = [];
      const R = ARENA.radius;
      // bounce pads — this arena is about air
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2 + rng() * 0.4;
        const r = R * (0.25 + rng() * 0.4);
        props.push({ kind: 'pad', x: Math.cos(a) * r, z: Math.sin(a) * r });
      }
      // shock pylons guarding the middle
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.5;
        props.push({ kind: 'pylon', x: Math.cos(a) * R * 0.18, z: Math.sin(a) * R * 0.18, r: 6 });
      }
      for (let i = 0; i < 3; i++) {
        const a = rng() * Math.PI * 2;
        props.push({ kind: 'ramp', x: Math.cos(a) * R * 0.6, z: Math.sin(a) * R * 0.6, rot: faceCenter(a) });
      }
      scatter(props, 'car', 7, R * 0.36, R * 0.79, rng);
      scatter(props, 'crate', 11, R * 0.32, R * 0.82, rng);
      return props;
    },
  },
];

// Heading convention is dir = (sin θ, cos θ); a ramp at polar angle `a`
// pointing at the arena center therefore needs θ = atan2(-cos a, -sin a).
const faceCenter = (a) => Math.atan2(-Math.cos(a), -Math.sin(a));

function scatter(props, kind, count, rMin, rMax, rng) {
  for (let i = 0; i < count; i++) {
    const a = rng() * Math.PI * 2;
    const r = rMin + rng() * (rMax - rMin);
    props.push({ kind, x: Math.cos(a) * r, z: Math.sin(a) * r, rot: rng() * Math.PI * 2 });
  }
}

export const arenaForRound = (n) => ARENAS[(n - 1) % ARENAS.length];

/* ---- props ----------------------------------------------------------------- */

export const PROPS = {
  car: { radius: 3.0, hp: 1, score: 150, scrap: [1, 2] },
  crate: { radius: 1.3, hp: 1, score: 40, scrap: [0, 1] },
  barrel: {
    radius: 1.1, hp: 1, score: 80, scrap: [0, 1],
    blastRadius: 9, blastDamage: 16, blastLaunch: 17,
  },
  ramp: { radius: 4.6, width: 7.5, slope: 0.62, minSpeed: 12 },
  pad: { radius: 2.6, launch: 27 },
  oil: {},
  pylon: { radius: 1.2, zapRadius: 6, dps: 9 },
};

/* ---- scoring / tricks / combos --------------------------------------------- */

export const SCORE = {
  wreck: 1000,
  chainWindow: 3.0, // seconds between wrecks that chain
  chainBonus: 500, // extra per chain step
  crush: 150, // handled per-prop above; this is the floor
  nearMiss: 60,
  nearMissBoost: 14, // boost meter refill on a near-miss
  airPerSec: 220, // BIG AIR: points per airborne second past the threshold
  airThreshold: 0.55,
  flip: 500, // per full flip (front or back)
  spin: 400, // per full 360 yaw
  slam: 250,
  cleanLanding: 120,
  slamWreckMul: 2, // wrecks caused by a slam shockwave pay double
  roundBonus: 800, // + round * 200
};

export const COMBO = {
  max: 10, // multiplier cap
  perEvent: 0.5, // multiplier gained per scoring event
  // window comes from truckStats().comboWindow (Hype Module upgrade)
};

/* ---- callout copy (HUD event feed) ----------------------------------------- */

export const CALLOUTS = {
  wreckChain: ['WRECKED!', 'DOUBLE WRECK!', 'TRIPLE WRECK!'], // then RAMPAGE ×n
  rampage: (n) => `RAMPAGE ×${n}!`,
  bigAir: 'BIG AIR!',
  hugeAir: 'HUGE AIR!',
  backflip: 'BACKFLIP!',
  frontflip: 'FRONTFLIP!',
  doubleFlip: 'DOUBLE FLIP!',
  spin360: '360!',
  spin720: '720!',
  slam: 'SLAM!',
  clean: 'CLEAN LANDING',
  sketchy: 'SKETCHY...',
  nearMiss: 'NEAR MISS!',
  crushed: 'CRUSHED!',
  boom: 'KA-BOOM!',
  bossDown: 'TITAN DOWN!',
  pb: 'NEW PERSONAL BEST!',
};

/* ---- rival roster -----------------------------------------------------------
 * The local leaderboard is seeded with these drivers. Displayed score is
 * max(floor, skill × playerBest) — alive on day one, keeps pace forever.
 * Each rival has a light taunt, shown when they finish just above you.
 * ------------------------------------------------------------------------- */

export const RIVALS = [
  { name: 'Nica Solari', callsign: 'OVERDRIVE', skill: 1.30, floor: 46000,
    taunt: 'Cute run. Call me when you leave the ground.' },
  { name: 'Rex Ardana', callsign: 'KAIJU', skill: 1.16, floor: 38500,
    taunt: 'I’ve crushed cereal boxes tougher than that.' },
  { name: 'Momo Iwata', callsign: 'JACKHAMMER', skill: 1.06, floor: 32000,
    taunt: 'My little brother drifts better. He’s nine.' },
  { name: 'Dre Calloway', callsign: 'SIDEWINDER', skill: 0.97, floor: 26400,
    taunt: 'You drive like the handbrake’s still on.' },
  { name: 'Sasha Brandt', callsign: 'PYREFLY', skill: 0.87, floor: 20800,
    taunt: 'Was that a jump or a speed bump?' },
  { name: 'Ollie Vance', callsign: 'TURBULENCE', skill: 0.75, floor: 16200,
    taunt: 'I felt that crash from up here in the rankings.' },
  { name: 'Fern Okafor', callsign: 'GRIDLOCK', skill: 0.62, floor: 11600,
    taunt: 'Nice parking job back there.' },
  { name: 'Kip Deluca', callsign: 'STATIC', skill: 0.50, floor: 7800,
    taunt: 'Even I finished above that. Even me.' },
  { name: 'Benny Ochoa', callsign: 'LUGNUT', skill: 0.38, floor: 4400,
    taunt: 'One of us had to be last. Thanks for volunteering.' },
];

export function rivalBoard(playerBest) {
  return RIVALS.map((r) => ({
    ...r,
    score: Math.round(Math.max(r.floor, r.skill * playerBest)),
  })).sort((a, b) => b.score - a.score);
}

/* ---- daily challenge modifiers --------------------------------------------- */

export const DAILY_MODS = [
  {
    id: 'lowgrav',
    label: 'MOON BOUNCE',
    desc: 'Half gravity. Every jump is a highlight reel. Trick scores ×1.5.',
  },
  {
    id: 'derby',
    label: 'DEMOLITION DERBY',
    desc: 'Twice the rivals, half the armor on everyone. Total chaos.',
  },
  {
    id: 'turbo',
    label: 'REDLINE',
    desc: 'Infinite boost — for everyone. Rivals run 25% hotter. Score ×1.25.',
  },
  {
    id: 'goldrush',
    label: 'GOLD RUSH',
    desc: 'Scrap payouts ×2, but rivals carry 40% more armor.',
  },
];

export function dailyModFor(seed) {
  return DAILY_MODS[seed % DAILY_MODS.length];
}

/* ---- achievements -----------------------------------------------------------
 * Checked after relevant events; shown as shared toasts and persisted under
 * store key 'ach.<id>'. Two of them gate truck unlocks.
 * ------------------------------------------------------------------------- */

export const ACHIEVEMENTS = [
  { id: 'first_wreck', label: 'Wrecking Ball', desc: 'Wreck your first rival.' },
  { id: 'chain_3', label: 'Hat Trick', desc: 'Land a triple wreck.' },
  { id: 'big_air', label: 'Frequent Flyer', desc: 'Land a double flip.' },
  { id: 'boss_1', label: 'Giant Slayer', desc: 'Wreck the MegaTitan. Unlocks the VX-1 Viper and Championship mode.' },
  { id: 'round_6', label: 'Marathon', desc: 'Reach round 6. Unlocks the M-90 Mammoth.' },
  { id: 'score_100k', label: 'Six Digits', desc: 'Score 100,000 in one run.' },
  { id: 'style_25k', label: 'Style Icon', desc: 'Earn 25,000 trick points in one run.' },
  { id: 'daily_run', label: 'Daily Grind', desc: 'Complete a daily challenge run.' },
  { id: 'scrap_2k', label: 'Scrap King', desc: 'Collect 2,000 lifetime scrap.' },
];

export const CHAMPIONSHIP = { id: 'championship', label: 'CHAMPIONSHIP', scoreMul: 1.6 };
