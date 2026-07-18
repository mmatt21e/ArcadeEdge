# Arcade Edge

A personal arcade cabinet as an installable PWA — a cinematic game library
shell around two flagship titles:

- **Astro Blaster Elite** — a deep-space fleet-defense shooter with WebGL
  rendering (Three.js + UnrealBloom/FXAA), persistent upgrades, unlockable
  hulls, a boss cycle, daily challenges, and a local rival leaderboard.
- **Turbo Titan Arena** — arcade monster-truck combat in a floodlit stadium:
  ramp jumps with flip/spin tricks, drift-charged boost, chained wreck
  combos with big on-screen callouts, three rotating arenas with distinct
  hazards, the MegaTitan champion boss, unlockable trucks, a scrap-funded
  workshop, daily challenges, and a trash-talking rival leaderboard.

Pure static site: **no build step, no npm, no backend, no CDN**. Everything
(including Three.js) is vendored in the repo, pre-cached by a service
worker, and works fully offline after one visit.

**Live app:** https://mmatt21e.github.io/ArcadeEdge/

---

## Deploying to GitHub Pages

The repo is already pushed to `mmatt21e/ArcadeEdge`. To (re)enable hosting:

1. Open the repo on GitHub → **Settings** → **Pages** (left sidebar).
2. Under **Build and deployment**:
   - **Source**: `Deploy from a branch`
   - **Branch**: `main`, folder `/ (root)` → **Save**
3. Wait ~1 minute for the first deploy. The app is then live at
   `https://mmatt21e.github.io/ArcadeEdge/`.

Every asset path and the service-worker scope are **relative**, so the app
works from the `/ArcadeEdge/` subdirectory without any configuration. (If
you fork/rename, no paths need to change.)

To deploy updates: commit, push to `main`, and **bump the service-worker
cache version** (see below) so installed clients pick up the new files.

### Starting from scratch (fresh repo)

```bash
git init -b main
git add .
git commit -m "Arcade Edge"
git remote add origin https://github.com/<you>/<repo>.git
git push -u origin main
# then enable Pages as above
```

---

## Installing the app

Load the live URL once — the splash screen guides each platform. Details:

### Android (Chrome / Edge)
1. Visit the URL. The splash shows a native **Install App** button
   (from the captured `beforeinstallprompt`); tap it and accept.
2. If the button doesn't appear: browser menu (⋮) → **Add to Home screen**
   → **Install**.
3. Launch **Arcade Edge** from the home screen — it opens fullscreen,
   without browser UI, straight into the game library.

### iPhone / iPad (Safari — Apple provides no install prompt API)
1. Visit the URL in **Safari** (not Chrome-on-iOS).
2. Tap the **Share** button (square with an up-arrow, bottom toolbar).
3. Scroll and tap **Add to Home Screen**, then **Add**.
4. Launch from the home screen. The splash screen shows these same steps
   with illustrations when it detects iOS.

### Desktop (Chrome / Edge)
1. Visit the URL. Click **Install App** on the splash, or the install icon
   (⊕/monitor glyph) at the right end of the address bar.
2. The app opens in its own window and appears in your OS app list.

"Continue in browser" always works too, and is remembered — a small
Install button stays available in the library header.

### Verifying offline play
1. Load the app once online (the service worker pre-caches every file,
   including the game module and Three.js).
2. Enable **airplane mode** (or DevTools → Network → Offline).
3. Relaunch the installed app (or reload the tab): the library, the full
   game, audio — everything runs. Progress is stored in `localStorage`.

---

## Shipping an update

1. Make your changes.
2. In [sw.js](sw.js), bump the version string:
   `const CACHE_VERSION = 'arcade-edge-v0.2.0'` → `v0.2.1` (keep it in sync
   with `APP_VERSION` in [js/main.js](js/main.js) and [CHANGELOG.md](CHANGELOG.md)).
3. If you added/renamed any file, update the `PRECACHE` list in `sw.js`.
4. Commit and push. Open clients show an **"Update ready"** toast; tapping
   it activates the new service worker and reloads. Old caches are purged
   automatically on activation.

---

## Adding game #2 (the whole point of the hub)

Full interface documentation with a working example module lives in
[GAME_TEMPLATE.md](GAME_TEMPLATE.md). The short checklist:

1. **Module** — `js/games/<id>/game.js` default-exporting
   `createGame(ctx) → { init, pause, resume, destroy }`.
2. **Registry** — one entry in [js/registry.js](js/registry.js)
   (`status: 'ready'`, module path, vendored script deps, tagline, accent).
3. **Key-art** — a generator for the id in [js/keyart.js](js/keyart.js)
   (procedural SVG; no image files).
4. **Service worker** — add the new files to `PRECACHE` in [sw.js](sw.js)
   and **bump `CACHE_VERSION`** (miss this and the game won't launch offline).
5. Test the full cycle: launch → pause → Return to Arcade → relaunch →
   offline replay.

Nothing in the shell or the flagship game changes.

---

## Local development

Any static file server works (the service worker requires `localhost` or
HTTPS):

```bash
# pick one
python -m http.server 8000
npx serve .
```

Then open `http://localhost:8000/`. Tip: in DevTools → Application →
Service Workers, check "Update on reload" while iterating, or unregister
the worker to bypass caching entirely.

## Repo layout

| Path | What it is |
| ---- | ---------- |
| `index.html`, `css/app.css` | App shell + design system |
| `js/main.js` | Boot, routes, game launcher/disposer, SW registration |
| `js/registry.js` | **The game registry** — the library renders from this |
| `js/install.js`, `js/library.js`, `js/router.js` | Install flow, library screen, hash router |
| `js/audio.js`, `js/input.js`, `js/storage.js`, `js/menu.js`, `js/keyart.js`, `js/util.js` | Shared core for all games |
| `js/games/astro/` | Astro Blaster Elite (`data` / `world` / `entities` / `game`) |
| `js/games/titan/` | Turbo Titan Arena (`data` / `world` / `entities` / `game`) |
| `vendor/` | Three.js r128 + post-processing (vendored; see `vendor/VENDOR.md`) |
| `sw.js`, `manifest.json`, `icons/` | PWA layer |
| `GAME_TEMPLATE.md` | How to add a game |
| `tools/generate-icons.ps1` | Dev-only icon rasterizer |

## Credits

- [Three.js](https://threejs.org) r128, MIT license (`vendor/LICENSE-three.txt`).
- Everything else (code, art, audio synthesis) is original to this repo.
