/* ============================================================================
 * Turbo Titan Arena — entities.js
 * ----------------------------------------------------------------------------
 * Everything that stands on the arena floor:
 *   - createAssets(): cached geometry/material factory for the player truck,
 *     rival trucks, the MegaTitan, every destructible prop and pickup —
 *     geometries and materials are shared across spawns and disposed once
 *   - rival AI: cruise → lock-on charge → retreat state machine
 *   - MegaTitan AI: slow pursuit with a telegraphed leap-slam
 *
 * Mesh conventions: every builder returns a THREE.Group whose origin sits on
 * the floor (y = 0). The group's rotation.y is the heading; the game tilts
 * `userData.refs.body` for pitch/roll so heading stays clean.
 *
 * Uses the vendored THREE r128 UMD global.
 * ========================================================================== */

/* global THREE */

import { ARENA, BOSS, RIVAL, TRUCKS } from './data.js';

const wrapAngle = (a) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

/* ==========================================================================
 * Assets
 * ======================================================================== */

export function createAssets() {
  const geos = [];
  const mats = [];
  const texs = [];
  const geo = (g) => { geos.push(g); return g; };
  const mat = (m) => { mats.push(m); return m; };

  const geoCache = new Map();
  const matCache = new Map();
  const G = (key, make) => {
    if (!geoCache.has(key)) geoCache.set(key, geo(make()));
    return geoCache.get(key);
  };
  const M = (key, make) => {
    if (!matCache.has(key)) matCache.set(key, mat(make()));
    return matCache.get(key);
  };

  /* ---- shared materials -------------------------------------------------- */

  // knobby-tread texture baked once: chevron lug blocks wrapped around the
  // tire's circumference (map + bump), so the rubber reads as real off-road
  // rubber instead of a flat cylinder
  const treadTex = (() => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 64;
    const g = c.getContext('2d');
    g.fillStyle = '#101318';
    g.fillRect(0, 0, 128, 64);
    g.fillStyle = '#1e232c';
    for (let x = 0; x < 128; x += 16) {
      // staggered lug blocks in two rows
      g.fillRect(x + 1, 4, 10, 24);
      g.fillRect(x + 9, 36, 10, 24);
    }
    g.fillStyle = '#0a0c10';
    for (let x = 0; x < 128; x += 16) g.fillRect(x + 12, 0, 3, 64);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(6, 1);
    texs.push(t);
    return t;
  })();

  const rubber = M('rubber', () => new THREE.MeshStandardMaterial({
    color: 0xffffff, map: treadTex, bumpMap: treadTex, bumpScale: 0.35,
    roughness: 0.94, metalness: 0.02,
  }));
  const sidewall = M('sidewall', () => new THREE.MeshStandardMaterial({
    color: 0x14161c, roughness: 0.9, metalness: 0.04,
  }));
  const rimMat = M('rim', () => new THREE.MeshStandardMaterial({
    color: 0xc8d0de, roughness: 0.25, metalness: 0.9,
  }));
  const darkSteel = M('darkSteel', () => new THREE.MeshStandardMaterial({
    color: 0x232833, roughness: 0.55, metalness: 0.6,
  }));
  const chrome = M('chrome', () => new THREE.MeshStandardMaterial({
    color: 0xd8e0ee, roughness: 0.12, metalness: 1.0,
  }));
  const glass = M('glass', () => new THREE.MeshStandardMaterial({
    color: 0x101a28, roughness: 0.06, metalness: 0.9,
  }));
  const headlightMat = M('headlight', () => new THREE.MeshStandardMaterial({
    color: 0xf8fbff, emissive: 0xf0f6ff, emissiveIntensity: 2.2, roughness: 0.2,
  }));
  const taillightMat = M('taillight', () => new THREE.MeshStandardMaterial({
    color: 0xff2a20, emissive: 0xff2a20, emissiveIntensity: 1.8, roughness: 0.3,
  }));

  // glossy clear-coat feel: low roughness + env-map reflections (world.js
  // supplies a floodlit-stadium environment)
  const bodyMat = (hex) => M(`body:${hex}`, () => new THREE.MeshStandardMaterial({
    color: hex, roughness: 0.28, metalness: 0.45,
  }));

  // race-number door roundel, baked per number and shared across spawns
  const roundelMat = (num) => M(`roundel:${num}`, () => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    g.clearRect(0, 0, 64, 64);
    g.fillStyle = '#f2f2ee';
    g.beginPath();
    g.arc(32, 32, 30, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#1a1c22';
    g.lineWidth = 3.5;
    g.stroke();
    g.fillStyle = '#1a1c22';
    g.font = '900 34px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(num), 32, 34);
    const t = new THREE.CanvasTexture(c);
    texs.push(t);
    return new THREE.MeshStandardMaterial({
      map: t, transparent: true, roughness: 0.5, metalness: 0.1,
    });
  });
  const glowMat = (hex, intensity = 1.6) => M(`glow:${hex}:${intensity}`, () => new THREE.MeshStandardMaterial({
    color: hex, emissive: hex, emissiveIntensity: intensity, roughness: 0.4, metalness: 0.2,
  }));

  /* ---- monster truck ------------------------------------------------------
   * Big wheels, lifted chassis, cab with rollcage, exhaust stacks, underglow
   * strip and boost flames in the truck's accent color.
   * ----------------------------------------------------------------------- */

  const tireGeo = G('tire', () => {
    const g2 = new THREE.CylinderGeometry(1.08, 1.08, 0.88, 24);
    g2.rotateZ(Math.PI / 2); // axle along X
    return g2;
  });
  const sidewallGeo = G('sidewallGeo', () => {
    const g2 = new THREE.CylinderGeometry(0.98, 0.98, 0.92, 24);
    g2.rotateZ(Math.PI / 2);
    return g2;
  });
  const rimGeo = G('rimGeo', () => {
    const g2 = new THREE.CylinderGeometry(0.34, 0.34, 0.9, 14);
    g2.rotateZ(Math.PI / 2);
    return g2;
  });
  // full-diameter spoke web crossing the wheel face (rotated copies → 8 arms)
  const spokeGeo = G('spoke', () => new THREE.BoxGeometry(0.86, 1.66, 0.13));
  const hubCapGeo = G('hubcap', () => {
    const g2 = new THREE.CylinderGeometry(0.2, 0.2, 0.96, 10);
    g2.rotateZ(Math.PI / 2);
    return g2;
  });

  /** A full monster-truck wheel: treaded tire, sidewall, rim, spokes, hub. */
  function buildWheel() {
    const w = new THREE.Group();
    w.add(new THREE.Mesh(tireGeo, rubber));
    w.add(new THREE.Mesh(sidewallGeo, sidewall));
    w.add(new THREE.Mesh(rimGeo, rimMat));
    for (let i = 0; i < 4; i++) {
      const sp = new THREE.Mesh(spokeGeo, rimMat);
      sp.rotation.x = (i / 4) * Math.PI; // spokes radiate in the wheel plane
      w.add(sp);
    }
    w.add(new THREE.Mesh(hubCapGeo, chrome));
    return w;
  }

  function buildTruckMesh({ body, accent, scale = 1, boss = false, num = 1 }) {
    const grp = new THREE.Group();
    const bodyGrp = new THREE.Group(); // tilted by the game (pitch/roll/squash)
    grp.add(bodyGrp);

    const bm = bodyMat(body);
    const am = glowMat(accent, 1.8);

    // wheels (children of the root so body tilt doesn't lift them)
    const wheels = [];
    const wheelAnchors = [[-1.55, 1.75], [1.55, 1.75], [-1.55, -1.75], [1.55, -1.75]];
    for (const [sx, sz] of wheelAnchors) {
      const w = buildWheel();
      w.position.set(sx, 1.08, sz);
      grp.add(w);
      wheels.push(w);
    }

    // axles + suspension shocks (the lift kit that makes it a MONSTER truck)
    const axleGeo = G('axle', () => new THREE.CylinderGeometry(0.16, 0.16, 3.1, 8).rotateZ(Math.PI / 2));
    for (const sz of [1.75, -1.75]) {
      const axle = new THREE.Mesh(axleGeo, darkSteel);
      axle.position.set(0, 1.08, sz);
      grp.add(axle);
    }
    const shockGeo = G('shock', () => new THREE.CylinderGeometry(0.08, 0.08, 1.15, 8));
    const springGeo = G('spring', () => new THREE.CylinderGeometry(0.14, 0.14, 0.75, 10));
    for (const [sx, sz] of wheelAnchors) {
      const shock = new THREE.Mesh(shockGeo, chrome);
      shock.position.set(sx * 0.72, 1.55, sz);
      shock.rotation.z = sx > 0 ? 0.3 : -0.3;
      grp.add(shock);
      const spring = new THREE.Mesh(springGeo, glowMat(accent, 0.7));
      spring.position.set(sx * 0.78, 1.5, sz);
      spring.rotation.z = sx > 0 ? 0.3 : -0.3;
      grp.add(spring);
    }

    // chassis rails + skid plate
    const bed = new THREE.Mesh(G('bed', () => new THREE.BoxGeometry(2.7, 0.55, 5.0)), darkSteel);
    bed.position.y = 1.95;
    bodyGrp.add(bed);

    // body shell with flared fenders
    const shell = new THREE.Mesh(G('shell', () => new THREE.BoxGeometry(3.0, 0.85, 5.2)), bm);
    shell.position.y = 2.55;
    bodyGrp.add(shell);
    const fenderGeo = G('fender', () => new THREE.BoxGeometry(0.5, 0.3, 5.3));
    for (const sx of [-1.65, 1.65]) {
      const f = new THREE.Mesh(fenderGeo, bm);
      f.position.set(sx, 2.25, 0);
      bodyGrp.add(f);
    }
    // wheel-arch eyebrows over each tire
    const archGeo = G('arch', () => new THREE.BoxGeometry(0.56, 0.2, 1.9));
    for (const [sx, sz] of wheelAnchors) {
      const arch = new THREE.Mesh(archGeo, sidewall);
      arch.position.set(sx * 1.06, 2.12, sz);
      bodyGrp.add(arch);
    }

    // sloped hood + intake scoop
    const hood = new THREE.Mesh(G('hood', () => new THREE.BoxGeometry(2.7, 0.34, 1.6)), bm);
    hood.position.set(0, 3.05, 1.75);
    hood.rotation.x = 0.1;
    bodyGrp.add(hood);
    const scoop = new THREE.Mesh(G('scoop', () => new THREE.BoxGeometry(0.9, 0.34, 0.8)), sidewall);
    scoop.position.set(0, 3.32, 1.5);
    bodyGrp.add(scoop);
    const scoopMouth = new THREE.Mesh(G('scoopMouth', () => new THREE.BoxGeometry(0.74, 0.2, 0.06)), glass);
    scoopMouth.position.set(0, 3.36, 1.92);
    bodyGrp.add(scoopMouth);

    // cab: windshield, side windows, mirrors, rollcage
    const cab = new THREE.Mesh(G('cab', () => new THREE.BoxGeometry(2.5, 1.05, 2.2)), bm);
    cab.position.set(0, 3.45, -0.5);
    bodyGrp.add(cab);
    const shield = new THREE.Mesh(G('shield', () => new THREE.BoxGeometry(2.3, 0.8, 0.1)), glass);
    shield.position.set(0, 3.5, 0.62);
    shield.rotation.x = -0.35;
    bodyGrp.add(shield);
    const sideWinGeo = G('sidewin', () => new THREE.BoxGeometry(0.06, 0.6, 1.5));
    for (const sx of [-1.26, 1.26]) {
      const win = new THREE.Mesh(sideWinGeo, glass);
      win.position.set(sx, 3.55, -0.5);
      bodyGrp.add(win);
    }
    const mirrorArmGeo = G('mirrorArm', () => new THREE.CylinderGeometry(0.04, 0.04, 0.3, 6).rotateZ(Math.PI / 2));
    const mirrorGeo = G('mirror', () => new THREE.BoxGeometry(0.08, 0.26, 0.2));
    for (const sx of [-1, 1]) {
      const arm = new THREE.Mesh(mirrorArmGeo, darkSteel);
      arm.position.set(sx * 1.36, 3.55, 0.42);
      bodyGrp.add(arm);
      const mir = new THREE.Mesh(mirrorGeo, chrome);
      mir.position.set(sx * 1.52, 3.55, 0.42);
      bodyGrp.add(mir);
    }
    const cageGeo = G('cage', () => new THREE.CylinderGeometry(0.09, 0.09, 2.6, 6).rotateZ(Math.PI / 2));
    const cage = new THREE.Mesh(cageGeo, chrome);
    cage.position.set(0, 4.1, -1.3);
    bodyGrp.add(cage);

    // chrome bull bar + real grille + headlights
    const barGeoH = G('bullH', () => new THREE.CylinderGeometry(0.07, 0.07, 2.5, 8).rotateZ(Math.PI / 2));
    const barGeoV = G('bullV', () => new THREE.CylinderGeometry(0.06, 0.06, 0.8, 8));
    for (const y of [2.25, 2.75]) {
      const b = new THREE.Mesh(barGeoH, chrome);
      b.position.set(0, y, 2.78);
      bodyGrp.add(b);
    }
    for (const sx of [-0.8, 0.8]) {
      const v = new THREE.Mesh(barGeoV, chrome);
      v.position.set(sx, 2.5, 2.78);
      bodyGrp.add(v);
    }
    const grille = new THREE.Mesh(G('grilleBase', () => new THREE.BoxGeometry(2.2, 0.5, 0.1)), sidewall);
    grille.position.set(0, 2.55, 2.64);
    bodyGrp.add(grille);
    const slatGeo = G('grilleSlat', () => new THREE.BoxGeometry(2.0, 0.05, 0.04));
    for (let i = 0; i < 3; i++) {
      const s = new THREE.Mesh(slatGeo, chrome);
      s.position.set(0, 2.4 + i * 0.15, 2.7);
      bodyGrp.add(s);
    }
    const headGeo = G('headlightGeo', () => new THREE.BoxGeometry(0.42, 0.22, 0.08));
    for (const sx of [-1.05, 1.05]) {
      const h = new THREE.Mesh(headGeo, headlightMat);
      h.position.set(sx, 2.72, 2.66);
      bodyGrp.add(h);
    }
    // taillights + mudflaps
    const tailGeo = G('tailGeo', () => new THREE.BoxGeometry(0.4, 0.18, 0.08));
    for (const sx of [-1.05, 1.05]) {
      const t2 = new THREE.Mesh(tailGeo, taillightMat);
      t2.position.set(sx, 2.6, -2.64);
      bodyGrp.add(t2);
    }
    const flapGeo = G('flap', () => new THREE.BoxGeometry(0.8, 0.7, 0.08));
    for (const sx of [-1.55, 1.55]) {
      const flap = new THREE.Mesh(flapGeo, sidewall);
      flap.position.set(sx, 1.85, -2.75);
      bodyGrp.add(flap);
    }

    // dark rocker panels + beltline break up the paint slab
    const rockerGeo = G('rocker', () => new THREE.BoxGeometry(0.14, 0.42, 4.9));
    for (const sx of [-1.56, 1.56]) {
      const rk = new THREE.Mesh(rockerGeo, sidewall);
      rk.position.set(sx, 2.22, 0);
      bodyGrp.add(rk);
    }
    const beltGeo = G('belt', () => new THREE.BoxGeometry(0.06, 0.1, 5.24));
    for (const sx of [-1.53, 1.53]) {
      const belt = new THREE.Mesh(beltGeo, sidewall);
      belt.position.set(sx, 2.94, 0);
      bodyGrp.add(belt);
    }

    // race-number roundels on the doors
    const roundelGeo = G('roundelGeo', () => new THREE.PlaneGeometry(0.95, 0.95));
    const rm = roundelMat(num);
    for (const sx of [-1, 1]) {
      const rd = new THREE.Mesh(roundelGeo, rm);
      rd.position.set(sx * 1.52, 2.6, 0.55);
      rd.rotation.y = sx > 0 ? Math.PI / 2 : -Math.PI / 2;
      bodyGrp.add(rd);
    }

    // accent striping + underglow
    const stripeGeo = G('stripe', () => new THREE.BoxGeometry(0.5, 0.06, 5.24));
    for (const sx of [-0.75, 0.75]) {
      const s = new THREE.Mesh(stripeGeo, am);
      s.position.set(sx, 3.0, 0);
      bodyGrp.add(s);
    }
    const under = new THREE.Mesh(G('under', () => new THREE.BoxGeometry(2.4, 0.08, 4.4)), am);
    under.position.y = 1.62;
    bodyGrp.add(under);

    // exhaust stacks
    const stackGeo = G('stack', () => new THREE.CylinderGeometry(0.14, 0.18, 1.1, 8));
    const stacks = [];
    for (const sx of [-1.05, 1.05]) {
      const st = new THREE.Mesh(stackGeo, chrome);
      st.position.set(sx, 3.6, -1.75);
      st.rotation.x = 0.18;
      bodyGrp.add(st);
      stacks.push(st);
    }

    // boost flames (hidden unless boosting) — cones out the back
    const flameGeo = G('flame', () => new THREE.ConeGeometry(0.34, 1.6, 8).rotateX(-Math.PI / 2));
    const flames = [];
    for (const sx of [-0.8, 0.8]) {
      const fl = new THREE.Mesh(flameGeo, glowMat(0x63c8ff, 2.6));
      fl.position.set(sx, 2.0, -3.1);
      fl.visible = false;
      bodyGrp.add(fl);
      flames.push(fl);
    }

    if (boss) {
      // MegaTitan dressing: bull bar, armor plates, warning beacon
      const bar = new THREE.Mesh(G('bossbar', () => new THREE.BoxGeometry(3.4, 1.0, 0.3)), chrome);
      bar.position.set(0, 2.3, 2.85);
      bodyGrp.add(bar);
      const plateGeo = G('bossplate', () => new THREE.BoxGeometry(0.2, 1.1, 4.6));
      for (const sx of [-1.7, 1.7]) {
        const p = new THREE.Mesh(plateGeo, darkSteel);
        p.position.set(sx, 2.9, 0);
        bodyGrp.add(p);
      }
      const beacon = new THREE.Mesh(G('beacon', () => new THREE.SphereGeometry(0.3, 10, 8)), glowMat(0xff5c3d, 2.8));
      beacon.position.set(0, 4.45, -0.5);
      bodyGrp.add(beacon);
    }

    grp.scale.setScalar(scale);
    grp.userData.refs = { body: bodyGrp, wheels, flames, stacks };
    return grp;
  }

  const buildPlayer = (truckId) => {
    const i = Math.max(0, TRUCKS.findIndex((x) => x.id === truckId));
    const t = TRUCKS[i] || TRUCKS[0];
    return buildTruckMesh({ body: t.body, accent: t.accent, num: i + 1 });
  };

  const RIVAL_SKINS = [
    { body: 0xd4382e, accent: 0xffce54 },
    { body: 0x7a3df0, accent: 0x63e6ff },
    { body: 0x1f9e52, accent: 0xe8ff63 },
    { body: 0xe07a18, accent: 0x63ffd9 },
    { body: 0x2864d8, accent: 0xff8ac2 },
  ];
  const buildRival = (skinIdx) => {
    const s = RIVAL_SKINS[skinIdx % RIVAL_SKINS.length];
    const g = buildTruckMesh({ body: s.body, accent: s.accent, num: 4 + (skinIdx % RIVAL_SKINS.length) });
    // roof light bar so rivals read as "the other team"
    const barGrp = g.userData.refs.body;
    const lightBar = new THREE.Mesh(
      G('lightbar', () => new THREE.BoxGeometry(1.9, 0.16, 0.28)),
      glowMat(s.accent, 2.2)
    );
    lightBar.position.set(0, 4.05, -0.5);
    barGrp.add(lightBar);
    return g;
  };

  const buildBoss = () =>
    buildTruckMesh({ body: 0x3a4252, accent: 0xff5c3d, scale: BOSS.scale, boss: true, num: 0 });

  /* ---- destructible props -------------------------------------------------- */

  const CAR_COLORS = [0x3aa0e8, 0xe8563a, 0x54c46a, 0xe8c53a, 0xb066e0, 0x63d9d0];

  function buildCar(rngVal) {
    const grp = new THREE.Group();
    const cm = bodyMat(CAR_COLORS[Math.floor(rngVal * CAR_COLORS.length) % CAR_COLORS.length]);
    const body = new THREE.Mesh(G('carbody', () => new THREE.BoxGeometry(2.1, 0.75, 4.6)), cm);
    body.position.y = 0.72;
    grp.add(body);
    const cabin = new THREE.Mesh(G('carcabin', () => new THREE.BoxGeometry(1.85, 0.6, 2.3)), glass);
    cabin.position.set(0, 1.35, -0.25);
    grp.add(cabin);
    const carWheelGeo = G('carwheel', () => new THREE.CylinderGeometry(0.42, 0.42, 0.3, 12).rotateZ(Math.PI / 2));
    for (const [sx, sz] of [[-1.05, 1.5], [1.05, 1.5], [-1.05, -1.5], [1.05, -1.5]]) {
      const w = new THREE.Mesh(carWheelGeo, rubber);
      w.position.set(sx, 0.42, sz);
      grp.add(w);
    }
    return grp;
  }

  function buildCrate() {
    const grp = new THREE.Group();
    const box = new THREE.Mesh(
      G('crate', () => new THREE.BoxGeometry(1.9, 1.9, 1.9)),
      M('crateMat', () => new THREE.MeshStandardMaterial({ color: 0xc89b52, roughness: 0.85, metalness: 0.05 }))
    );
    box.position.y = 0.95;
    grp.add(box);
    const frameGeo = G('crateframe', () => new THREE.BoxGeometry(2.0, 0.22, 2.0));
    const frameMat = M('crateframeMat', () => new THREE.MeshStandardMaterial({ color: 0x7a5a28, roughness: 0.8 }));
    for (const y of [0.2, 1.72]) {
      const f = new THREE.Mesh(frameGeo, frameMat);
      f.position.y = y;
      grp.add(f);
    }
    return grp;
  }

  function buildBarrel() {
    const grp = new THREE.Group();
    const drum = new THREE.Mesh(
      G('barrel', () => new THREE.CylinderGeometry(0.85, 0.85, 1.9, 14)),
      M('barrelMat', () => new THREE.MeshStandardMaterial({ color: 0xd83a2a, roughness: 0.5, metalness: 0.35 }))
    );
    drum.position.y = 0.95;
    grp.add(drum);
    const band = new THREE.Mesh(
      G('barrelband', () => new THREE.CylinderGeometry(0.87, 0.87, 0.3, 14)),
      glowMat(0xffce54, 1.4)
    );
    band.position.y = 1.1;
    grp.add(band);
    return grp;
  }

  function buildRamp() {
    // triangular prism rising toward +Z, launch edge at z = +3
    const grp = new THREE.Group();
    const w = 7.5, l = 6, h = 3.7;
    const wedge = G('ramp', () => {
      const g2 = new THREE.BufferGeometry();
      const hw = w / 2, hl = l / 2;
      // prism: low edge at z=-hl (y=0), high face at z=+hl (y=h)
      const v = [
        // bottom
        -hw, 0, -hl, hw, 0, -hl, hw, 0, hl,
        -hw, 0, -hl, hw, 0, hl, -hw, 0, hl,
        // sloped top
        -hw, 0, -hl, hw, h, hl, hw, 0, -hl,
        -hw, 0, -hl, -hw, h, hl, hw, h, hl,
        // tall back face
        -hw, 0, hl, hw, h, hl, -hw, h, hl,
        -hw, 0, hl, hw, 0, hl, hw, h, hl,
        // sides
        -hw, 0, -hl, -hw, 0, hl, -hw, h, hl,
        hw, 0, -hl, hw, h, hl, hw, 0, hl,
      ];
      g2.setAttribute('position', new THREE.BufferAttribute(new Float32Array(v), 3));
      g2.computeVertexNormals();
      return g2;
    });
    const deck = new THREE.Mesh(wedge, M('rampMat', () => new THREE.MeshStandardMaterial({
      color: 0x3a4356, roughness: 0.6, metalness: 0.45,
    })));
    grp.add(deck);
    // glowing edge rails so ramps read from across the arena
    const railGeo = G('ramprail', () => new THREE.BoxGeometry(0.24, 0.24, l + 0.2));
    for (const sx of [-w / 2, w / 2]) {
      const r = new THREE.Mesh(railGeo, glowMat(0xffce54, 1.8));
      r.position.set(sx, h / 2 + 0.1, 0);
      r.rotation.x = -Math.atan2(h, l);
      grp.add(r);
    }
    return grp;
  }

  function buildPad() {
    const grp = new THREE.Group();
    const base = new THREE.Mesh(
      G('padbase', () => new THREE.CylinderGeometry(2.6, 2.9, 0.4, 24)),
      darkSteel
    );
    base.position.y = 0.2;
    grp.add(base);
    const ring = new THREE.Mesh(
      G('padring', () => new THREE.CylinderGeometry(2.2, 2.2, 0.18, 24)),
      glowMat(0x63e6ff, 2.4)
    );
    ring.position.y = 0.45;
    grp.add(ring);
    grp.userData.pulse = ring;
    return grp;
  }

  function buildOil(radius) {
    const slick = new THREE.Mesh(
      G(`oil:${radius}`, () => new THREE.CircleGeometry(radius, 26).rotateX(-Math.PI / 2)),
      M('oilMat', () => new THREE.MeshStandardMaterial({
        color: 0x0a0c12, roughness: 0.08, metalness: 0.9, transparent: true, opacity: 0.9,
      }))
    );
    slick.position.y = 0.06;
    return slick;
  }

  function buildPylon() {
    const grp = new THREE.Group();
    const pole = new THREE.Mesh(
      G('pylonpole', () => new THREE.CylinderGeometry(0.28, 0.42, 3.6, 8)),
      darkSteel
    );
    pole.position.y = 1.8;
    grp.add(pole);
    const orb = new THREE.Mesh(
      G('pylonorb', () => new THREE.SphereGeometry(0.62, 12, 10)),
      glowMat(0xb266ff, 2.6)
    );
    orb.position.y = 3.9;
    grp.add(orb);
    grp.userData.pulse = orb;
    return grp;
  }

  function buildProp(kind, p, rngVal = 0.5) {
    switch (kind) {
      case 'car': return buildCar(rngVal);
      case 'crate': return buildCrate();
      case 'barrel': return buildBarrel();
      case 'ramp': return buildRamp();
      case 'pad': return buildPad();
      case 'oil': return buildOil((p && p.r) || 6);
      case 'pylon': return buildPylon();
      default: return buildCrate();
    }
  }

  /* ---- pickups -------------------------------------------------------------- */

  function buildPickup(kind) {
    const grp = new THREE.Group();
    let m;
    if (kind === 'wrench') {
      m = new THREE.Mesh(G('pkWrench', () => new THREE.TorusGeometry(0.55, 0.2, 8, 14)), glowMat(0x63ff8a, 2.2));
    } else if (kind === 'nitro') {
      m = new THREE.Mesh(G('pkNitro', () => new THREE.CylinderGeometry(0.42, 0.42, 1.15, 10)), glowMat(0x63c8ff, 2.2));
    } else {
      m = new THREE.Mesh(G('pkStar', () => new THREE.OctahedronGeometry(0.72)), glowMat(0xffce54, 2.4));
    }
    m.position.y = 1.6;
    grp.add(m);
    grp.userData.spin = m;
    return grp;
  }

  function dispose() {
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();
    for (const t of texs) t.dispose();
    geoCache.clear();
    matCache.clear();
  }

  return { buildPlayer, buildRival, buildBoss, buildProp, buildPickup, dispose };
}

