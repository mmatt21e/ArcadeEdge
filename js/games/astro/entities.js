/* ============================================================================
 * Astro Blaster Elite — entities.js
 * ----------------------------------------------------------------------------
 * Two responsibilities:
 *   1. ASSETS — factories that build every ship, bolt, mine, and pickup out
 *      of Three.js primitives with PBR materials + a procedural panel
 *      texture. All geometries/materials are registered for one-call
 *      disposal.
 *   2. BEHAVIOR — the per-type update functions (movement, firing, boss
 *      phase machine). Pure simulation against a `sim` interface provided
 *      by game.js; no DOM, no direct scene access beyond the entity's mesh.
 *
 * Uses the vendored THREE r128 UMD global.
 * ========================================================================== */

/* global THREE */

import { BOSS, ENEMIES, FIELD, PLAYER } from './data.js';

/* ==========================================================================
 * Procedural hull panel texture (shared by every ship)
 * ======================================================================== */

/**
 * Generate a matched set of hull surface maps from ONE panel layout:
 *   color — painted alloy with per-panel tonal variation + grime streaks
 *   bump  — seams recessed, rivets raised (embossed surface relief)
 *   rough — weathered panels scatter more light than fresh paint
 * Sharing the layout keeps the three maps physically consistent, which is
 * what sells the "machined airframe" read under the key light + IBL.
 */
