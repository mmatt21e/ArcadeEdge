/* ============================================================================
 * Astro Blaster Elite — world.js
 * ----------------------------------------------------------------------------
 * Everything about how the game LOOKS, minus the ships themselves:
 *   - WebGL renderer + EffectComposer post stack (bloom → FXAA), scaled by
 *     the resolved quality tier
 *   - environment: nebula backdrop (procedural canvas texture), the Meridian
 *     Gate ring, two parallax starfield layers, near-field dust streamers
 *   - pooled GPU particle system (custom shader Points) for sparks/debris,
 *     pooled shockwave rings, pooled transient point lights
 *   - the camera rig: lagged follow, trauma-based shake, FOV punches
 *
 * Uses the vendored THREE r128 UMD global (window.THREE) — loaded by the
 * shell before this module is imported.
 * ========================================================================== */

/* global THREE */

const QUALITY_PRESETS = {
  low: { prCap: 1.0, bloom: false, sparks: 350, lights: 0, dust: 80, stars: [500, 300] },
  medium: { prCap: 1.5, bloom: { strength: 0.7, radius: 0.5, threshold: 0.78 }, sparks: 800, lights: 3, dust: 140, stars: [800, 500] },
  high: { prCap: 2.0, bloom: { strength: 0.85, radius: 0.6, threshold: 0.72 }, sparks: 1400, lights: 5, dust: 200, stars: [1100, 700] },
};

const BG = 0x05070d;

/* ==========================================================================
 * Pooled spark particles — one Points mesh, ring-buffer of CPU state,
 * per-particle size/color/alpha via a small shader.
 * ======================================================================== */

class SparkPool {
  constructor(scene, capacity) {
    this.cap = capacity;
    this.head = 0;

    this.pos = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity); // remaining
    this.maxLife = new Float32Array(capacity);
    this.drag = new Float32Array(capacity);