/* ==========================================================================
 * Rival AI — cruise → charge → retreat, with light wall awareness.
 * sim contract (provided by game.js):
 *   playerX/playerZ/playerY, diff, rng(), onCharge(r)
 * ======================================================================== */

export function createRivalState(diff, rng, skinIdx) {
  const a = rng() * Math.PI * 2;
  const r = ARENA.radius * (0.55 + rng() * 0.35);
  const [cLo, cHi] = RIVAL.chargeEvery;
  return {
    kind: 'rival',
    x: Math.cos(a) * r,
    z: Math.sin(a) * r,
    y: 0,
    vy: 0,
    heading: rng() * Math.PI * 2,
    speed: 0,
    hp: RIVAL.hp * diff.hpMul,
    maxHp: RIVAL.hp * diff.hpMul,
    maxSpeed: RIVAL.maxSpeed * diff.speedMul,
    radius: RIVAL.radius,
    mass: RIVAL.mass,
    state: 'cruise',
    t: 0,
    tx: 0, tz: 0, // waypoint
    chargeCd: (cLo + rng() * (cHi - cLo)) / diff.aggroMul,
    stun: 0,
    hitCd: 0, // s remaining before this rival can damage the player again
    skinIdx,
    wheelSpin: 0,
    dead: false,
    mesh: null,
  };
}

