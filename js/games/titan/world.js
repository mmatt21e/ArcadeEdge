/* ============================================================================
 * Turbo Titan Arena — world.js
 * ----------------------------------------------------------------------------
 * Everything about how the arena LOOKS, minus the trucks and props:
 *   - WebGL renderer + EffectComposer post stack (bloom → FXAA), scaled by
 *     the resolved quality tier
 *   - the venue: baked dirt floor, hazard-striped wall, crowd stands (crowd
 *     painted into the texture — thousands of fans for zero per-frame cost),
 *     floodlight towers, night sky
 *   - pooled GPU particle system (gravity-aware) for dirt, debris, sparks,
 *     boost flames, confetti and fireworks; pooled shockwave rings; pooled
 *     transient point lights
 *   - the chase-camera rig: lagged follow, roll into turns, trauma-based
 *     shake, FOV punches
 *
 * Uses the vendored THREE r128 UMD global (window.THREE) — loaded by the
 * shell before this module is imported.
 * ========================================================================== */

/* global THREE */

import { ARENA } from './data.js';

const QUALITY_PRESETS = {
  low: { prCap: 1.0, bloom: false, sparks: 400, lights: 0, stars: 250 },
  medium: { prCap: 1.5, bloom: { strength: 0.7, radius: 0.5, threshold: 0.86 }, sparks: 900, lights: 3, stars: 450 },
  high: { prCap: 2.0, bloom: { strength: 0.85, radius: 0.6, threshold: 0.82 }, sparks: 1600, lights: 5, stars: 650 },
};

/* ==========================================================================
 * Pooled particles — one Points mesh, ring-buffer of CPU state, per-particle
 * size/color/alpha via a small shader. Same pattern as the astro spark pool,
 * plus per-particle gravity so dirt arcs and confetti falls.
 * ======================================================================== */

