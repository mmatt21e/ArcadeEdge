/* ============================================================================
 * registry.js — THE game registry
 * ----------------------------------------------------------------------------
 * The library screen renders entirely from this array. Adding a new game to
 * the arcade means:
 *
 *   1. Add one entry here (status: 'ready', module path, vendor deps).
 *   2. Create the module implementing the game interface (GAME_TEMPLATE.md).
 *   3. Add the module file(s) to the PRECACHE list in sw.js and bump
 *      CACHE_VERSION.
 *
 * Nothing else in the shell changes. Coming-soon titles are entries with
 * status: 'soon' and no module — the library renders them as locked cards.
 *
 * Field reference:
 *   id       stable slug; also the key-art id and the storage namespace
 *   title    display name
 *   tagline  one-liner on the card
 *   status   'ready' | 'soon'
 *   module   path to the game module, RELATIVE TO the js/ directory
 *            (dynamic-imported from main.js, which lives in js/)
 *   vendor   script files (UMD globals) to load BEFORE the module import,
 *            RELATIVE TO index.html. Order matters.
 *   accent   CSS accent color used by the card hover glow
 * ========================================================================== */

export const GAMES = [
  {
    id: 'astro',
    title: 'Astro Blaster Elite',
    tagline: 'Hold the line at the edge of the Meridian Gate.',
    status: 'ready',
    module: './games/astro/game.js',
    vendor: [
      './vendor/three.min.js',
      './vendor/postprocessing/EffectComposer.js',
      './vendor/postprocessing/RenderPass.js',
      './vendor/postprocessing/ShaderPass.js',
      './vendor/postprocessing/UnrealBloomPass.js',
      './vendor/shaders/CopyShader.js',
      './vendor/shaders/LuminosityHighPassShader.js',
      './vendor/shaders/FXAAShader.js',
    ],
    accent: '#3fd9ff',
  },
  {
    id: 'titan',
    title: 'Turbo Titan Arena',
    tagline: 'Big air. Big wrecks. Bigger scoreboard.',
    status: 'ready',
    module: './games/titan/game.js',
    vendor: [
      './vendor/three.min.js',
      './vendor/postprocessing/EffectComposer.js',
      './vendor/postprocessing/RenderPass.js',
      './vendor/postprocessing/ShaderPass.js',
      './vendor/postprocessing/UnrealBloomPass.js',
      './vendor/shaders/CopyShader.js',
      './vendor/shaders/LuminosityHighPassShader.js',
      './vendor/shaders/FXAAShader.js',
    ],
    accent: '#ffa53d',
  },
  {
    id: 'obsidian',
    title: 'Obsidian Protocol',
    tagline: 'Some doors were sealed for a reason.',
    status: 'soon',
    module: null,
    vendor: [],
    accent: '#3dffa8',
  },
  {
    id: 'halcyon',
    title: 'Halcyon Deep',
    tagline: 'Eleven thousand meters of silence.',
    status: 'soon',
    module: null,
    vendor: [],
    accent: '#39c4d8',
  },
  {
    id: 'vector',
    title: 'Vector Siege',
    tagline: 'The grid remembers every breach.',
    status: 'soon',
    module: null,
    vendor: [],
    accent: '#ffb347',
  },
];

export const getGame = (id) => GAMES.find((g) => g.id === id) || null;