    this.aPos = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3);
    this.aColor = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3);
    this.aSize = new THREE.BufferAttribute(new Float32Array(capacity), 1);
    this.aAlpha = new THREE.BufferAttribute(new Float32Array(capacity), 1);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', this.aPos);
    geo.setAttribute('aColor', this.aColor);
    geo.setAttribute('aSize', this.aSize);
    geo.setAttribute('aAlpha', this.aAlpha);

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * (140.0 / -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float fall = smoothstep(0.5, 0.05, d);
          gl_FragColor = vec4(vColor, vAlpha * fall);
        }`,
    });

    this.mesh = new THREE.Points(geo, mat);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this._geo = geo;
    this._mat = mat;
  }

  /**
   * Emit a burst.
   * o: { pos:{x,y,z}, count, color:THREE.Color|hex, speed, spread(0..1 dir
   *      randomness), dir:{x,y,z}?, life, size, drag }
   */
  burst(o) {
    const color = o.color instanceof THREE.Color ? o.color : new THREE.Color(o.color);
    const dir = o.dir || { x: 0, y: 0, z: 0 };
    const spread = o.spread == null ? 1 : o.spread;
    for (let n = 0; n < o.count; n++) {
      const i = this.head;
      this.head = (this.head + 1) % this.cap;

      // random unit vector
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      const rx = Math.sin(ph) * Math.cos(th);
      const ry = Math.sin(ph) * Math.sin(th);
      const rz = Math.cos(ph);
      const sp = o.speed * (0.35 + Math.random() * 0.85);

      this.pos[i * 3] = o.pos.x;
      this.pos[i * 3 + 1] = o.pos.y;
      this.pos[i * 3 + 2] = o.pos.z;
      this.vel[i * 3] = (dir.x + rx * spread) * sp;
      this.vel[i * 3 + 1] = (dir.y + ry * spread) * sp;
      this.vel[i * 3 + 2] = (dir.z + rz * spread) * sp;

      const life = o.life * (0.6 + Math.random() * 0.7);
      this.life[i] = life;
      this.maxLife[i] = life;
      this.drag[i] = o.drag == null ? 1.6 : o.drag;

      this.aColor.array[i * 3] = color.r;
      this.aColor.array[i * 3 + 1] = color.g;
      this.aColor.array[i * 3 + 2] = color.b;
      this.aSize.array[i] = o.size * (0.7 + Math.random() * 0.6);
    }
  }

  update(dt) {
    const p = this.pos;
    const v = this.vel;
    for (let i = 0; i < this.cap; i++) {
      if (this.life[i] <= 0) {
        this.aAlpha.array[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const k = 1 - Math.min(1, this.drag[i] * dt);
      v[i * 3] *= k;
      v[i * 3 + 1] *= k;
      v[i * 3 + 2] *= k;
      p[i * 3] += v[i * 3] * dt;
      p[i * 3 + 1] += v[i * 3 + 1] * dt;
      p[i * 3 + 2] += v[i * 3 + 2] * dt;

      this.aPos.array[i * 3] = p[i * 3];
      this.aPos.array[i * 3 + 1] = p[i * 3 + 1];
      this.aPos.array[i * 3 + 2] = p[i * 3 + 2];
      const t = this.life[i] / this.maxLife[i];
      this.aAlpha.array[i] = t * t; // quadratic fade
    }
    this.aPos.needsUpdate = true;
    this.aColor.needsUpdate = true;
    this.aSize.needsUpdate = true;
    this.aAlpha.needsUpdate = true;
  }

  dispose(scene) {
    scene.remove(this.mesh);
    this._geo.dispose();
    this._mat.dispose();
  }
}

/* ==========================================================================
 * Shockwave ring pool (explosions, nova)
 * ======================================================================== */

class RingPool {
  constructor(scene, count = 8) {
    this.items = [];
    const geo = new THREE.RingGeometry(0.86, 1, 48);
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      scene.add(mesh);
      this.items.push({ mesh, mat, life: 0, maxLife: 0, from: 1, to: 6 });
    }
    this._geo = geo;
    this._scene = scene;
  }

  spawn(pos, color, toScale = 8, life = 0.5) {
    const it = this.items.reduce((a, b) => (a.life <= b.life ? a : b));
    it.mesh.position.set(pos.x, pos.y, pos.z);
    it.mesh.visible = true;
    it.mat.color.set(color);
    it.life = life;
    it.maxLife = life;
    it.from = toScale * 0.15;
    it.to = toScale;
  }

  update(dt) {
    for (const it of this.items) {
      if (it.life <= 0) {
        it.mesh.visible = false;
        continue;
      }
      it.life -= dt;
      const t = 1 - Math.max(0, it.life / it.maxLife);
      const s = it.from + (it.to - it.from) * (1 - Math.pow(1 - t, 2.4));
      it.mesh.scale.set(s, s, s);
      it.mat.opacity = 0.85 * (1 - t);
    }
  }

  dispose() {
    for (const it of this.items) {
      this._scene.remove(it.mesh);
      it.mat.dispose();
    }
    this._geo.dispose();
  }
}

/* ==========================================================================
 * Transient point-light pool (muzzle flashes, explosions) — skipped on low.
 * ======================================================================== */

class LightPool {
  constructor(scene, count) {
    this.items = [];
    for (let i = 0; i < count; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 34, 2);
      light.visible = false;
      scene.add(light);
      this.items.push({ light, life: 0, maxLife: 0, peak: 0 });
    }
    this._scene = scene;
  }

  flash(pos, color, intensity = 3, life = 0.35) {
    if (!this.items.length) return;
    const it = this.items.reduce((a, b) => (a.life <= b.life ? a : b));
    it.light.position.set(pos.x, pos.y, pos.z + 2.5);
    it.light.color.set(color);
    it.light.visible = true;
    it.life = life;
    it.maxLife = life;
    it.peak = intensity;
  }

  update(dt) {
    for (const it of this.items) {
      if (it.life <= 0) {
        it.light.visible = false;
        it.light.intensity = 0;
        continue;
      }
      it.life -= dt;
      const t = Math.max(0, it.life / it.maxLife);
      it.light.intensity = it.peak * t * t;
    }
  }

  dispose() {
    for (const it of this.items) this._scene.remove(it.light);
  }
}

/* ==========================================================================
 * Procedural nebula backdrop texture
 * ======================================================================== */

function makeNebulaTexture() {
  // Photoreal deep-sky field, rendered per-pixel with domain-warped
  // fractal noise — the same technique behind believable astrophotography:
  //   density  = fBm(p + warp(p))  → filamented cloud structure
  //   dust     = ridged fBm        → dark absorption lanes
  //   palette  = warm rust banks below blending to cool ionized blue above
  // One-time cost (~0.5 s at 768²) during the loading veil; deterministic.
  const S = 768;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');

  // hash-based value noise (no tables, fully deterministic)
  const hash = (ix, iy) => {
    let h = (ix * 374761393 + iy * 668265263) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const smooth = (t) => t * t * (3 - 2 * t);
  const noise = (x, y) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const a = hash(ix, iy);
    const b = hash(ix + 1, iy);
    const cc = hash(ix, iy + 1);
    const dd = hash(ix + 1, iy + 1);
    const ux = smooth(fx);
    const uy = smooth(fy);
    return a + (b - a) * ux + (cc - a) * uy + (a - b - cc + dd) * ux * uy;
  };
  const fbm = (x, y, oct) => {
    let v = 0;
    let amp = 0.5;
    let f = 1;
    for (let o = 0; o < oct; o++) {
      v += amp * noise(x * f, y * f);
      f *= 2.03;
      amp *= 0.5;
    }
    return v;
  };

  const img = g.createImageData(S, S);
  const d = img.data;
  for (let py = 0; py < S; py++) {
    const v = py / S;
    for (let px = 0; px < S; px++) {
      const x = (px / S) * 4;
      const y = v * 4;

      // domain warp → filaments and billows instead of round blobs
      const qx = fbm(x + 1.7, y + 9.2, 4);
      const qy = fbm(x + 8.3, y + 2.8, 4);
      const n = fbm(x + 2.6 * qx, y + 2.6 * qy, 5);
      const mix = fbm(x * 0.5 + 5.2, y * 0.5 + 1.3, 3);
      const lane = fbm(x * 1.8 + qy * 3.1, y * 1.8 + qx * 3.1, 4);

      // density curve with dark absorption lanes carved out
      let dens = Math.max(0, n - 0.26) * 2.1;
      dens = Math.min(1, Math.pow(dens, 1.7) * 1.55);
      const dust = Math.pow(Math.max(0, lane - 0.47) * 2.1, 1.6);
      dens *= 1 - Math.min(0.78, dust);

      // warm (rust dust banks, lower field) ↔ cool (ionized blue, upper)
      const warm = Math.min(1, Math.max(0, v * 1.5 - 0.34 + (mix - 0.5) * 1.1));
      const r = (22 + 80 * dens) * (1 - warm) + (82 + 150 * dens) * warm;
      const gr = (48 + 92 * dens) * (1 - warm) + (40 + 96 * dens) * warm;
      const b = (102 + 132 * dens) * (1 - warm) + (26 + 58 * dens) * warm;

      // lifted base level: the sky reads as a luminous field, so dark ship
      // silhouettes and bright projectiles both separate cleanly from it
      let R = 12 + r * dens;
      let G = 15 + gr * dens;
      let B = 27 + b * dens;

      // hot emission cores where density peaks — subtle, never blown out
      if (n > 0.76) {
        const e = (n - 0.76) * 2.6;
        R += e * 120;
        G += e * 112;
        B += e * 100;
      }

      const i = (py * S + px) * 4;
      d[i] = R;
      d[i + 1] = G;
      d[i + 2] = B;
      d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);

  // star pass: soft gaussian dots, a few with visible airy glow
  const seededRand = (() => {
    let s = 1234567;
    return () => ((s = (s * 16807) % 2147483647) / 2147483647);
  })();
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 1700; i++) {
    const x = seededRand() * S;
    const y = seededRand() * S;
    const mag = seededRand();
    const r = mag > 0.96 ? 2.6 : mag > 0.8 ? 1.4 : 0.8;
    const grad = g.createRadialGradient(x, y, 0, x, y, r * 2.2);
    const a = 0.1 + mag * 0.5;
    grad.addColorStop(0, `rgba(255,250,240,${a})`);
    grad.addColorStop(0.4, `rgba(200,215,255,${a * 0.45})`);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(x - r * 2.2, y - r * 2.2, r * 4.4, r * 4.4);
  }
  g.globalCompositeOperation = 'source-over';

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/* ==========================================================================
 * Starfield layer
 * ======================================================================== */

let starSprite = null;
function getStarSprite() {
  // Soft round sprite so Points render as glows, not hard squares.
  if (starSprite) return starSprite;
  const c = document.createElement('canvas');
  c.width = c.height = 32;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.7)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 32, 32);
  starSprite = new THREE.CanvasTexture(c);
  return starSprite;
}

function makeStars(count, size, opacity, zRange) {
  const geo = new THREE.BufferGeometry();
  const arr = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    arr[i * 3] = -95 + Math.random() * 190;
    arr[i * 3 + 1] = -20 + Math.random() * 260;
    arr[i * 3 + 2] = zRange[0] + Math.random() * (zRange[1] - zRange[0]);
  }
  geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  const mat = new THREE.PointsMaterial({
    color: 0xcfe4ff,
    size,
    map: getStarSprite(),
    sizeAttenuation: true,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  return pts;
}

/* ==========================================================================
 * World
 * ======================================================================== */

export class World {
  constructor(container, quality) {
    this.container = container;
    this.q = QUALITY_PRESETS[quality] || QUALITY_PRESETS.medium;

    /* ---- renderer ---- */
    this.renderer = new THREE.WebGLRenderer({
      antialias: false, // FXAA pass instead
      powerPreference: 'high-performance',
      stencil: false,
    });
    this.renderer.setClearColor(BG, 1);
    this.renderer.outputEncoding = THREE.sRGBEncoding;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    container.appendChild(this.renderer.domElement);

    /* ---- scene & camera ----
     * Near-top-down "shmup" framing: the camera hangs high above the play
     * plane looking almost straight down, so the whole battlefield reads at
     * a glance — player bottom-center, hostiles descending from the top,
     * bolts as clean vertical tracers. A small look-ahead offset keeps just
     * enough perspective for the 3D models to have depth. */
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x060a16, 0.0022);

    this.camera = new THREE.PerspectiveCamera(58, 1, 0.1, 600);
    this.baseFov = 58;
    this.camZ = 80; // recomputed in resize() so the field always fits
    this.fovKick = 0;
    this.trauma = 0;
    this.followX = 0; // set every frame from player position
    this._camX = 0;
    this._shakeT = 0;

    /* ---- lights ---- */
    // Image-based lighting (below) supplies the ambient fill, so the direct
    // lights can stay directional and cinematic.
    this.scene.add(new THREE.AmbientLight(0x38425e, 0.62));
    const key = new THREE.DirectionalLight(0xa8c4ff, 1.2);
    key.position.set(-24, -14, 38);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x7a5cff, 0.4);
    rim.position.set(30, 60, 18);
    this.scene.add(rim);

    /* ---- environment ---- */
    // Full-frame nebula floor far beneath the play plane — the photographic
    // deep-space backdrop the whole scene sits on.
    this._nebTex = makeNebulaTexture();

    // Image-based lighting: prefilter the nebula into an environment map so
    // every PBR hull picks up believable space reflections — the difference
    // between "gray primitives" and metal catching the sky.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this._envRT = pmrem.fromEquirectangular(this._nebTex);
    pmrem.dispose();
    this.scene.environment = this._envRT.texture;
    // Sized so the viewport sees roughly half the texture — enough that the
    // warm and cool regions both read, and baked stars stay pixel-sized.
    const backdrop = new THREE.Mesh(
      new THREE.PlaneGeometry(300, 300),
      new THREE.MeshBasicMaterial({ map: this._nebTex, depthWrite: false, fog: false })
    );
    backdrop.position.set(0, 34, -60);
    this.scene.add(backdrop);
    this._backdrop = backdrop;

    // Playfield edge rails — faint emissive lines marking the flyable lane
    // so the ship's corridor is always obvious.
    const railGeo = new THREE.BoxGeometry(0.26, 96, 0.26);
    const railMat = new THREE.MeshStandardMaterial({
      color: 0x0a1420,
      emissive: 0x1d5c80,
      emissiveIntensity: 1.1,
      metalness: 0.3,
      roughness: 0.6,
      transparent: true,
      opacity: 0.85,
    });
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(railGeo, railMat);
      rail.position.set(side * 27.6, 34, 0);
      this.scene.add(rail);
    }

    /* ---- starfields & dust (streaming down-screen for forward motion) ----
     * Deliberately dim: stars are ambience, projectiles are information —
     * nothing in the background may compete with a bullet. */
    this.starsFar = makeStars(this.q.stars[0], 0.7, 0.4, [-55, -30]);
    this.starsNear = makeStars(this.q.stars[1], 1.05, 0.5, [-26, -8]);
    this.scene.add(this.starsFar, this.starsNear);

    this.dust = makeStars(this.q.dust, 0.5, 0.22, [1, 8]);
    this.dust.material.color.set(0x9fd9ff);
    this.scene.add(this.dust);

    this.scrollMul = 1; // gameplay intensity scales the sense of speed

    /* ---- pools ---- */
    this.sparks = new SparkPool(this.scene, this.q.sparks);
    this.rings = new RingPool(this.scene, 10);
    this.lights = new LightPool(this.scene, this.q.lights);

    /* ---- post-processing ---- */
    this.composer = new THREE.EffectComposer(this.renderer);
    this.composer.addPass(new THREE.RenderPass(this.scene, this.camera));

    this.bloomPass = null;
    if (this.q.bloom) {
      this.bloomPass = new THREE.UnrealBloomPass(
        new THREE.Vector2(256, 256),
        this.q.bloom.strength,
        this.q.bloom.radius,
        this.q.bloom.threshold
      );
      this.composer.addPass(this.bloomPass);
    }

    this.fxaaPass = new THREE.ShaderPass(THREE.FXAAShader);
    this.composer.addPass(this.fxaaPass);

    /* ---- sizing ---- */
    this._onResize = () => this.resize();
    window.addEventListener('resize', this._onResize);
    this.resize();

    // Debug handle for console inspection (harmless in production).
    window.__astroWorld = this;
  }

  resize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const pr = Math.min(window.devicePixelRatio || 1, this.q.prCap);

    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.fxaaPass.material.uniforms.resolution.value.set(1 / (w * pr), 1 / (h * pr));

    // Camera height: high enough that BOTH the field width (±27 + margin)
    // and the vertical span (spawn line to player line) fit the viewport,
    // whatever the aspect ratio — portrait phones just fly a little higher.
    const t = Math.tan((this.baseFov * Math.PI) / 360);
    this.camZ = Math.max(45 / t, 33 / (t * this.camera.aspect));
  }

  /* ---- camera feel ------------------------------------------------------ */

  /** Add screen shake (0..1 per event; accumulates, decays automatically). */
  addShake(amount) {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  /** Momentary FOV widen (nova, boss slam, wave start). Decays smoothly. */
  fovPunch(deg) {
    this.fovKick = Math.min(16, this.fovKick + deg);
  }

  setScroll(mul) {
    this.scrollMul = mul;
  }

  /* ---- per-frame -------------------------------------------------------- */

  render(dt, elapsed) {
    // starfield scroll (parallax: far slow, near fast, dust fastest)
    const scroll = (pts, speed) => {
      const arr = pts.geometry.attributes.position.array;
      for (let i = 1; i < arr.length; i += 3) {
        arr[i] -= speed * dt;
        if (arr[i] < -20) arr[i] += 260;
      }
      pts.geometry.attributes.position.needsUpdate = true;
    };
    scroll(this.starsFar, 6 * this.scrollMul);
    scroll(this.starsNear, 14 * this.scrollMul);
    scroll(this.dust, 46 * this.scrollMul);

    this.sparks.update(dt);
    this.rings.update(dt);
    this.lights.update(dt);

    // camera rig: top-down with gentle lateral parallax + trauma shake
    this._camX += (this.followX * 0.16 - this._camX) * (1 - Math.exp(-6 * dt));
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    this.fovKick = Math.max(0, this.fovKick - this.fovKick * 5 * dt);
    this._shakeT += dt * 34;

    const sh = this.trauma * this.trauma;
    const sx = Math.sin(this._shakeT * 1.9) * sh * 0.9;
    const sy = Math.cos(this._shakeT * 2.7) * sh * 0.7;
    const sz = Math.sin(this._shakeT * 2.2) * sh * 0.5;

    this.camera.position.set(this._camX + sx, 30 + sy, this.camZ + sz);
    // look-ahead offset (+8y) = a whisper of perspective, not a tilted view
    this.camera.lookAt(this._camX + sx * 0.4, 38 + sy, 0);
    this.camera.rotation.z += sh * Math.sin(this._shakeT * 3.1) * 0.015;

    const fov = this.baseFov + this.fovKick;
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    // backdrop drifts almost imperceptibly — the world is alive
    this._backdrop.position.x = Math.sin(elapsed * 0.02) * 6;
    this._backdrop.position.y = 34 + Math.cos(elapsed * 0.017) * 4;

    this.composer.render();
  }

  /* ---- teardown ---------------------------------------------------------- */

  dispose() {
    window.removeEventListener('resize', this._onResize);

    this.sparks.dispose(this.scene);
    this.rings.dispose();
    this.lights.dispose();

    // dispose everything left in the scene graph
    this.scene.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m.map) m.map.dispose();
          m.dispose();
        }
      }
    });
    this.scene.clear();
    this._nebTex.dispose();
    if (this._envRT) this._envRT.dispose();

    // composer render targets + passes
    if (this.bloomPass && this.bloomPass.dispose) this.bloomPass.dispose();
    if (this.composer.renderTarget1) this.composer.renderTarget1.dispose();
    if (this.composer.renderTarget2) this.composer.renderTarget2.dispose();

    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
