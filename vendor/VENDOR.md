# Vendored libraries

Everything in this directory is committed to the repo and served locally so
the app never touches a CDN — offline play can never break on a missing
network dependency.

## Three.js r128 (MIT — see LICENSE-three.txt)

Source: the `three@0.128.0` npm package (fetched once at build-of-repo time
from jsdelivr's npm mirror; no runtime network access).

| File | Origin in the npm package |
| ---- | ------------------------- |
| `three.min.js` | `build/three.min.js` (UMD — defines `window.THREE`) |
| `postprocessing/EffectComposer.js` | `examples/js/postprocessing/EffectComposer.js` |
| `postprocessing/RenderPass.js` | `examples/js/postprocessing/RenderPass.js` |
| `postprocessing/ShaderPass.js` | `examples/js/postprocessing/ShaderPass.js` |
| `postprocessing/UnrealBloomPass.js` | `examples/js/postprocessing/UnrealBloomPass.js` |
| `shaders/CopyShader.js` | `examples/js/shaders/CopyShader.js` |
| `shaders/LuminosityHighPassShader.js` | `examples/js/shaders/LuminosityHighPassShader.js` |
| `shaders/FXAAShader.js` | `examples/js/shaders/FXAAShader.js` |

r128 is deliberate: it is the last line with first-class UMD `examples/js`
builds, which lets the whole app run without a bundler or import maps while
still providing EffectComposer/UnrealBloom/FXAA. The example passes attach
to the `THREE` global, so **load order matters** — `three.min.js` first,
then the postprocessing/shader files (the registry's `vendor` arrays already
encode this order).

## Rules

- Never replace these with CDN URLs.
- If you add a library for a future game, copy its files here, add them to
  the game's `vendor` list in `js/registry.js`, add them to `PRECACHE` in
  `sw.js`, and bump `CACHE_VERSION`.
- Keep each library's license file alongside it.