function steerToward(e, tx, tz, steerRate, dt) {
  const want = Math.atan2(tx - e.x, tz - e.z);
  const delta = wrapAngle(want - e.heading);
  const turn = Math.max(-steerRate * dt, Math.min(steerRate * dt, delta));
  e.heading += turn;
  return Math.abs(delta);
}

function integrateRival(e, targetSpeed, dt) {
  e.speed += (targetSpeed - e.speed) * (1 - Math.exp(-1.6 * dt));
  e.x += Math.sin(e.heading) * e.speed * dt;
  e.z += Math.cos(e.heading) * e.speed * dt;
  // soft wall: bounce back inside
  const d = Math.hypot(e.x, e.z);
  if (d > ARENA.radius - 2) {
    const nx = e.x / d;
    const nz = e.z / d;
    e.x = nx * (ARENA.radius - 2);
    e.z = nz * (ARENA.radius - 2);
    e.heading = Math.atan2(-nx, -nz) + (Math.random() - 0.5) * 0.8;
    e.speed *= 0.5;
  }
  e.wheelSpin += (e.speed / 1.05) * dt;
}

/** Advance one rival. Returns false when it should be removed (never here —
 *  wreck removal is handled by the game on hp <= 0). */
export function updateRival(e, dt, sim) {
  if (e.stun > 0) {
    e.stun -= dt;
    integrateRival(e, 0, dt);
    return true;
  }
  e.hitCd = Math.max(0, e.hitCd - dt);
  e.t -= dt;

  if (e.state === 'cruise') {
    e.chargeCd -= dt;
    if (e.t <= 0 || Math.hypot(e.tx - e.x, e.tz - e.z) < 5) {
      const a = sim.rng() * Math.PI * 2;
      const r = ARENA.radius * (0.25 + sim.rng() * 0.6);
      e.tx = Math.cos(a) * r;
      e.tz = Math.sin(a) * r;
      e.t = 3 + sim.rng() * 3;
    }
    steerToward(e, e.tx, e.tz, RIVAL.steer, dt);
    integrateRival(e, e.maxSpeed * 0.6, dt);
    if (e.chargeCd <= 0) {
      e.state = 'charge';
      e.t = RIVAL.chargeFor;
      if (sim.onCharge) sim.onCharge(e);
    }
  } else if (e.state === 'charge') {
    steerToward(e, sim.playerX, sim.playerZ, RIVAL.steer * 1.3, dt);
    integrateRival(e, e.maxSpeed * 1.2, dt);
    if (e.t <= 0) {
      e.state = 'retreat';
      e.t = RIVAL.retreatFor;
      const [cLo, cHi] = RIVAL.chargeEvery;
      e.chargeCd = (cLo + sim.rng() * (cHi - cLo)) / sim.diff.aggroMul;
    }
  } else { // retreat
    // swing away from the player before lining up again
    const away = Math.atan2(e.x - sim.playerX, e.z - sim.playerZ);
    const tx = e.x + Math.sin(away) * 16;
    const tz = e.z + Math.cos(away) * 16;
    steerToward(e, tx, tz, RIVAL.steer, dt);
    integrateRival(e, e.maxSpeed * 0.75, dt);
    if (e.t <= 0) e.state = 'cruise';
  }
  return true;
}

