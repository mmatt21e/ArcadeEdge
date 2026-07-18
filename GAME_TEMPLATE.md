# Adding a Game to Arcade Edge

The hub exists so that adding game #2 (and #10) is trivial. A game is one
registry entry plus one ES module implementing a four-method interface.
Nothing in the shell or in other games changes.

## The interface

Every game module **default-exports a factory**. The shell calls it with a
context object and expects back an instance with four methods:

```js
export default function createGame(ctx) {
  return {
    async init(container) {}, // build everything inside `container`
    pause() {},               // freeze simulation (shell may call on hide)
    resume() {},              // continue after pause
    async destroy() {},       // release EVERYTHING (see checklist below)
  };
}
```

### The context (`ctx`)

| Field        | What it is |
| ------------ | ---------- |
| `exit()`     | Return to the library. Call it from your pause menu / game-over. The router then awaits your `destroy()`. |
| `audio`      | Shared `AudioManager`. Route your synth nodes into `audio.buses.music` / `audio.buses.sfx` so global mute + pause ducking apply. Call `audio.duck(true/false)` on pause/resume. |
| `store`      | Namespaced localStorage (`get/set/remove`) private to your game id. Write your best score to key **`best.score`** — the library card displays it. |
| `settings`   | Global app settings (read-only use recommended: `haptics`, etc.). |
| `quality`    | Resolved tier: `'high' | 'medium' | 'low'`. Scale particle counts, post-processing, and resolution accordingly. |
| `entry`      | Your own registry entry (id, title, accent…). |
| `daily`      | `{ seed, label }` — deterministic seed for a daily-challenge mode. |
| `InputClass` | The shared `GameInput` class (keyboard + touch + gamepad). Instantiate per run, `poll()` per frame, `dispose()` in destroy. |
| `ui`         | Shared overlays: `pauseMenu`, `gameOverPanel`, `confirmDialog`, `toast`. |
| `version`    | App version string. |

### Vendored libraries

If your game needs Three.js (or any library), list the script files in your
registry entry's `vendor` array. The shell loads them **in order** as classic
scripts (UMD globals, e.g. `window.THREE`) before importing your module.
Never import from a CDN — copy the files into `vendor/` instead.

## Minimal working example

A complete (if dull) game module — copy this shape, not the gameplay:

```js
// js/games/example/game.js
export default function createGame(ctx) {
  let raf = 0;
  let running = true;
  let input = null;
  let canvas = null;
  let menu = null;
  let last = 0;
  let x = 100, score = 0;

  function loop(t) {
    raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, (t - last) / 1000); // clamp long frames
    last = t;
    if (!running) return;

    const s = input.poll();
    if (s.pause) return openPause();
    x += s.moveX * 220 * dt;             // delta-time movement, always
    score += dt * 10;

    const g = canvas.getContext('2d');
    g.fillStyle = '#05070d';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = ctx.entry.accent;
    g.fillRect(x, canvas.height / 2, 40, 40);
  }

  function openPause() {
    running = false;
    ctx.audio.duck(true);
    menu = ctx.ui.pauseMenu({
      title: ctx.entry.title,
      onResume: () => { menu = null; running = true; ctx.audio.duck(false); },
      onRestart: () => { menu = null; score = 0; x = 100; running = true; ctx.audio.duck(false); },
      onQuit: () => { menu = null; ctx.exit(); }, // router awaits destroy()
    });
  }

  return {
    async init(container) {
      canvas = document.createElement('canvas');
      // Size at device-pixel-ratio so nothing is blurry on HiDPI screens.
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = container.clientWidth * dpr;
      canvas.height = container.clientHeight * dpr;
      container.appendChild(canvas);

      input = new ctx.InputClass();
      input.attachTouch(container, { buttons: [{ action: 'fire', label: 'FIRE' }] });

      last = performance.now();
      raf = requestAnimationFrame(loop);
    },

    pause() { if (running) openPause(); },
    resume() {},

    async destroy() {
      cancelAnimationFrame(raf);          // 1. stop the loop
      if (menu) menu.close();             // 2. close any overlay we own
      input.dispose();                    // 3. remove input listeners + touch DOM
      const best = ctx.store.get('best.score', 0);
      if (score > best) ctx.store.set('best.score', Math.floor(score));
      canvas.remove();                    // 4. drop DOM
      canvas = null;                      // (WebGL games: also renderer.dispose()
                                          //  + forceContextLoss(), dispose every
                                          //  geometry/material/texture, stop all
                                          //  audio nodes you started)
    },
  };
}
```

## destroy() checklist — the hub relies on this

`destroy()` must leave zero residue; the library screen replaces you without
a page reload, and a leaky game degrades every later launch:

- [ ] `cancelAnimationFrame` on your loop handle
- [ ] Remove every event listener you added (use `GameInput.dispose()` +
      collect removers from `on()` for your own listeners)
- [ ] Close any open overlay you created
- [ ] WebGL: `renderer.dispose()`, `renderer.forceContextLoss()`, dispose all
      geometries / materials / textures / render targets, drop scene refs
- [ ] Stop and disconnect every Web Audio node you started
- [ ] Remove all DOM you appended to the container
- [ ] Persist anything worth keeping (best score → `store.set('best.score', n)`)

## Checklist for shipping a new game

1. **Module** — create `js/games/<id>/…` implementing the interface above.
2. **Registry** — add one entry to `js/registry.js` with `status: 'ready'`,
   your `module` path (relative to `js/`), any `vendor` scripts (relative to
   `index.html`), a `tagline`, and an `accent` color.
3. **Key-art** — add a generator for your id in `js/keyart.js` (procedural
   SVG only; no image files).
4. **Service worker** — add every new file (module files + any new vendor
   files) to `PRECACHE` in `sw.js`, then **bump `CACHE_VERSION`**. Miss this
   and your game's dynamic import fails offline.
5. Test: launch → play → pause → Return to Arcade → relaunch (watch the
   console for leaks) → reload once online → airplane mode → full flow again.
