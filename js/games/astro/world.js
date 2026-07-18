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
  medium: { prCap: 1.5, bloom: { strength: 0.75, radius: 0.5, threshold: 0.7 }, sparks: 800, lights: 3, dust: 140, stars: [800, 500] },
  high: { prCap: 2.0, bloom: { strength: 0.95, radius: 0.6, threshold: 0.62 }, sparks: 1400, lights: 5, dust: 200, stars: [1100, 700] },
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
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');

  g.fillStyle = '#04060d';
  g.fillRect(0, 0, 512, 512);

  const blob = (x, y, r, color, alpha) => {
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, color);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = alpha;
    g.fillStyle = grad;
    g.fillRect(0, 0, 512, 512);
  };

  blob(150, 330, 260, 'rgba(38, 120, 190, 1)', 0.34);
  blob(360, 160, 300, 'rgba(96, 60, 190, 1)', 0.32);
  blob(430, 380, 200, 'rgba(24, 80, 140, 1)', 0.26);
  blob(240, 120, 150, 'rgba(160, 80, 220, 1)', 0.18);
  blob(90, 90, 120, 'rgba(40, 160, 200, 1)', 0.16);

  // fine grain so the gradient doesn't band
  g.globalAlpha = 0.05;
  for (let i = 0; i < 2600; i++) {
    const x = Math.random() * 512;
    const y = Math.random() * 512;
    g.fillStyle = Math.random() < 0.5 ? '#9fd9ff' : '#c9a6ff';
    g.fillRect(x, y, 1, 1);
  }
  g.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/* ==========================================================================
 * Starfield layer
 * ======================================================================== */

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
    sizeAttenuation: true,
    transparent: true,
    opacity,
    depthWrite: false,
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

    /* ---- scene & camera ---- */
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x060a16, 0.004);

    this.camera = new THREE.PerspectiveCamera(62, 1, 0.1, 600);
    this.baseFov = 62;
    this.fovKick = 0;
    this.trauma = 0;
    this.followX = 0; // set every frame from player position
    this._camX = 0;
    this._shakeT = 0;

    /* ---- lights ---- */
    this.scene.add(new THREE.AmbientLight(0x2a3452, 0.85));
    const key = new THREE.DirectionalLight(0xa8c4ff, 1.0);
    key.position.set(-24, -14, 38);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x7a5cff, 0.45);
    rim.position.set(30, 60, 18);
    this.scene.add(rim);

    /* ---- environment ---- */
    this._nebTex = makeNebulaTexture();
    const backdrop = new THREE.Mesh(
      new THREE.PlaneGeometry(560, 340),
      new THREE.MeshBasicMaterial({ map: this._nebTex, depthWrite: false, fog: false })
    );
    backdrop.position.set(0, 230, 30);
    backdrop.rotation.x = Math.PI / 2.6;
    this.scene.add(backdrop);
    this._backdrop = backdrop;

    // The Meridian Gate — a colossal ring on the horizon, emissive trim
    // catching the bloom. Slow rotation sells the scale.
    this.gate = new THREE.Group();
    const gateBody = new THREE.Mesh(
      new THREE.TorusGeometry(58, 3.1, 10, 64),
      new THREE.MeshStandardMaterial({ color: 0x1a2233, metalness: 0.85, roughness: 0.45 })
    );
    const gateTrim = new THREE.Mesh(
      new THREE.TorusGeometry(58, 0.5, 8, 64),
      new THREE.MeshStandardMaterial({
        color: 0x0a1420,
        emissive: 0x2fb8dd,
        emissiveIntensity: 2.2,
        metalness: 0.4,
        roughness: 0.4,
      })
    );
    gateTrim.position.z = 2.4;
    this.gate.add(gateBody, gateTrim);
    this.gate.position.set(4, 195, 26);
    this.gate.rotation.x = Math.PI / 2.35;
    this.scene.add(this.gate);

    /* ---- starfields & dust ---- */
    this.starsFar = makeStars(this.q.stars[0], 0.8, 0.7, [-70, 50]);
    this.starsNear = makeStars(this.q.stars[1], 1.4, 0.9, [-40, 30]);
    this.scene.add(this.starsFar, this.starsNear);

    this.dust = makeStars(this.q.dust, 0.55, 0.35, [-3, 9]);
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

    this.gate.rotation.z += dt * 0.03;

    this.sparks.update(dt);
    this.rings.update(dt);
    this.lights.update(dt);

    // camera rig: lagged follow + trauma shake + fov spring
    this._camX += (this.followX * 0.42 - this._camX) * (1 - Math.exp(-6 * dt));
    this.trauma = Math.max(0, this.trauma - dt * 1.6);
    this.fovKick = Math.max(0, this.fovKick - this.fovKick * 5 * dt);
    this._shakeT += dt * 34;

    const sh = this.trauma * this.trauma;
    const sx = Math.sin(this._shakeT * 1.9) * sh * 0.9;
    const sy = Math.cos(this._shakeT * 2.7) * sh * 0.7;
    const sz = Math.sin(this._shakeT * 2.2) * sh * 0.5;

    this.camera.position.set(this._camX + sx, -16.5 + sy, 13.5 + sz);
    this.camera.lookAt(this._camX * 1.25, 30, 1.5);
    this.camera.rotation.z += sh * Math.sin(this._shakeT * 3.1) * 0.02 + this._camXTilt();

    const fov = this.baseFov + this.fovKick;
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    // backdrop drifts almost imperceptibly — the world is alive
    this._backdrop.position.x = Math.sin(elapsed * 0.02) * 6;

    this.composer.render();
  }

  _camXTilt() {
    // subtle roll following lateral camera movement
    return -this._camX * 0.0035;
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

    // composer render targets + passes
    if (this.bloomPass && this.bloomPass.dispose) this.bloomPass.dispose();
    if (this.composer.renderTarget1) this.composer.renderTarget1.dispose();
    if (this.composer.renderTarget2) this.composer.renderTarget2.dispose();

    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
