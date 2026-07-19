# Changelog

All notable changes to Arcade Edge are documented here.
Versioning follows [semantic versioning](https://semver.org/); the service
worker cache (`CACHE_VERSION` in `sw.js`) is bumped with every release.

## [0.6.1] - 2026-07-18

### Changed
- Turbo Titan Arena trucks rebuilt for realism: knobby treaded tires with
  sidewalls, spoked rims and chrome hubs, suspension shocks with accent
  springs, sloped hood with intake scoop, chrome bull bar and grille slats,
  headlights/taillights, side windows, mirrors, mudflaps, wheel arches, and
  glossier clear-coat paint lit by a new floodlit-stadium environment map
  (real reflections on paint, chrome, and glass).
- Arena floor enlarged 50% (radius 56 → 84, 2.25× the area); prop layouts
  now scale with the arena radius and carry more cars, crates, barrels,
  and bounce pads to fill the bigger bowl.
- Ramps are now one-way: the deck only carries trucks entering from the low
  side, and hitting a ramp from the back or side stops you like a wall.

### Fixed
- Steering was mirrored (left steered right and vice versa) — stick/keys
  now match the chase camera's screen directions, on the ground and in the
  air, with the body roll leaning correctly into turns.

## [0.6.0] - 2026-07-18

### Added
- Second flagship game: **Turbo Titan Arena** — arcade monster-truck combat
  in a floodlit stadium (Three.js WebGL, UnrealBloom + FXAA, gravity-aware
  particle pools, chase camera with roll/shake/FOV punches, slow-mo on
  spectacular wrecks).
- Trick & style engine: ramp launches and bounce pads, air control for
  flips/spins, air slams with shockwaves, near-misses, drift-to-boost, and a
  decaying combo multiplier — all with big escalating HUD callouts
  ("WRECKED!", "DOUBLE FLIP!", "RAMPAGE ×5!") and score pop-ups.
- Three rotating arenas with distinct hazards and destructibles
  (Thunderdome crush cars/ramps, Scrapyard chained explosive barrels + oil
  slicks, Neon Heights bounce pads + shock pylons).
- The MegaTitan champion boss every 4th round: telegraphed leap-slams to
  dodge or jump, a post-slam counter-attack window, fireworks on victory.
- Persistent progression: scrap economy, six workshop upgrade tracks, three
  unlockable trucks with distinct handling (Brawler / Viper / Mammoth).
- Circuit standings: nine rival drivers whose scores scale with the player's
  best — with light trash talk from whoever finishes just above you — plus
  overtake toasts mid-run and a personal-best celebration.
- Daily challenge (seeded, four rotating modifiers), Championship mode
  (unlocked by wrecking the MegaTitan), nine achievements, synthesized
  engine/crowd/music audio, haptics, and gamepad support.
- New stadium key-art on the library card (replaces the Neon Drift X
  coming-soon slot); the card shows the game's saved best score.

## [0.5.0] - 2026-07-18

### Added
- Weapon power chain: destroyed enemies randomly release weapon powerups
  (cyan chevron pickups) that upgrade the ship's guns for the rest of the
  run — L1 twin streams, L2 + center stream, L3 + angled side shots,
  L4 +30% damage. A pity ramp keeps drops flowing; drops at max convert
  to bonus alloy. Bastion's spread widens to 5-way at L2+. New WPN gauge
  in the HUD tracks the current level.

## [0.4.2] - 2026-07-18

### Changed
- Gate Sentinel given the fleet detail treatment: bright violet alloy
  armor, layered iris plating, structural spokes, double glowing trim
  rings with running lights riding the rotating hull, command tower and
  dome, twin-barrel shoulder pods, rear thruster glows; 1.25× presence.
- Proportional ratio pass to match the larger ships: enemy and boss
  hitboxes track the new visual sizes (kept slightly inside the artwork),
  wider formation spacing, larger tracer/plasma footprints, bigger
  pickups with a wider collect radius, scaled-up explosion effects, and a
  wider graze window. Player hit sphere intentionally unchanged.

## [0.4.1] - 2026-07-18

### Changed
- Enemy ships more defined: brighter faction hull tones, glowing trim on
  every type (drone silhouette ring, striker wingtip/nose running lights,
  warden flank rails, lancer collar band, seeder belt beacons), and visual
  scale increased to 1.5× (hitboxes unchanged).
- Background lifted: brighter nebula base level and softer dust lanes so
  foreground ships, the player, and projectiles separate cleanly in color
  from the sky; slightly stronger ambient fill on the fleet.

## [0.4.0] - 2026-07-18

### Added
- "App updates — Check now" button in the library settings sheet: forces
  an immediate update check and, if a new version exists, installs it and
  restarts the arcade (one action updates the shell and every game).
  Reports "up to date", offline, or browser-managed states via toasts.

## [0.3.3] - 2026-07-18

### Changed
- Backdrop rebuilt as a per-pixel domain-warped fractal nebula (filaments,
  billows, dark absorption lanes, hot emission cores, gaussian stars) —
  photographic structure instead of layered gradient blobs.
- Image-based lighting: the nebula is prefiltered into an environment map
  so every hull picks up real space reflections.
- Hull surfaces upgraded to a matched PBR map set generated from one panel
  layout: painted-alloy color with grime streaks and scuffs, embossed seam
  and rivet relief (bump), and per-panel weathered roughness.
- Player fire renders as photographic tracers (hot white core in a soft
  glow envelope); enemy fire as plasma orbs with a real luminance falloff
  around a solid occluding core.
- Bloom thresholds raised so the brighter backdrop never blooms — only
  emissives and projectiles glow.

## [0.3.2] - 2026-07-18

### Changed
- Player ship rebuilt as a detailed airframe: faceted fuselage with chine
  strakes, framed glass canopy, anti-glare nose with squadron ring, dorsal
  spine, wings with dark leading edges and accent stripes, port/starboard
  navigation lights, visible wing cannons aligned to the real muzzle
  points, tail plane, engine block with nozzles, and sensor greebles.
- Every enemy type redetailed: drones (armor petals, sensor eye, antenna
  mast), strikers (canopy, leading edges, twin tail fins), wardens (top
  armor plate, command dome, four-gun battery), lancers (collar ring,
  cross stabilizers, nose light), seeders (bridge fin, under-slung mine
  racks), mines (contact spikes).
- Ship materials shifted from dark mirror-metal to painted alloy
  (lower metalness) so hulls read as real ships under the key light.
- Enemy part geometries and faction materials are now cached and shared
  across spawns instead of allocated per enemy.

## [0.3.1] - 2026-07-18

### Changed
- Player ship rendered 45% larger (hitbox unchanged — plays the same,
  reads far better).
- Enemy projectiles are now solid saturated orbs that occlude the
  backdrop, with colored halos — impossible to confuse with background
  stars, which were also dimmed to keep the sky ambient.
- Twin cannon muzzle points widened to match the larger ship.

### Removed
- The decorative Gate ring station at the top of the field (visual noise
  with no gameplay purpose).

## [0.3.0] - 2026-07-18

### Added
- Repositionable touch controls: a new "Adjust Controls" option in the
  pause menu lets players drag the virtual stick, FIRE/NOVA buttons, and
  pause button anywhere on screen; the layout is saved and applies to
  every game in the arcade.
- Per-enemy health bars for at-a-glance target readability.
- Playfield edge rails marking the flyable corridor.

### Changed
- Camera reworked to a near-top-down vertical-shooter view: the whole
  battlefield reads at a glance (player bottom-center, hostiles descending,
  bolts as clean vertical tracers) instead of the previous oblique chase
  perspective.
- Richer photographic-style nebula backdrop (warm dust banks + cool
  ionized regions + dense star texture), soft round starfield sprites,
  brighter enemy hulls, larger enemy visual scale, brighter tracer and
  enemy-bolt visuals.
- More vertical maneuvering room for the player ship.

## [0.2.0] - 2026-07-18

### Added
- Flagship game: **Astro Blaster Elite** — a cinematic WebGL fleet-defense
  shooter (Three.js, UnrealBloom + FXAA, GPU particle pools, dynamic
  lighting, camera shake / FOV punches).
- Six hostile classes with distinct behaviors (drones, strikers, wardens,
  lancers, seeders, homing mines) and the multi-phase Gate Sentinel boss
  with weak-point windows every 5th wave.
- Persistent progression: alloy salvage economy, six upgrade tracks, three
  unlockable hulls that change gameplay (Vanguard / Specter / Bastion).
- Local Meridian leaderboard: nine rival pilots whose scores scale with the
  player's best, merged with the player's top five runs.
- Daily challenge (seeded runs with four rotating modifiers), Elite mode
  (unlocked by defeating the first boss), nine achievements.
- Combo multiplier + graze scoring, pickups (shield / overclock / nova),
  synthesized engine loop, adaptive music, and full game SFX.

## [0.1.0] - 2026-07-18

### Added
- App shell: SPA router with animated screen transitions, hash-based
  navigation, and full teardown between screens.
- Install flow: standalone/iOS detection, captured `beforeinstallprompt`
  with a custom install CTA, iOS Add-to-Home-Screen walkthrough with inline
  SVG glyphs, persistent "continue in browser" choice.
- Game library: registry-driven card grid, procedural SVG key-art for the
  flagship and four coming-soon titles, best-score display, settings sheet
  (global mute, graphics quality, haptics, reset progress with confirmation).
- Shared core for game modules: audio manager (Web Audio synthesis, buses,
  pause ducking, ambient library loop), input abstraction (keyboard, virtual
  touch stick + buttons, gamepad), namespaced storage helper, shared pause /
  game-over / dialog / toast overlays, daily-challenge seed utility.
- PWA: web manifest, versioned pre-caching service worker (cache-first,
  offline navigation fallback, update toast), generated SVG + PNG icons.
- Vendored Three.js r128 with UnrealBloom/FXAA post-processing passes.
- `GAME_TEMPLATE.md` documenting the game-module interface and the exact
  checklist for adding future games.