function makeHullMaps() {
  const S = 512;
  const rng = (() => {
    let s = 987654321;
    return () => ((s = (s * 16807) % 2147483647) / 2147483647);
  })();

  const colorC = document.createElement('canvas');
  const bumpC = document.createElement('canvas');
  const roughC = document.createElement('canvas');
  colorC.width = colorC.height = bumpC.width = bumpC.height = roughC.width = roughC.height = S;
  const col = colorC.getContext('2d');
  const bmp = bumpC.getContext('2d');
  const rgh = roughC.getContext('2d');

  // base coats
  col.fillStyle = '#b4b9c2';
  col.fillRect(0, 0, S, S);
  bmp.fillStyle = '#808080'; // neutral height
  bmp.fillRect(0, 0, S, S);
  rgh.fillStyle = '#8c8c8c'; // mid roughness (multiplied into material)
  rgh.fillRect(0, 0, S, S);

  // --- irregular panel grid ---
  const xs = [0];
  const ys = [0];
  let p = 0;
  while (p < S) {
    p += 36 + rng() * 68;
    xs.push(Math.min(S, p));
  }
  p = 0;
  while (p < S) {
    p += 30 + rng() * 60;
    ys.push(Math.min(S, p));
  }

  for (let yi = 0; yi < ys.length - 1; yi++) {
    for (let xi = 0; xi < xs.length - 1; xi++) {
      const x = xs[xi];
      const y = ys[yi];
      const w = xs[xi + 1] - x;
      const h = ys[yi + 1] - y;
      // per-panel tint + roughness variation
      const tone = (rng() - 0.5) * 26;
      col.fillStyle = `rgba(${180 + tone | 0}, ${184 + tone | 0}, ${194 + tone | 0}, 0.35)`;
      col.fillRect(x, y, w, h);
      rgh.fillStyle = `rgba(140,140,140,${0.15 + rng() * 0.3})`;
      rgh.fillRect(x, y, w, h);

      // grime streak trailing from some panel edges
      if (rng() < 0.3) {
        const sx = x + rng() * w;
        const grad = col.createLinearGradient(sx, y, sx, y + h * 0.9);
        grad.addColorStop(0, 'rgba(40,44,52,0.28)');
        grad.addColorStop(1, 'rgba(40,44,52,0)');
        col.fillStyle = grad;
        col.fillRect(sx - 1.5, y, 3 + rng() * 4, h * 0.9);
        rgh.fillStyle = 'rgba(220,220,220,0.25)'; // grime is rough
        rgh.fillRect(sx - 1.5, y, 3, h * 0.6);
      }
    }
  }

  // --- seams: dark in color, recessed in bump, rough at the edge ---
  const seam = (x1, y1, x2, y2) => {
    for (const [ctx2, style, lw] of [
      [col, 'rgba(38,42,52,0.62)', 1.2],
      [bmp, 'rgba(30,30,30,0.9)', 1.6],
      [rgh, 'rgba(205,205,205,0.5)', 1.2],
    ]) {
      ctx2.strokeStyle = style;
      ctx2.lineWidth = lw;
      ctx2.beginPath();
      ctx2.moveTo(x1, y1);
      ctx2.lineTo(x2, y2);
      ctx2.stroke();
    }
  };
  for (const x of xs) seam(x, 0, x, S);
  for (const y of ys) seam(0, y, S, y);

  // --- rivet lines along seams (raised in bump) ---
  for (const y of ys) {
    if (rng() < 0.4) continue;
    for (let x = 4; x < S; x += 9 + rng() * 5) {
      col.fillStyle = 'rgba(60,66,78,0.55)';
      col.fillRect(x, y + 3, 1.6, 1.6);
      bmp.fillStyle = 'rgba(230,230,230,0.9)';
      bmp.fillRect(x, y + 3, 1.8, 1.8);
    }
  }

  // --- scuffs and chipped paint ---
  for (let i = 0; i < 90; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const len = 2 + rng() * 9;
    const ang = rng() * Math.PI;
    col.strokeStyle = rng() < 0.5 ? 'rgba(226,230,238,0.4)' : 'rgba(52,58,70,0.4)';
    col.lineWidth = 0.8;
    col.beginPath();
    col.moveTo(x, y);
    col.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    col.stroke();
  }

  const mk = (cnv) => {
    const t = new THREE.CanvasTexture(cnv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  };
  return { map: mk(colorC), bump: mk(bumpC), rough: mk(roughC) };
}

/* ==========================================================================
 * Asset factory
 * ======================================================================== */

export function createAssets() {
  const geos = [];
  const mats = [];
  const track = (x, list) => (list.push(x), x);
  const G = (g) => track(g, geos);
  const M = (m) => track(m, mats);

  const hullMaps = makeHullMaps();
  const texs = [hullMaps.map, hullMaps.bump, hullMaps.rough]; // disposed with assets

  /* ---- shared materials ---- */

  // Painted-alloy PBR: color + embossed seams (bump) + weathered roughness,
  // lit by the scene environment map (set in world.js) for real reflections.
  const hullMat = (color) =>
    M(
      new THREE.MeshStandardMaterial({
        color,
        metalness: 0.72,
        roughness: 0.85, // multiplied by the roughness map
        map: hullMaps.map,
        bumpMap: hullMaps.bump,
        bumpScale: 0.02,
        roughnessMap: hullMaps.rough,
        envMapIntensity: 1.1,
      })
    );

  const darkMat = M(
    new THREE.MeshStandardMaterial({
      color: 0x2a303c,
      metalness: 0.78,
      roughness: 0.75,
      map: hullMaps.map,
      bumpMap: hullMaps.bump,
      bumpScale: 0.02,
      roughnessMap: hullMaps.rough,
      envMapIntensity: 1.0,
    })
  );

  const glassMat = M(
    new THREE.MeshStandardMaterial({
      color: 0x081018,
      metalness: 0.95,
      roughness: 0.08,
      emissive: 0x1a3a55,
      emissiveIntensity: 0.6,
    })
  );

  const emissiveMat = (color, intensity = 2.4) =>
    M(
      new THREE.MeshStandardMaterial({
        color: 0x05070d,
        emissive: color,
        emissiveIntensity: intensity,
        metalness: 0.2,
        roughness: 0.5,
      })
    );

  const additiveMat = (color, opacity = 0.9) =>
    M(
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );

  /* ---- shared geometries ---- */

  // Enemies spawn continuously — cache every part geometry by key so a
  // hundred drones share one set of buffers instead of allocating fresh.
  const geoCache = new Map();
  const Gc = (key, make) => {
    if (!geoCache.has(key)) geoCache.set(key, G(make()));
    return geoCache.get(key);
  };

  // Long, bright tracer for player fire — reads instantly against the nebula
  const boltGeo = G(new THREE.CylinderGeometry(0.11, 0.16, 3.1, 6));
  const orbGeo = G(new THREE.SphereGeometry(0.36, 8, 6));
  const glowGeo = G(new THREE.SphereGeometry(0.5, 8, 6));

  /* ---- static per-faction materials (created once, reused per spawn;
   *      per-instance materials exist only where emissive is ANIMATED,
   *      i.e. lancer telegraph strips and mine fuse cores) ---- */

  const navRedMat = emissiveMat(0xff453a, 2.0); // port
  const navGreenMat = emissiveMat(0x32d74b, 2.0); // starboard

  const droneHullM = hullMat(0xb87882);
  const droneEyeM = emissiveMat(ENEMIES.drone.color, 3.0);
  const droneTrimM = emissiveMat(ENEMIES.drone.color, 1.4);
  const strikerHullM = hullMat(0xc09a6a);
  const strikerGlowM = emissiveMat(ENEMIES.striker.color, 2.8);
  const wardenHullM = hullMat(0x9d90c4);
  const wardenGlowM = emissiveMat(ENEMIES.warden.color, 2.5);
  const lancerHullM = hullMat(0x7ab296);
  const lancerTipM = emissiveMat(ENEMIES.lancer.color, 2.5);
  const seederHullM = hullMat(0xc2ae6e);
  const seederPodM = emissiveMat(ENEMIES.seeder.color, 2.3);

  /* ---- enemy health bars (readability, like a classic shmup) ---- */

  const hpGeo = G(new THREE.PlaneGeometry(1, 1));
  const hpBgMat = M(
    new THREE.MeshBasicMaterial({ color: 0x060a10, transparent: true, opacity: 0.68, depthTest: false })
  );
  const hpFillMat = M(
    new THREE.MeshBasicMaterial({ color: 0x7dff9a, transparent: true, opacity: 0.95, depthTest: false })
  );

  function attachHpBar(grp, radius) {
    const w = Math.max(2.8, radius * 2.2);
    const bar = new THREE.Group();
    const bg = new THREE.Mesh(hpGeo, hpBgMat);
    bg.scale.set(w, 0.55, 1);
    bg.renderOrder = 40;
    const fill = new THREE.Mesh(hpGeo, hpFillMat);
    fill.scale.set(w - 0.16, 0.36, 1);
    fill.position.z = 0.02;
    fill.renderOrder = 41;
    bar.add(bg, fill);
    bar.position.set(0, radius + 1.25, 2.4);
    grp.add(bar);
    grp.userData.hpBar = { fill, w: w - 0.16 };
  }

  /* ------------------------------------------------------------------------
   * PLAYER SHIPS (per hull variant; nose points +Y, toward the enemy)
   * ---------------------------------------------------------------------- */

  function buildPlayer(hullId, accentHex) {
    const accent = emissiveMat(accentHex, 2.6);
    const engine = additiveMat(accentHex, 0.85);
    const alloy = hullMat(0x9daabc); // light airframe alloy
    const alloyMid = hullMat(0x67728a); // trim / frames
    const alloyDark = hullMat(0x3a4150); // anti-glare + stealth panels
    const grp = new THREE.Group();

    // ---- fuselage: flattened faceted body tapering to the nose ----
    const fus = new THREE.Mesh(Gc('p-fus', () => new THREE.CylinderGeometry(0.3, 0.82, 4.6, 6)), alloy);
    fus.scale.z = 0.6;
    fus.position.y = 0.3;
    grp.add(fus);

    // chine strakes running along the fuselage sides
    const strakeGeo = Gc('p-strake', () => new THREE.BoxGeometry(0.18, 3.1, 0.2));
    for (const s of [-1, 1]) {
      const st = new THREE.Mesh(strakeGeo, alloyMid);
      st.position.set(s * 0.6, 0.1, 0.1);
      st.rotation.z = s * -0.07;
      grp.add(st);
    }

    // ---- anti-glare nose cone + squadron accent ring ----
    const nose = new THREE.Mesh(Gc('p-nose', () => new THREE.ConeGeometry(0.3, 1.35, 6)), alloyDark);
    nose.scale.z = 0.6;
    nose.position.y = 3.25;
    grp.add(nose);
    const noseRing = new THREE.Mesh(Gc('p-nosering', () => new THREE.CylinderGeometry(0.33, 0.37, 0.16, 6)), accent);
    noseRing.scale.z = 0.6;
    noseRing.position.y = 2.5;
    grp.add(noseRing);

    // ---- cockpit: framed glass canopy ----
    const frame = new THREE.Mesh(Gc('p-frame', () => new THREE.SphereGeometry(0.5, 10, 8)), alloyMid);
    frame.scale.set(0.62, 1.5, 0.4);
    frame.position.set(0, 1.15, 0.38);
    grp.add(frame);
    const canopy = new THREE.Mesh(Gc('p-canopy', () => new THREE.SphereGeometry(0.42, 10, 8)), glassMat);
    canopy.scale.set(0.58, 1.42, 0.44);
    canopy.position.set(0, 1.15, 0.48);
    grp.add(canopy);

    // dorsal spine back to the tail
    const spine = new THREE.Mesh(Gc('p-spine', () => new THREE.BoxGeometry(0.3, 2.6, 0.14)), alloyDark);
    spine.position.set(0, -0.9, 0.4);
    grp.add(spine);

    // ---- wings: plane + leading edge + stripe + nav lights + cannons ----
    const wingGeo = Gc('p-wing', () => new THREE.BoxGeometry(2.6, 1.35, 0.12));
    const edgeGeo = Gc('p-edge', () => new THREE.BoxGeometry(2.45, 0.22, 0.15));
    const stripeGeo = Gc('p-stripe', () => new THREE.BoxGeometry(0.5, 1.15, 0.14));
    const navGeo = Gc('p-nav', () => new THREE.SphereGeometry(0.12, 6, 5));
    const cannonGeo = Gc('p-cannon', () => new THREE.CylinderGeometry(0.09, 0.12, 1.5, 6));
    const cannonTipGeo = Gc('p-cantip', () => new THREE.CylinderGeometry(0.05, 0.05, 0.45, 6));
    for (const s of [-1, 1]) {
      const w = new THREE.Mesh(wingGeo, alloy);
      w.position.set(s * 1.72, -0.85, 0);
      w.rotation.z = s * -0.42;
      grp.add(w);
      const le = new THREE.Mesh(edgeGeo, alloyDark); // leading edge
      le.position.set(s * 1.62, -0.32, 0.03);
      le.rotation.z = s * -0.42;
      grp.add(le);
      const stripe = new THREE.Mesh(stripeGeo, accent); // squadron stripe
      stripe.position.set(s * 2.34, -1.18, 0.03);
      stripe.rotation.z = s * -0.42;
      grp.add(stripe);
      // port-red / starboard-green navigation lights
      const nav = new THREE.Mesh(navGeo, s < 0 ? navRedMat : navGreenMat);
      nav.position.set(s * 2.9, -1.6, 0.1);
      grp.add(nav);
      // wing cannons — sit on the actual gameplay muzzle line (±1.0 world)
      const cannon = new THREE.Mesh(cannonGeo, alloyDark);
      cannon.position.set(s * 0.69, 1.55, -0.02);
      grp.add(cannon);
      const tip = new THREE.Mesh(cannonTipGeo, alloyMid);
      tip.position.set(s * 0.69, 2.5, -0.02);
      grp.add(tip);
    }

    // tail plane
    const tail = new THREE.Mesh(Gc('p-tail', () => new THREE.BoxGeometry(1.7, 0.75, 0.1)), alloyMid);
    tail.position.set(0, -2.05, 0.06);
    grp.add(tail);

    // sensor greebles on the hull top
    const greebleGeo = Gc('p-greeble', () => new THREE.BoxGeometry(0.28, 0.5, 0.14));
    const g1 = new THREE.Mesh(greebleGeo, alloyMid);
    g1.position.set(0.26, 2.0, 0.26);
    grp.add(g1);
    const g2 = new THREE.Mesh(greebleGeo, alloyDark);
    g2.position.set(-0.3, -0.15, 0.32);
    grp.add(g2);

    // ---- engine block + nozzles + glow (game pulses via refs.engineGlows) ----
    const block = new THREE.Mesh(Gc('p-engblock', () => new THREE.BoxGeometry(1.5, 0.9, 0.5)), alloyDark);
    block.position.set(0, -1.85, -0.02);
    grp.add(block);

    const engineGlows = [];
    const engGeo = Gc('p-eng', () => new THREE.CylinderGeometry(0.28, 0.34, 1.0, 8));
    const engineXs = hullId === 'specter' ? [0] : hullId === 'bastion' ? [-0.95, 0, 0.95] : [-0.55, 0.55];
    for (const ex of engineXs) {
      const eng = new THREE.Mesh(engGeo, alloyMid);
      eng.position.set(ex, -2.25, 0);
      grp.add(eng);
      const glow = new THREE.Mesh(glowGeo, engine);
      glow.scale.setScalar(0.6);
      glow.position.set(ex, -2.9, 0);
      grp.add(glow);
      engineGlows.push(glow);
    }

    // ---- hull-specific silhouettes ----
    if (hullId === 'specter') {
      grp.scale.set(0.82, 1.14, 0.9);
      const fin = new THREE.Mesh(Gc('p-fin', () => new THREE.BoxGeometry(0.12, 1.5, 0.9)), alloyDark);
      fin.position.set(0, -1.3, 0.55);
      fin.rotation.x = -0.35;
      grp.add(fin);
    } else if (hullId === 'bastion') {
      grp.scale.set(1.22, 0.96, 1.05);
      const podGeo = Gc('p-pod', () => new THREE.BoxGeometry(0.7, 1.9, 0.7));
      for (const side of [-1, 1]) {
        const pod = new THREE.Mesh(podGeo, alloyDark);
        pod.position.set(side * 2.1, 0.15, -0.05);
        grp.add(pod);
        const tip = new THREE.Mesh(Gc('p-podtip', () => new THREE.CylinderGeometry(0.12, 0.12, 0.5, 6)), accent);
        tip.position.set(side * 2.1, 1.25, 0);
        grp.add(tip);
      }
    }

    grp.userData.refs = { engineGlows, engineMat: engine };
    // Visual presence: the ship reads larger than its hit sphere
    // (PLAYER.radius is unchanged, so the hitbox stays forgiving).
    grp.scale.multiplyScalar(1.45);
    return grp;
  }

  /* ------------------------------------------------------------------------
   * ENEMIES (nose points -Y, toward the player)
   * ---------------------------------------------------------------------- */

  const builders = {
    // Interceptor drone: armored core with four hull petals, sensor eye,
    // rotating equator ring, rear antenna mast.
    drone() {
      const grp = new THREE.Group();
      const shell = new THREE.Mesh(Gc('e-drone-core', () => new THREE.OctahedronGeometry(0.85)), droneHullM);
      shell.scale.set(1, 1.2, 0.8);
      grp.add(shell);

      const petalGeo = Gc('e-drone-petal', () => new THREE.BoxGeometry(0.72, 0.5, 0.14));
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const petal = new THREE.Mesh(petalGeo, darkMat);
        petal.position.set(Math.cos(a) * 0.85, Math.sin(a) * 0.85, 0.22);
        petal.rotation.z = a + Math.PI / 2;
        grp.add(petal);
      }

      const eye = new THREE.Mesh(orbGeo, droneEyeM);
      eye.scale.setScalar(0.8);
      eye.position.set(0, -0.72, 0.15);
      grp.add(eye);

      const mast = new THREE.Mesh(Gc('e-drone-mast', () => new THREE.CylinderGeometry(0.04, 0.04, 0.8, 4)), darkMat);
      mast.position.set(0, 1.05, 0.1);
      grp.add(mast);

      // glowing faction ring — defines the silhouette at any distance
      const ring = new THREE.Mesh(Gc('e-drone-ring', () => new THREE.TorusGeometry(1.15, 0.09, 6, 22)), droneTrimM);
      grp.add(ring);
      grp.userData.spin = ring;
      return grp;
    },

    // Dart fighter: faceted fuselage, canopy glint, swept wings with dark
    // leading edges, twin tail fins, engine glow.
    striker() {
      const grp = new THREE.Group();
      const body = new THREE.Mesh(Gc('e-striker-body', () => new THREE.ConeGeometry(0.48, 2.7, 6)), strikerHullM);
      body.rotation.x = Math.PI; // nose toward player
      body.scale.z = 0.7;
      grp.add(body);

      const canopy = new THREE.Mesh(Gc('e-striker-canopy', () => new THREE.SphereGeometry(0.22, 8, 6)), glassMat);
      canopy.scale.set(0.8, 1.5, 0.6);
      canopy.position.set(0, -0.15, 0.25);
      grp.add(canopy);

      const wingGeo = Gc('e-striker-wing', () => new THREE.BoxGeometry(1.8, 0.68, 0.1));
      const edgeGeo = Gc('e-striker-edge', () => new THREE.BoxGeometry(1.7, 0.16, 0.12));
      for (const side of [-1, 1]) {
        const w = new THREE.Mesh(wingGeo, strikerHullM);
        w.position.set(side * 1.02, 0.55, 0);
        w.rotation.z = side * 0.55;
        grp.add(w);
        const le = new THREE.Mesh(edgeGeo, darkMat);
        le.position.set(side * 1.0, 0.32, 0.03);
        le.rotation.z = side * 0.55;
        grp.add(le);
      }

      const finGeo = Gc('e-striker-fin', () => new THREE.BoxGeometry(0.1, 0.55, 0.5));
      for (const side of [-1, 1]) {
        const fin = new THREE.Mesh(finGeo, darkMat);
        fin.position.set(side * 0.35, 1.05, 0.2);
        grp.add(fin);
        // wingtip running lights
        const tipLight = new THREE.Mesh(orbGeo, strikerGlowM);
        tipLight.scale.setScalar(0.28);
        tipLight.position.set(side * 1.72, 0.95, 0.05);
        grp.add(tipLight);
      }

      // nose sensor light
      const noseLight = new THREE.Mesh(orbGeo, strikerGlowM);
      noseLight.scale.setScalar(0.32);
      noseLight.position.set(0, -1.3, 0.1);
      grp.add(noseLight);

      const tail = new THREE.Mesh(orbGeo, strikerGlowM);
      tail.scale.setScalar(0.65);
      tail.position.y = 1.35;
      grp.add(tail);
      return grp;
    },

    // Armored gunship: hex hull under a top armor plate, four gun barrels
    // facing the player, glowing shield edge, command dome.
    warden() {
      const grp = new THREE.Group();
      const bulk = new THREE.Mesh(Gc('e-warden-bulk', () => new THREE.CylinderGeometry(1.7, 2.0, 1.3, 6)), wardenHullM);
      bulk.rotation.x = Math.PI / 2;
      grp.add(bulk);

      const plateTop = new THREE.Mesh(Gc('e-warden-top', () => new THREE.CylinderGeometry(1.35, 1.45, 0.28, 6)), darkMat);
      plateTop.rotation.x = Math.PI / 2;
      plateTop.position.z = 0.75;
      grp.add(plateTop);

      const dome = new THREE.Mesh(Gc('e-warden-dome', () => new THREE.SphereGeometry(0.5, 10, 8)), wardenGlowM);
      dome.scale.set(1, 1, 0.55);
      dome.position.z = 0.95;
      grp.add(dome);

      // forward gun battery
      const gunGeo = Gc('e-warden-gun', () => new THREE.CylinderGeometry(0.09, 0.11, 1.1, 6));
      for (const gx of [-1.15, -0.4, 0.4, 1.15]) {
        const gun = new THREE.Mesh(gunGeo, darkMat);
        gun.position.set(gx, -1.85, 0.15);
        grp.add(gun);
      }

      // frontal armor plate with glowing edge — reads as "shielded"
      const plate = new THREE.Mesh(Gc('e-warden-plate', () => new THREE.BoxGeometry(3.6, 0.35, 1.5)), darkMat);
      plate.position.y = -1.35;
      grp.add(plate);
      const edge = new THREE.Mesh(Gc('e-warden-edge', () => new THREE.BoxGeometry(3.6, 0.1, 0.16)), wardenGlowM);
      edge.position.set(0, -1.55, 0.55);
      grp.add(edge);

      // flank running rails
      const railGeo = Gc('e-warden-rail', () => new THREE.BoxGeometry(0.12, 1.4, 0.14));
      for (const side of [-1, 1]) {
        const rail = new THREE.Mesh(railGeo, wardenGlowM);
        rail.position.set(side * 1.85, 0.1, 0.4);
        grp.add(rail);
      }

      grp.userData.spin = bulk;
      return grp;
    },

    // Spear frame: long needle hull, collar ring, cross stabilizers, nose
    // tip light; telegraph strips flare before the dash (per-instance mats).
    lancer() {
      const grp = new THREE.Group();
      const needle = new THREE.Mesh(Gc('e-lancer-needle', () => new THREE.ConeGeometry(0.34, 3.6, 5)), lancerHullM);
      needle.rotation.x = Math.PI;
      grp.add(needle);

      const tipLight = new THREE.Mesh(orbGeo, lancerTipM);
      tipLight.scale.setScalar(0.45);
      tipLight.position.y = -1.85;
      grp.add(tipLight);

      const collar = new THREE.Mesh(Gc('e-lancer-collar', () => new THREE.TorusGeometry(0.5, 0.12, 6, 14)), darkMat);
      collar.rotation.x = Math.PI / 2;
      collar.position.y = 0.35;
      grp.add(collar);
      // glowing collar band over the dark ring
      const band = new THREE.Mesh(Gc('e-lancer-band', () => new THREE.TorusGeometry(0.52, 0.05, 6, 14)), lancerTipM);
      band.rotation.x = Math.PI / 2;
      band.position.y = 0.35;
      grp.add(band);

      const stabGeo = Gc('e-lancer-stab', () => new THREE.BoxGeometry(1.15, 0.42, 0.08));
      for (const side of [-1, 1]) {
        const v = new THREE.Mesh(stabGeo, darkMat);
        v.position.set(side * 0.6, 1.05, 0);
        v.rotation.z = side * 0.85;
        grp.add(v);
        const vTop = new THREE.Mesh(stabGeo, darkMat);
        vTop.scale.setScalar(0.6);
        vTop.position.set(side * 0.3, 1.35, 0.28);
        vTop.rotation.z = side * 0.5;
        grp.add(vTop);
      }

      const telegraphMats = [];
      const stripGeo = Gc('e-lancer-strip', () => new THREE.BoxGeometry(0.1, 1.6, 0.12));
      for (const side of [-1, 1]) {
        const tm = emissiveMat(ENEMIES.lancer.color, 1.2); // animated per instance
        const strip = new THREE.Mesh(stripGeo, tm);
        strip.position.set(side * 0.24, -0.4, 0.14);
        grp.add(strip);
        telegraphMats.push(tm);
      }
      grp.userData.refs = { telegraphMats };
      return grp;
    },

    // Mine carrier: flattened hull, bridge fin, mine racks slung under the
    // beam, amber ordnance pods, rotating belt.
    seeder() {
      const grp = new THREE.Group();
      const body = new THREE.Mesh(Gc('e-seeder-body', () => new THREE.SphereGeometry(1.35, 12, 9)), seederHullM);
      body.scale.set(1.2, 1, 0.7);
      grp.add(body);

      const bridge = new THREE.Mesh(Gc('e-seeder-bridge', () => new THREE.BoxGeometry(0.34, 1.1, 0.4)), darkMat);
      bridge.position.set(0, 0.45, 0.75);
      grp.add(bridge);

      const rackGeo = Gc('e-seeder-rack', () => new THREE.BoxGeometry(0.5, 1.6, 0.3));
      for (const side of [-1, 1]) {
        const rack = new THREE.Mesh(rackGeo, darkMat);
        rack.position.set(side * 1.05, -0.3, -0.4);
        grp.add(rack);
      }

      const belt = new THREE.Mesh(Gc('e-seeder-belt', () => new THREE.TorusGeometry(1.5, 0.14, 6, 20)), darkMat);
      grp.add(belt);

      // amber beacon segments riding the belt
      const beaconGeo = Gc('e-seeder-beacon', () => new THREE.BoxGeometry(0.34, 0.14, 0.18));
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.5;
        const beacon = new THREE.Mesh(beaconGeo, seederPodM);
        beacon.position.set(Math.cos(a) * 1.5, Math.sin(a) * 1.5, 0.1);
        beacon.rotation.z = a + Math.PI / 2;
        belt.add(beacon); // rides the rotating belt
      }

      const podGeo = Gc('e-seeder-pod', () => new THREE.SphereGeometry(0.28, 8, 6));
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const pod = new THREE.Mesh(podGeo, seederPodM);
        pod.position.set(Math.cos(a) * 1.55, Math.sin(a) * 1.35, 0.3);
        grp.add(pod);
      }
      grp.userData.spin = belt;
      return grp;
    },

    mine() {
      const grp = new THREE.Group();
      const shell = new THREE.Mesh(Gc('e-mine-shell', () => new THREE.TetrahedronGeometry(0.75)), darkMat);
      grp.add(shell);
      const spikeGeo = Gc('e-mine-spike', () => new THREE.ConeGeometry(0.08, 0.5, 4));
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        const spike = new THREE.Mesh(spikeGeo, darkMat);
        spike.position.set(Math.cos(a) * 0.6, Math.sin(a) * 0.6, 0);
        spike.rotation.z = a - Math.PI / 2;
        grp.add(spike);
      }
      const core = new THREE.Mesh(orbGeo, emissiveMat(ENEMIES.mine.color, 2.6)); // animated per instance
      core.scale.setScalar(0.6);
      grp.add(core);
      grp.userData.spin = shell;
      grp.userData.refs = { pulseMat: core.material };
      return grp;
    },
  };

  function buildEnemy(type) {
    const grp = builders[type]();
    // Every hostile except the tiny mines carries a health bar — the same
    // at-a-glance readability classic vertical shooters use.
    if (type !== 'mine') attachHpBar(grp, ENEMIES[type].radius);
    // Visuals run larger than the hit sphere: easier to read from the
    // top-down camera, and the forgiving hitbox feels fair.
    grp.scale.setScalar(1.5);
    return grp;
  }

  /* ------------------------------------------------------------------------
   * BOSS — the Gate Sentinel
   * ---------------------------------------------------------------------- */

  function buildBoss() {
    const grp = new THREE.Group();
    const armor = hullMat(0x8d80b8); // bright violet alloy, same family as wardens
    const armorDark = darkMat;

    // central core behind an iris of armor segments; the game scales the
    // segments apart when the core "opens" (weak-point window)
    const coreMat = emissiveMat(0x66f0ff, 1.2);
    const core = new THREE.Mesh(G(new THREE.SphereGeometry(2.1, 16, 12)), coreMat);
    grp.add(core);

    const irisSegs = [];
    const segGeo = G(new THREE.TorusGeometry(3.4, 1.05, 8, 8, Math.PI / 3.4));
    const segPlateGeo = G(new THREE.TorusGeometry(3.4, 0.5, 6, 8, Math.PI / 4.2));
    for (let i = 0; i < 6; i++) {
      const seg = new THREE.Mesh(segGeo, armor);
      seg.rotation.z = (i / 6) * Math.PI * 2;
      grp.add(seg);
      irisSegs.push(seg);
      // darker armor plating layered on each iris segment (parented so it
      // spreads with the iris; transform is relative to the segment)
      const plate = new THREE.Mesh(segPlateGeo, armorDark);
      plate.rotation.z = 0.08;
      plate.position.z = 0.6;
      seg.add(plate);
    }

    // radial structural spokes hub → ring
    const spokeGeo = G(new THREE.BoxGeometry(0.6, 1.9, 0.5));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const spoke = new THREE.Mesh(spokeGeo, armorDark);
      spoke.position.set(Math.cos(a) * 4.3, Math.sin(a) * 4.3, 0.1);
      spoke.rotation.z = a + Math.PI / 2;
      grp.add(spoke);
    }

    // outer hull ring + double glowing trim + running lights
    const hullRing = new THREE.Mesh(G(new THREE.TorusGeometry(5.1, 0.65, 8, 28)), armor);
    grp.add(hullRing);
    const trimMat = emissiveMat(0xc44dff, 2.6);
    const trim = new THREE.Mesh(G(new THREE.TorusGeometry(5.1, 0.14, 6, 28)), trimMat);
    trim.position.z = 0.55;
    grp.add(trim);
    const trimInner = new THREE.Mesh(G(new THREE.TorusGeometry(4.45, 0.09, 6, 28)), trimMat);
    trimInner.position.z = 0.4;
    grp.add(trimInner);
    const lightGeo = G(new THREE.SphereGeometry(0.22, 6, 5));
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const rl = new THREE.Mesh(lightGeo, trimMat);
      rl.position.set(Math.cos(a) * 5.1, Math.sin(a) * 5.1, 0.75);
      hullRing.add(rl); // rides the slowly rotating ring
    }

    // command tower on the dorsal hub
    const tower = new THREE.Mesh(G(new THREE.CylinderGeometry(0.5, 0.75, 1.1, 6)), armorDark);
    tower.rotation.x = Math.PI / 2;
    tower.position.set(0, 3.4, 0.9);
    grp.add(tower);
    const towerDome = new THREE.Mesh(G(new THREE.SphereGeometry(0.4, 8, 6)), coreMat);
    towerDome.position.set(0, 3.4, 1.55);
    grp.add(towerDome);

    // shoulder cannon pods with twin barrels
    const podGeo = G(new THREE.BoxGeometry(2.3, 1.7, 1.7));
    const podPlateGeo = G(new THREE.BoxGeometry(2.5, 0.5, 1.9));
    const barrelGeo = G(new THREE.CylinderGeometry(0.14, 0.17, 1.6, 6));
    const podTips = [];
    for (const side of [-1, 1]) {
      const pod = new THREE.Mesh(podGeo, armor);
      pod.position.set(side * 6.6, 0.4, 0);
      grp.add(pod);
      const podPlate = new THREE.Mesh(podPlateGeo, armorDark);
      podPlate.position.set(side * 6.6, 1.0, 0.2);
      grp.add(podPlate);
      for (const bx of [-0.45, 0.45]) {
        const barrel = new THREE.Mesh(barrelGeo, armorDark);
        barrel.position.set(side * 6.6 + bx, -0.9, 0.2);
        grp.add(barrel);
      }
      const tipMat = emissiveMat(0xff5c6a, 2.4);
      const tip = new THREE.Mesh(G(new THREE.CylinderGeometry(0.24, 0.3, 1.1, 8)), tipMat);
      tip.position.set(side * 6.6, -1.6, 0.2);
      grp.add(tip);
      podTips.push(tipMat);
    }

    // rear thruster glows (dorsal edge, away from the player)
    const thrusterMat = additiveMat(0x9f7bff, 0.8);
    for (const tx of [-2.2, 0, 2.2]) {
      const th = new THREE.Mesh(glowGeo, thrusterMat);
      th.scale.setScalar(0.8);
      th.position.set(tx, 5.6, 0);
      grp.add(th);
    }

    grp.userData.refs = { core, coreMat, irisSegs, podTips, hullRing };
    // proportional presence to match the 1.5× enemy fleet (hitbox in data.js)
    grp.scale.setScalar(1.25);
    return grp;
  }

  /* ------------------------------------------------------------------------
   * Bolts / pickups
   * ---------------------------------------------------------------------- */

  /* ---- projectile sprites (photographic, not geometric) -------------- */

  // Tracer: a hot white core inside a soft glow envelope, exactly how
  // tracer rounds render in long-exposure photography.
  const tracerTex = (() => {
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 128;
    const g = c.getContext('2d');
    g.shadowColor = 'rgba(190,230,255,1)';
    g.shadowBlur = 9;
    g.strokeStyle = 'rgba(210,240,255,0.9)';
    g.lineCap = 'round';
    g.lineWidth = 5;
    g.beginPath();
    g.moveTo(16, 14);
    g.lineTo(16, 114);
    g.stroke();
    g.shadowBlur = 4;
    g.strokeStyle = '#ffffff';
    g.lineWidth = 2.2;
    g.beginPath();
    g.moveTo(16, 10);
    g.lineTo(16, 118);
    g.stroke();
    const t = new THREE.CanvasTexture(c);
    texs.push(t);
    return t;
  })();

  // Plasma: white-hot center falling off through the tint color — an
  // energy ball with a real luminance profile instead of a flat sphere.
  const plasmaTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.25, 'rgba(255,255,255,0.9)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.35)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c);
    texs.push(t);
    return t;
  })();

  // Projectile footprints scaled to the 1.45×/1.5× ship ratio
  const tracerGeo = G(new THREE.PlaneGeometry(0.85, 4.6));
  const plasmaGeo = G(new THREE.PlaneGeometry(2.6, 2.6));
  const tracerMat = M(
    new THREE.MeshBasicMaterial({
      map: tracerTex,
      color: 0xdff2ff,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  const plasmaMats = new Map(); // per-color sprite materials (cached)
  const plasmaCoreMats = new Map();

  function buildPlayerBolt() {
    return new THREE.Mesh(tracerGeo, tracerMat);
  }

  function buildEnemyBolt(colorHex) {
    let pm = plasmaMats.get(colorHex);
    if (!pm) {
      pm = M(
        new THREE.MeshBasicMaterial({
          map: plasmaTex,
          color: colorHex,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      plasmaMats.set(colorHex, pm);
    }
    let cm = plasmaCoreMats.get(colorHex);
    if (!cm) {
      cm = M(new THREE.MeshBasicMaterial({ color: colorHex }));
      plasmaCoreMats.set(colorHex, cm);
    }
    const grp = new THREE.Group();
    // solid core keeps the hard occluding edge (never mistaken for a star)…
    const core = new THREE.Mesh(orbGeo, cm);
    core.scale.setScalar(1.05);
    // …while the sprite supplies the white-hot plasma falloff around it
    const sprite = new THREE.Mesh(plasmaGeo, pm);
    sprite.position.z = 0.05;
    grp.add(core, sprite);
    return grp;
  }

  const pickupBuilders = {
    alloy() {
      const m = new THREE.Mesh(G(new THREE.TetrahedronGeometry(0.52)), emissiveMat(0xffc457, 2.4));
      return m;
    },
    shield() {
      const grp = new THREE.Group();
      grp.add(new THREE.Mesh(G(new THREE.IcosahedronGeometry(0.62, 0)), emissiveMat(0x57c8ff, 2.2)));
      const halo = new THREE.Mesh(G(new THREE.TorusGeometry(0.95, 0.05, 6, 20)), additiveMat(0x57c8ff, 0.6));
      grp.add(halo);
      return grp;
    },
    rapid() {
      const grp = new THREE.Group();
      const chev = G(new THREE.ConeGeometry(0.42, 0.7, 4));
      const mat = emissiveMat(0xffe07a, 2.4);
      const a = new THREE.Mesh(chev, mat);
      a.position.y = 0.3;
      const b = new THREE.Mesh(chev, mat);
      b.position.y = -0.35;
      grp.add(a, b);
      return grp;
    },
    nova() {
      const grp = new THREE.Group();
      grp.add(new THREE.Mesh(G(new THREE.OctahedronGeometry(0.6)), emissiveMat(0xc9a6ff, 2.6)));
      const halo = new THREE.Mesh(G(new THREE.TorusGeometry(0.9, 0.05, 6, 20)), additiveMat(0xc9a6ff, 0.6));
      halo.rotation.x = Math.PI / 2;
      grp.add(halo);
      return grp;
    },
    weapon() {
      // cyan double up-chevron in a halo — "guns up", player accent color
      const grp = new THREE.Group();
      const mat = emissiveMat(0x63e6ff, 2.7);
      const chev = G(new THREE.ConeGeometry(0.44, 0.55, 4));
      const a = new THREE.Mesh(chev, mat);
      a.position.y = 0.34;
      const b = new THREE.Mesh(chev, mat);
      b.position.y = -0.28;
      const halo = new THREE.Mesh(G(new THREE.TorusGeometry(0.95, 0.06, 6, 20)), additiveMat(0x63e6ff, 0.65));
      grp.add(a, b, halo);
      return grp;
    },
  };

  function buildPickup(kind) {
    return pickupBuilders[kind]();
  }

  function dispose() {
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();
    for (const t of texs) t.dispose();
  }

  return { buildPlayer, buildEnemy, buildBoss, buildPlayerBolt, buildEnemyBolt, buildPickup, dispose };
}

/* ==========================================================================
 * ENEMY BEHAVIOR
 * --------------------------------------------------------------------------
 * Entity state objects are plain data; `e.mesh` is attached by game.js.
 * sim interface (provided by game.js):
 *   time, playerX, playerY, diff, rng()
 *   fireBolt(x, y, vx, vy, colorHex)   — enemy projectile
 *   dropMine(x, y)                     — seeder payload
 *   spawnMinion(type, x)               — boss adds
 *   bossSlam()                         — camera/audio hook
 * ======================================================================== */

export function createEnemyState(type, x, opts, diff, rng) {
  const def = ENEMIES[type];
  const e = {
    type,
    def,
    x,
    y: FIELD.spawnY,
    z: 0,
    hp: def.hp * diff.hpMul,
    maxHp: def.hp * diff.hpMul,
    radius: def.radius,
    score: def.score,
    speed: def.speed * diff.speedMul,
    fireT: def.fireEvery > 0 ? def.fireEvery * (0.4 + rng() * 0.8) : 0,
    phase: rng() * Math.PI * 2,
    age: 0,
    dead: false,
    mesh: null,
  };

  switch (type) {
    case 'drone':
      e.baseX = x;
      break;
    case 'striker': {
      const fromLeft = opts && opts.fromLeft != null ? opts.fromLeft : x < 0;
      e.p0 = { x: fromLeft ? FIELD.xMin - 2 : FIELD.xMax + 2, y: 58 + rng() * 10 };
      e.p1 = { x: (rng() - 0.5) * 16, y: 40 };
      e.p2 = { x: fromLeft ? FIELD.xMax + 6 : FIELD.xMin - 6, y: 6 + rng() * 8 };
      e.s = 0;
      e.dur = 3.3 / diff.speedMul;
      e.fired = false;
      e.x = e.p0.x;
      e.y = e.p0.y;
      break;
    }
    case 'warden':
      e.holdY = 40 + rng() * 8;
      break;
    case 'lancer':
      e.state = 'descend';
      e.holdY = 46 + rng() * 8;
      e.aimT = 0;
      e.dashVx = 0;
      e.dashVy = 0;
      break;
    case 'seeder': {
      const fromLeft = rng() < 0.5;
      e.x = fromLeft ? FIELD.xMin - 3 : FIELD.xMax + 3;
      e.dir = fromLeft ? 1 : -1;
      e.y = 54 + rng() * 8;
      e.baseY = e.y;
      break;
    }
    case 'mine':
      e.x = x;
      e.y = opts && opts.y != null ? opts.y : FIELD.spawnY;
      e.armT = 0.6;
      e.lifeT = 15;
      e.vx = 0;
      e.vy = -def.speed * 0.6;
      break;
  }
  return e;
}

function aimAtPlayer(e, sim, speed) {
  const dx = sim.playerX - e.x;
  const dy = sim.playerY - e.y;
  const len = Math.hypot(dx, dy) || 1;
  return { vx: (dx / len) * speed, vy: (dy / len) * speed };
}

const BEHAVIORS = {
  drone(e, dt, sim) {
    e.y -= e.speed * dt;
    e.x = e.baseX + Math.sin(sim.time * 1.6 + e.phase) * 3.4;
    if (e.mesh && e.mesh.userData.spin) e.mesh.userData.spin.rotation.z += dt * 2.2;

    e.fireT -= dt * sim.diff.fireMul;
    if (e.fireT <= 0 && e.y > 20 && e.y < 62) {
      e.fireT = e.def.fireEvery * (0.7 + sim.rng() * 0.6);
      // aimed, but with angular jitter — early drones shouldn't be snipers
      const sp = e.def.bulletSpeed * sim.diff.bulletMul;
      const v = aimAtPlayer(e, sim, sp);
      const ang = Math.atan2(v.vy, v.vx) + (sim.rng() - 0.5) * 0.26;
      sim.fireBolt(e.x, e.y - 1.2, Math.cos(ang) * sp, Math.sin(ang) * sp, e.def.color);
    }
    return e.y > FIELD.killY;
  },

  striker(e, dt, sim) {
    e.s += dt / e.dur;
    const t = e.s;
    if (t <= 1) {
      // quadratic bezier swoop
      const a = 1 - t;
      e.x = a * a * e.p0.x + 2 * a * t * e.p1.x + t * t * e.p2.x;
      e.y = a * a * e.p0.y + 2 * a * t * e.p1.y + t * t * e.p2.y;
      if (!e.fired && t > 0.42) {
        e.fired = true;
        const v = aimAtPlayer(e, sim, e.def.bulletSpeed * sim.diff.bulletMul);
        sim.fireBolt(e.x, e.y, v.vx, v.vy, e.def.color);
      }
      // bank into the curve
      if (e.mesh) {
        const dx = 2 * a * (e.p1.x - e.p0.x) + 2 * t * (e.p2.x - e.p1.x);
        e.mesh.rotation.y = Math.max(-1, Math.min(1, -dx * 0.05));
      }
      return true;
    }
    // exit along the tangent
    e.x += (e.p2.x - e.p1.x) * dt * 0.9;
    e.y -= 14 * dt;
    return e.y > FIELD.killY && e.x > FIELD.xMin - 12 && e.x < FIELD.xMax + 12;
  },

  warden(e, dt, sim) {
    if (e.y > e.holdY) {
      e.y -= e.speed * dt;
    } else {
      e.x += Math.sin(sim.time * 0.55 + e.phase) * dt * 3.4;
    }
    if (e.mesh && e.mesh.userData.spin) e.mesh.userData.spin.rotation.y += dt * 0.8;

    e.fireT -= dt * sim.diff.fireMul;
    if (e.fireT <= 0 && e.y < 70) {
      e.fireT = e.def.fireEvery;
      const sp = e.def.bulletSpeed * sim.diff.bulletMul;
      const base = aimAtPlayer(e, sim, sp);
      const ang = Math.atan2(base.vy, base.vx);
      for (const off of [-0.32, 0, 0.32]) {
        sim.fireBolt(e.x, e.y - 1.6, Math.cos(ang + off) * sp, Math.sin(ang + off) * sp, e.def.color);
      }
    }
    return true;
  },

  lancer(e, dt, sim) {
    const refs = e.mesh && e.mesh.userData.refs;
    if (e.state === 'descend') {
      e.y -= e.speed * dt;
      if (e.y <= e.holdY) {
        e.state = 'aim';
        e.aimT = e.def.telegraph;
      }
    } else if (e.state === 'aim') {
      e.aimT -= dt;
      // telegraph: strips flare up before the dash
      if (refs) {
        const k = 1 + (1 - Math.max(0, e.aimT / e.def.telegraph)) * 4;
        for (const m of refs.telegraphMats) m.emissiveIntensity = 1.2 * k;
      }
      if (e.aimT <= 0) {
        e.state = 'dash';
        const v = aimAtPlayer(e, sim, e.def.dashSpeed * sim.diff.speedMul);
        e.dashVx = v.vx;
        e.dashVy = v.vy;
        sim.onLancerDash(e);
      }
    } else {
      e.x += e.dashVx * dt;
      e.y += e.dashVy * dt;
      if (e.mesh) e.mesh.rotation.z = Math.atan2(e.dashVx, -e.dashVy);
    }
    return e.y > FIELD.killY && e.x > FIELD.xMin - 10 && e.x < FIELD.xMax + 10;
  },

  seeder(e, dt, sim) {
    e.x += e.dir * e.speed * dt;
    e.y = e.baseY + Math.sin(sim.time * 1.1 + e.phase) * 2.2;
    if (e.mesh && e.mesh.userData.spin) e.mesh.userData.spin.rotation.z += dt * 1.4;

    // patrol: bounce off the walls, sinking a little lower each pass
    if ((e.dir > 0 && e.x > FIELD.xMax - 2) || (e.dir < 0 && e.x < FIELD.xMin + 2)) {
      e.dir *= -1;
      e.baseY -= 4;
    }

    e.fireT -= dt * sim.diff.fireMul;
    if (e.fireT <= 0 && e.x > FIELD.xMin && e.x < FIELD.xMax) {
      e.fireT = e.def.fireEvery;
      sim.dropMine(e.x, e.y - 1.5);
    }
    return e.baseY > 18; // pushed too deep — withdraws (despawns)
  },

  mine(e, dt, sim) {
    e.age += dt;
    e.armT -= dt;
    e.lifeT -= dt;
    if (e.mesh) {
      if (e.mesh.userData.spin) e.mesh.userData.spin.rotation.x += dt * 3;
      const refs = e.mesh.userData.refs;
      if (refs) refs.pulseMat.emissiveIntensity = 2 + Math.sin(e.age * 8) * 1.4;
    }
    // slow homing drift
    const dx = sim.playerX - e.x;
    const dy = sim.playerY - e.y;
    const len = Math.hypot(dx, dy) || 1;
    const sp = e.speed;
    e.vx += (dx / len) * 8 * dt;
    e.vy += (dy / len) * 8 * dt;
    const v = Math.hypot(e.vx, e.vy);
    if (v > sp) {
      e.vx = (e.vx / v) * sp;
      e.vy = (e.vy / v) * sp;
    }
    e.x += e.vx * dt;
    e.y += e.vy * dt;

    // proximity fuse
    if (e.armT <= 0 && len < e.def.fuseRadius) {
      sim.detonateMine(e);
      return false;
    }
    if (e.lifeT <= 0) {
      sim.detonateMine(e);
      return false;
    }
    return e.y > FIELD.killY;
  },
};

/** Advance one enemy. Returns false when it should be despawned (off-field). */
export function updateEnemy(e, dt, sim) {
  e.age += dt;
  const alive = BEHAVIORS[e.type](e, dt, sim);
  if (e.mesh) {
    e.mesh.position.set(e.x, e.y, e.z);
    // gentle idle bob so nothing ever looks static
    e.mesh.position.z = Math.sin(e.age * 2.1 + e.phase) * 0.25;
  }
  return alive;
}

/* ==========================================================================
 * BOSS BEHAVIOR — three-beat phase machine
 * ======================================================================== */

export function createBossState(diff, wave) {
  // Boss hull scales with which boss encounter this is (wave 5, 10, 15…)
  const encounter = Math.floor(wave / 5);
  const hp = BOSS.baseHp * diff.hpMul * (1 + (encounter - 1) * 0.35);
  return {
    type: 'boss',
    x: 0,
    y: FIELD.spawnY + 10,
    z: 0,
    hp,
    maxHp: hp,
    radius: BOSS.radius,
    score: BOSS.score * encounter,
    dead: false,
    mesh: null,
    age: 0,
    state: 'entry',
    coreOpen: false,
    coreT: BOSS.coreOpenEvery * 0.6,
    attackT: 2.2,
    sweep: null, // active fan-sweep attack state
    slam: null, // active slam attack state
    minionT: 6,
    phase2: false,
    encounter,
  };
}

export function updateBoss(b, dt, sim) {
  b.age += dt;
  const refs = b.mesh && b.mesh.userData.refs;

  /* -- phase transition -- */
  if (!b.phase2 && b.hp < b.maxHp * 0.5) {
    b.phase2 = true;
    b.attackT = 1.2;
    sim.onBossPhase2();
  }

  /* -- movement -- */
  if (b.state === 'entry') {
    b.y -= 9 * dt;
    if (b.y <= BOSS.holdY) {
      b.y = BOSS.holdY;
      b.state = 'hold';
      sim.onBossArrived();
    }
  } else if (b.slam) {
    // slam: lunge down, hold, withdraw
    const s = b.slam;
    s.t += dt;
    if (s.stage === 'lunge') {
      b.y -= 44 * dt;
      if (b.y <= 26) {
        s.stage = 'hold';
        s.t = 0;
        sim.bossSlam();
      }
    } else if (s.stage === 'hold') {
      if (s.t > 0.7) s.stage = 'return';
    } else {
      b.y += 20 * dt;
      if (b.y >= BOSS.holdY) {
        b.y = BOSS.holdY;
        b.slam = null;
      }
    }
  } else {
    const strafeSpeed = b.phase2 ? 0.9 : 0.55;
    b.x = Math.sin(b.age * strafeSpeed) * 13;
    b.y = BOSS.holdY + Math.sin(b.age * 0.8) * 2.5;
  }

  /* -- weak-point window -- */
  b.coreT -= dt;
  if (b.coreOpen && b.coreT <= 0) {
    b.coreOpen = false;
    b.coreT = BOSS.coreOpenEvery * (b.phase2 ? 0.8 : 1);
    sim.onBossCore(false);
  } else if (!b.coreOpen && b.coreT <= 0) {
    b.coreOpen = true;
    b.coreT = BOSS.coreOpenFor;
    sim.onBossCore(true);
  }

  // iris visual: segments spread apart + core flares while open
  if (refs) {
    const target = b.coreOpen ? 1 : 0;
    b._iris = b._iris == null ? 0 : b._iris + (target - b._iris) * Math.min(1, 6 * dt);
    for (const seg of refs.irisSegs) {
      seg.scale.setScalar(1 + b._iris * 0.34);
    }
    refs.coreMat.emissiveIntensity = 1.2 + b._iris * 3.4 + Math.sin(b.age * 6) * 0.3;
    refs.hullRing.rotation.z += dt * (b.phase2 ? 0.7 : 0.3);
  }

  /* -- attacks (suppressed while the core is open: that's the player's window) -- */
  if (b.state === 'hold' && !b.coreOpen && !b.slam) {
    // continuous fan sweep in progress?
    if (b.sweep) {
      const sw = b.sweep;
      sw.t += dt;
      while (sw.fired < Math.floor(sw.t / 0.075) && sw.fired < sw.count) {
        const frac = sw.fired / (sw.count - 1);
        const ang = -Math.PI / 2 + (frac - 0.5) * (Math.PI * 0.62) * sw.dir;
        const sp = BOSS.bulletSpeed * sim.diff.bulletMul * 1.1;
        sim.fireBolt(b.x, b.y - 5.5, Math.cos(ang) * sp, Math.sin(ang) * sp, 0xff5c6a);
        sw.fired++;
      }
      if (sw.fired >= sw.count) b.sweep = null;
    } else {
      b.attackT -= dt;
      if (b.attackT <= 0) {
        const roll = sim.rng();
        if (b.phase2 && roll < 0.3) {
          b.slam = { stage: 'lunge', t: 0 };
          sim.onBossTelegraph('slam');
        } else if (roll < (b.phase2 ? 0.65 : 0.5)) {
          b.sweep = { t: 0, fired: 0, count: 15, dir: sim.rng() < 0.5 ? 1 : -1 };
          sim.onBossTelegraph('sweep');
        } else {
          // radial burst
          const n = b.phase2 ? 16 : 12;
          const sp = BOSS.bulletSpeed * sim.diff.bulletMul;
          const off = sim.rng() * Math.PI;
          for (let i = 0; i < n; i++) {
            const a = off + (i / n) * Math.PI * 2;
            sim.fireBolt(b.x, b.y, Math.cos(a) * sp, Math.sin(a) * sp, 0xc44dff);
          }
        }
        b.attackT = b.phase2 ? 2.1 : 3.0;
      }
    }

    // phase-2 minion spawns
    if (b.phase2) {
      b.minionT -= dt;
      if (b.minionT <= 0) {
        b.minionT = 7;
        sim.spawnMinion('drone', b.x - 8);
        sim.spawnMinion('drone', b.x + 8);
      }
    }
  }

  if (b.mesh) {
    b.mesh.position.set(b.x, b.y, b.z);
    b.mesh.rotation.z = Math.sin(b.age * 0.4) * 0.1;
  }
  return true;
}

/** Damage multiplier for a hit on the boss right now. */
export function bossDamageMul(b) {
  return b.coreOpen ? BOSS.coreDamageMul : BOSS.armorDamageMul;
}