/* ==========================================================================
 * MegaTitan AI — slow pursuit + telegraphed leap-slam.
 * sim adds: onBossWindup(b), bossSlam(b)
 * ======================================================================== */

export function createBossState(diff) {
  const [sLo, sHi] = BOSS.slamEvery;
  return {
    kind: 'boss',
    x: 0,
    z: -ARENA.radius * 0.6,
    y: 0,
    vy: 0,
    heading: 0,
    speed: 0,
    hp: BOSS.hp * diff.hpMul,
    maxHp: BOSS.hp * diff.hpMul,
    maxSpeed: BOSS.maxSpeed * diff.speedMul,
    radius: BOSS.radius,
    mass: BOSS.mass,
    state: 'chase', // chase | windup | leap | recover
    t: 0,
    slamCd: sLo + Math.random() * (sHi - sLo),
    leapVx: 0,
    leapVz: 0,
    hitCd: 0,
    stun: 0,
    wheelSpin: 0,
    dead: false,
    mesh: null,
  };
}

export function updateBoss(b, dt, sim) {
  b.hitCd = Math.max(0, b.hitCd - dt);

  if (b.state === 'chase') {
    b.slamCd -= dt;
    steerToward(b, sim.playerX, sim.playerZ, BOSS.steer, dt);
    b.speed += (b.maxSpeed - b.speed) * (1 - Math.exp(-1.2 * dt));
    b.x += Math.sin(b.heading) * b.speed * dt;
    b.z += Math.cos(b.heading) * b.speed * dt;
    b.wheelSpin += (b.speed / 2) * dt;
    if (b.slamCd <= 0) {
      b.state = 'windup';
      b.t = 1.0;
      b.speed = 0;
      if (sim.onBossWindup) sim.onBossWindup(b);
    }
  } else if (b.state === 'windup') {
    b.t -= dt;
    if (b.t <= 0) {
      // leap at where the player IS — dodge by moving, or jump the shockwave
      const dx = sim.playerX - b.x;
      const dz = sim.playerZ - b.z;
      const dist = Math.max(1, Math.hypot(dx, dz));
      const airTime = 1.05;
      b.leapVx = (dx / dist) * Math.min(dist / airTime, 34);
      b.leapVz = (dz / dist) * Math.min(dist / airTime, 34);
      b.vy = ARENA.gravity * airTime * 0.5;
      b.state = 'leap';
    }
  } else if (b.state === 'leap') {
    b.x += b.leapVx * dt;
    b.z += b.leapVz * dt;
    b.y += b.vy * dt;
    b.vy -= ARENA.gravity * dt;
    b.heading = Math.atan2(b.leapVx, b.leapVz);
    if (b.y <= 0 && b.vy < 0) {
      b.y = 0;
      b.vy = 0;
      b.state = 'recover';
      b.t = 1.1;
      if (sim.bossSlam) sim.bossSlam(b);
    }
  } else { // recover
    b.t -= dt;
    if (b.t <= 0) {
      b.state = 'chase';
      const [sLo, sHi] = BOSS.slamEvery;
      b.slamCd = sLo + sim.rng() * (sHi - sLo);
    }
  }

  // keep the boss inside the bowl
  const d = Math.hypot(b.x, b.z);
  if (d > ARENA.radius - 3) {
    b.x = (b.x / d) * (ARENA.radius - 3);
    b.z = (b.z / d) * (ARENA.radius - 3);
  }
  return true;
}
