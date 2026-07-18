# Changelog

All notable changes to Arcade Edge are documented here.
Versioning follows [semantic versioning](https://semver.org/); the service
worker cache (`CACHE_VERSION` in `sw.js`) is bumped with every release.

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