class ParticlePool {
  constructor(scene, capacity) {
    this.cap = capacity;
    this.head = 0;

    this.pos = new Float32Array(capacity * 3);
    this.vel = new Float32Array(capacity * 3);
    this.life = new Float32Array(capacity);
    this.maxLife = new Float32Array(capacity);
    this.drag = new Float32Array(capacity);
    this.grav = new Float32Array(capacity);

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
          gl_PointSize = aSize * (150.0 / -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float fall = smoothstep(0.5, 0.08, d);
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
   * o: { pos:{x,y,z}, count, color:hex|THREE.Color|hex[], speed,
   *      spread(0..1 dir randomness), dir:{x,y,z}?, life, size, drag, grav }
   */
  burst(o) {
    const palette = Array.isArray(o.color) ? o.color : [o.color];
    const colors = palette.map((c) => (c instanceof THREE.Color ? c : new THREE.Color(c)));
    const dir = o.dir || { x: 0, y: 0, z: 0 };
    const spread = o.spread == null ? 1 : o.spread;
    for (let n = 0; n < o.count; n++) {
      const i = this.head;
      this.head = (this.head + 1) % this.cap;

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
      this.drag[i] = o.drag == null ? 1.4 : o.drag;
      this.grav[i] = o.grav == null ? 0 : o.grav;

      const c = colors[(Math.random() * colors.length) | 0];
      this.aColor.array[i * 3] = c.r;
      this.aColor.array[i * 3 + 1] = c.g;
      this.aColor.array[i * 3 + 2] = c.b;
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
      v[i * 3 + 1] = v[i * 3 + 1] * k - this.grav[i] * dt;
      v[i * 3 + 2] *= k;
      p[i * 3] += v[i * 3] * dt;
      p[i * 3 + 1] += v[i * 3 + 1] * dt;
      p[i * 3 + 2] += v[i * 3 + 2] * dt;
      if (p[i * 3 + 1] < 0.06 && this.grav[i] > 0) {
        p[i * 3 + 1] = 0.06; // settle on the floor instead of sinking through
        v[i * 3 + 1] = 0;
      }

      this.aPos.array[i * 3] = p[i * 3];
      this.aPos.array[i * 3 + 1] = p[i * 3 + 1];
      this.aPos.array[i * 3 + 2] = p[i * 3 + 2];
      const t = this.life[i] / this.maxLife[i];
      this.aAlpha.array[i] = t * t;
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
 * Shockwave ring pool — lies flat on the floor (slams, wrecks, boss stomps)
 * ======================================================================== */

class RingPool {
  constructor(scene, count = 10) {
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
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      scene.add(mesh);
      this.items.push({ mesh, mat, life: 0, maxLife: 0, from: 1, to: 6 });
    }
    this._geo = geo;
    this._scene = scene;
  }

  spawn(pos, color, toScale = 10, life = 0.5) {
    const it = this.items.reduce((a, b) => (a.life <= b.life ? a : b));
    it.mesh.position.set(pos.x, (pos.y || 0) + 0.25, pos.z);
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
 * Transient point-light pool (explosions, boost, wrecks) — skipped on low.
 * ======================================================================== */

class LightPool {
  constructor(scene, count) {
    this.items = [];
    for (let i = 0; i < count; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 40, 2);
      light.visible = false;
      scene.add(light);
      this.items.push({ light, life: 0, maxLife: 0, peak: 0 });
    }
    this._scene = scene;
  }

  flash(pos, color, intensity = 3, life = 0.35) {
    if (!this.items.length) return;
    const it = this.items.reduce((a, b) => (a.life <= b.life ? a : b));
    it.light.position.set(pos.x, (pos.y || 0) + 3.5, pos.z);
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
 * Venue texture baking — dirt floor and crowd stands per arena palette.
 * The whole crowd is painted into the stand texture once: thousands of fans
 * at zero per-frame cost, and it reads great under the floodlights.
 * ======================================================================== */

function bakeFloorTexture(pal) {
  const S = 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const cx = S / 2;

  g.fillStyle = pal.dirt;
  g.fillRect(0, 0, S, S);

  // churned-dirt mottling
  let seed = 987654;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 2600; i++) {
    const x = rnd() * S;
    const y = rnd() * S;
    const r = 2 + rnd() * 14;
    g.fillStyle = rnd() < 0.5 ? pal.dirtDark : pal.dirt;
    g.globalAlpha = 0.05 + rnd() * 0.12;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;

  // tire scars sweeping around the bowl
  for (let i = 0; i < 34; i++) {
    const r = 90 + rnd() * (S / 2 - 140);
    const a0 = rnd() * Math.PI * 2;
    const len = 0.5 + rnd() * 1.8;
    g.strokeStyle = pal.dirtDark;
    g.globalAlpha = 0.16 + rnd() * 0.2;
    g.lineWidth = 5 + rnd() * 9;
    g.beginPath();
    g.arc(cx, cx, r, a0, a0 + len);
    g.stroke();
  }
  g.globalAlpha = 1;

  // arena markings: center ring + team-color boundary ring (kept dim —
  // painted lines on dirt, not light strips)
  g.strokeStyle = pal.line;
  g.globalAlpha = 0.28;
  g.lineWidth = 7;
  g.beginPath();
  g.arc(cx, cx, 120, 0, Math.PI * 2);
  g.stroke();
  g.globalAlpha = 0.4;
  g.lineWidth = 13;
  g.beginPath();
  g.arc(cx, cx, S / 2 - 34, 0, Math.PI * 2);
  g.stroke();
  g.globalAlpha = 1;

  // big painted center mark
  g.save();
  g.translate(cx, cx);
  g.fillStyle = pal.line;
  g.globalAlpha = 0.16;
  g.font = `900 92px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('TITAN', 0, 0);
  g.restore();
  g.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  return tex;
}

function bakeStandTexture(pal) {
  const W = 1024;
  const H = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');

  g.fillStyle = pal.stand;
  g.fillRect(0, 0, W, H);

  let seed = 24681357;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  // ad-board strip along the bottom rail — vivid team-color blocks
  const ads = [pal.line, '#ffffff', pal.crowd[1], pal.crowd[2]];
  let x = 0;
  while (x < W) {
    const w = 60 + rnd() * 90;
    g.fillStyle = ads[(rnd() * ads.length) | 0];
    g.globalAlpha = 0.8;
    g.fillRect(x, H - 26, w - 6, 18);
    x += w;
  }
  g.globalAlpha = 1;

  // tiered rows of fans: dots get smaller and denser toward the top
  for (let row = 0; row < 9; row++) {
    const y = H - 44 - row * 24;
    const size = 5.2 - row * 0.28;
    for (let i = 0; i < 150 + row * 12; i++) {
      const fx = rnd() * W;
      const fy = y + (rnd() - 0.5) * 9;
      g.fillStyle = pal.crowd[(rnd() * pal.crowd.length) | 0];
      g.globalAlpha = 0.55 + rnd() * 0.45;
      g.beginPath();
      g.arc(fx, fy, size * (0.6 + rnd() * 0.5), 0, Math.PI * 2);
      g.fill();
    }
    // tier shadow line
    g.globalAlpha = 0.5;
    g.fillStyle = '#000';
    g.fillRect(0, y + 11, W, 3);
  }
  g.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(6, 1);
  return tex;
}

/**
 * Tiny equirect "stadium at night" environment: dark zenith, a bright band
 * of floodlights and crowd glow at the horizon, warm dirt bounce below.
 * PMREM-filtered into scene.environment so every PBR material — truck
 * paint, chrome, glass — picks up believable reflections.
 */
function bakeEnvTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createLinearGradient(0, 0, 0, 128);
  grad.addColorStop(0, '#04060e');
  grad.addColorStop(0.5, '#0b1024');
  grad.addColorStop(0.68, '#2c3050');
  grad.addColorStop(0.76, '#8a835e');
  grad.addColorStop(0.82, '#4a3a22');
  grad.addColorStop(1, '#20160c');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 128);
  // floodlight hot spots around the horizon band
  for (const fx of [24, 88, 152, 216]) {
    const rg = g.createRadialGradient(fx, 92, 0, fx, 92, 24);
    rg.addColorStop(0, 'rgba(255,246,214,0.95)');
    rg.addColorStop(0.4, 'rgba(255,236,190,0.4)');
    rg.addColorStop(1, 'rgba(255,236,190,0)');
    g.fillStyle = rg;
    g.fillRect(fx - 24, 68, 48, 48);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}

function bakeWallTexture(pal) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#11141f';
  g.fillRect(0, 0, 256, 64);
  // hazard chevrons in the arena accent color
  g.fillStyle = pal.line;
  for (let x = -64; x < 256; x += 64) {
    g.beginPath();
    g.moveTo(x, 64);
    g.lineTo(x + 32, 0);
    g.lineTo(x + 64, 64);
    g.closePath();
    g.fill();
  }
  g.globalAlpha = 0.35;
  g.fillStyle = '#000';
  g.fillRect(0, 0, 256, 10);
  g.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.repeat.set(24, 1);
  return tex;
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
    this.renderer.setClearColor(0x070a18, 1);
    this.renderer.outputEncoding = THREE.sRGBEncoding;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    container.appendChild(this.renderer.domElement);

    /* ---- scene & camera: low chase cam behind the truck ---- */
    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(62, 1, 0.1, 700);
    this.baseFov = 62;
    this.fovKick = 0;
    this.trauma = 0;
    this._shakeT = 0;
    this._camPos = new THREE.Vector3(0, 8, -18);
    this._camLook = new THREE.Vector3(0, 0, 0);
    this._roll = 0;
    this.follow = { x: 0, y: 0, z: 0, heading: 0, speed: 0, air: false };

    /* ---- stadium lighting ---- */
    this.scene.add(new THREE.AmbientLight(0x4a5578, 0.5));
    // two crossed floodlight key lights — the classic stadium double shadow
    const keyA = new THREE.DirectionalLight(0xfff2d8, 0.95);
    keyA.position.set(60, 90, 40);
    this.scene.add(keyA);
    const keyB = new THREE.DirectionalLight(0xd8e8ff, 0.6);
    keyB.position.set(-70, 80, -30);
    this.scene.add(keyB);
    this._accentLight = new THREE.HemisphereLight(0x8090c0, 0x201408, 0.3);
    this.scene.add(this._accentLight);

    /* ---- image-based lighting: floodlit-stadium reflections ---- */
    this._envSrcTex = bakeEnvTexture();
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this._envRT = pmrem.fromEquirectangular(this._envSrcTex);
    pmrem.dispose();
    this.scene.environment = this._envRT.texture;

    /* ---- venue group (rebuilt per arena) + shared sky ---- */
    this._venue = null;
    this._venueTex = [];
    this._texCache = new Map(); // arenaId -> {floor, stand, wall}

    this._buildSky();

    /* ---- pools ---- */
    this.sparks = new ParticlePool(this.scene, this.q.sparks);
    this.rings = new RingPool(this.scene, 10);
    this.lights = new LightPool(this.scene, this.q.lights);
    this._rockets = []; // live firework rockets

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

  /* ---- shared night sky above every arena ------------------------------- */

  _buildSky() {
    const geo = new THREE.BufferGeometry();
    const n = this.q.stars;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      // dome of stars well above and beyond the stands
      const a = Math.random() * Math.PI * 2;
      const r = ARENA.radius + 44 + Math.random() * 260;
      arr[i * 3] = Math.cos(a) * r;
      arr[i * 3 + 1] = 60 + Math.random() * 170;
      arr[i * 3 + 2] = Math.sin(a) * r;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xcfe0ff,
      size: 1.1,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
    });
    this._sky = new THREE.Points(geo, mat);
    this._sky.frustumCulled = false;
    this.scene.add(this._sky);
  }

  /* ---- venue ------------------------------------------------------------- */

  /** (Re)build the static venue for an arena definition (data.js). */
  buildArena(def) {
    this.clearArena();

    const pal = def.palette;
    let tex = this._texCache.get(def.id);
    if (!tex) {
      tex = { floor: bakeFloorTexture(pal), stand: bakeStandTexture(pal), wall: bakeWallTexture(pal) };
      this._texCache.set(def.id, tex);
    }

    const g = new THREE.Group();
    const R = ARENA.radius;

    // dirt floor (matte and env-dimmed so the dirt never blows out under
    // the floodlights — the trucks are the bright thing, not the ground)
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(R + 10, 72),
      new THREE.MeshStandardMaterial({
        map: tex.floor, roughness: 0.98, metalness: 0.0, envMapIntensity: 0.15,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    g.add(floor);

    // hazard wall ring
    const wall = new THREE.Mesh(
      new THREE.CylinderGeometry(R + 1.6, R + 1.6, 3.2, 72, 1, true),
      new THREE.MeshStandardMaterial({ map: tex.wall, roughness: 0.6, metalness: 0.2, side: THREE.BackSide })
    );
    wall.position.y = 1.6;
    g.add(wall);

    // crowd stands: truncated cone rising away from the wall
    const stands = new THREE.Mesh(
      new THREE.CylinderGeometry(R + 34, R + 4, 22, 72, 1, true),
      new THREE.MeshBasicMaterial({ map: tex.stand, side: THREE.BackSide })
    );
    stands.position.y = 11 + 1.8;
    g.add(stands);

    // dark fascia above the crowd so the stadium reads as enclosed
    const fascia = new THREE.Mesh(
      new THREE.CylinderGeometry(R + 40, R + 34, 10, 72, 1, true),
      new THREE.MeshBasicMaterial({ color: 0x080b16, side: THREE.BackSide })
    );
    fascia.position.y = 22 + 1.8 + 5;
    g.add(fascia);

    // floodlight towers with hot emissive heads (bloom does the rest)
    const poleGeo = new THREE.CylinderGeometry(0.55, 0.8, 26, 8);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x2a3040, roughness: 0.5, metalness: 0.6 });
    const headGeo = new THREE.BoxGeometry(6.5, 2.6, 1.2);
    const headMat = new THREE.MeshStandardMaterial({
      color: 0xf4f8ff, emissive: 0xffffff, emissiveIntensity: 2.6, roughness: 0.3,
    });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const x = Math.cos(a) * (R + 12);
      const z = Math.sin(a) * (R + 12);
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.set(x, 13, z);
      g.add(pole);
      const head = new THREE.Mesh(headGeo, headMat);
      head.position.set(x * 0.94, 27, z * 0.94);
      head.lookAt(0, 0, 0);
      g.add(head);
    }

    // arena accent tint on the hemisphere fill + fog
    this._accentLight.color.set(pal.glow);
    this._accentLight.intensity = 0.35;
    this.scene.fog = new THREE.FogExp2(pal.fog, 0.0035);
    this.renderer.setClearColor(pal.sky, 1);
    this._pal = pal;

    this.scene.add(g);
    this._venue = g;
  }

  clearArena() {
    if (!this._venue) return;
    this.scene.remove(this._venue);
    this._venue.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      if (obj.material) obj.material.dispose(); // textures cached separately
    });
    this._venue = null;
  }

  /* ---- fireworks ---------------------------------------------------------- */

  /** Launch a firework rocket from floor position (x,z). */
  firework(x, z, color) {
    this._rockets.push({
      x, z, y: 2,
      vy: 34 + Math.random() * 14,
      life: 1.0 + Math.random() * 0.5,
      color: color || [0xffce54, 0xff5c8a, 0x63e6ff, 0x63ff8a][(Math.random() * 4) | 0],
    });
  }

  /** A volley of fireworks around the stands (round clear, PB, boss down). */
  celebration(count = 6) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = ARENA.radius * (0.4 + Math.random() * 0.5);
      setTimeout(() => this.firework(Math.cos(a) * r, Math.sin(a) * r), i * 260);
    }
  }

  /** Camera-flash sparkle in the crowd (big scoring moments). */
  crowdFlash(count = 8) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = ARENA.radius + 6 + Math.random() * 24;
      this.sparks.burst({
        pos: { x: Math.cos(a) * r, y: 6 + Math.random() * 14, z: Math.sin(a) * r },
        count: 1, color: 0xffffff, speed: 0.5, life: 0.25, size: 3.2, drag: 2,
      });
    }
  }

  _updateRockets(dt) {
    for (let i = this._rockets.length - 1; i >= 0; i--) {
      const r = this._rockets[i];
      r.life -= dt;
      r.y += r.vy * dt;
      r.vy -= 9 * dt;
      // rising trail
      this.sparks.burst({
        pos: { x: r.x, y: r.y, z: r.z }, count: 1, color: 0xffe9b0,
        speed: 1.5, life: 0.35, size: 1.6, drag: 2,
      });
      if (r.life <= 0) {
        this.sparks.burst({
          pos: { x: r.x, y: r.y, z: r.z }, count: 46, color: r.color,
          speed: 16, life: 1.1, size: 2.4, drag: 1.2, grav: 9,
        });
        this.sparks.burst({
          pos: { x: r.x, y: r.y, z: r.z }, count: 14, color: 0xffffff,
          speed: 9, life: 0.5, size: 1.8, drag: 1.2, grav: 6,
        });
        this.lights.flash({ x: r.x, y: r.y, z: r.z }, r.color, 5, 0.5);
        this._rockets.splice(i, 1);
      }
    }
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

  /* ---- camera feel -------------------------------------------------------- */

  addShake(amount) {
    this.trauma = Math.min(1, this.trauma + amount);
  }

  fovPunch(deg) {
    this.fovKick = Math.min(18, this.fovKick + deg);
  }

  /* ---- per-frame ---------------------------------------------------------- */

  render(dt, elapsed) {
    this.sparks.update(dt);
    this.rings.update(dt);
    this.lights.update(dt);
    this._updateRockets(dt);

    /* chase camera: hang behind the truck's heading, lag through turns,
     * roll into them, and pull up/back a touch while airborne. */
    const f = this.follow;
    const back = 12.5 + f.speed * 0.09 + (f.air ? 2.5 : 0);
    const up = 5.6 + (f.air ? f.y * 0.35 : 0);
    const tx = f.x - Math.sin(f.heading) * back;
    const tz = f.z - Math.cos(f.heading) * back;

    const lag = 1 - Math.exp(-5.2 * dt);
    this._camPos.x += (tx - this._camPos.x) * lag;
    this._camPos.y += (up - this._camPos.y) * (1 - Math.exp(-4 * dt));
    this._camPos.z += (tz - this._camPos.z) * lag;

    const lookLag = 1 - Math.exp(-9 * dt);
    this._camLook.x += (f.x + Math.sin(f.heading) * 7 - this._camLook.x) * lookLag;
    this._camLook.y += (f.y + 1.6 - this._camLook.y) * lookLag;
    this._camLook.z += (f.z + Math.cos(f.heading) * 7 - this._camLook.z) * lookLag;

    // trauma shake
    this.trauma = Math.max(0, this.trauma - dt * 1.7);
    this._shakeT += dt * 34;
    const sh = this.trauma * this.trauma;
    const sx = Math.sin(this._shakeT * 1.9) * sh * 0.8;
    const sy = Math.cos(this._shakeT * 2.7) * sh * 0.6;
    const sz = Math.sin(this._shakeT * 2.2) * sh * 0.5;

    this.camera.position.set(this._camPos.x + sx, Math.max(1.6, this._camPos.y + sy), this._camPos.z + sz);
    this.camera.lookAt(this._camLook);

    // roll into turns (steer feel) + shake roll
    this._roll += ((f.roll || 0) - this._roll) * (1 - Math.exp(-6 * dt));
    this.camera.rotation.z += this._roll + sh * Math.sin(this._shakeT * 3.1) * 0.02;

    this.fovKick = Math.max(0, this.fovKick - this.fovKick * 5 * dt);
    const fov = this.baseFov + this.fovKick;
    if (Math.abs(fov - this.camera.fov) > 0.01) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    this.composer.render();
  }

  /* ---- teardown ------------------------------------------------------------ */

  dispose() {
    window.removeEventListener('resize', this._onResize);

    this.clearArena();
    this.sparks.dispose(this.scene);
    this.rings.dispose();
    this.lights.dispose();

    for (const tex of this._texCache.values()) {
      tex.floor.dispose();
      tex.stand.dispose();
      tex.wall.dispose();
    }
    this._texCache.clear();
    this._envSrcTex.dispose();
    if (this._envRT) this._envRT.dispose();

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

    if (this.bloomPass && this.bloomPass.dispose) this.bloomPass.dispose();
    if (this.composer.renderTarget1) this.composer.renderTarget1.dispose();
    if (this.composer.renderTarget2) this.composer.renderTarget2.dispose();

    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
