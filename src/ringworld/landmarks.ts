import * as THREE from 'three';
import { POSES, sampleFlight } from './camera';
import { STATIONS } from './config';
import type { Shared } from './glsl';
import { glowSprite, makeArch, makeGlow } from './materials';
import { heightAt, ringPos, ringQuat, ringUp, toRing } from './ringmath';

/**
 * Monumental Architectural Landmarks & Diegetic Terminal Projection Mounts:
 *
 *   01 · About      → The Observatory   (Octagonal ziggurat, 16-rib slitted vault, rail telescope, 3-axis armillary, 780m spire)
 *   02 · Skills     → The Array         (Circuit amphitheater, 10 finned resonance towers in 3 constellations, laser bridges)
 *   03 · Projects   → Archive of Gates  (780m viaduct, 6 buttressed portal frames, stepped brutalist Archive Citadel)
 *   04 · Experience → The Waystones     (3 ascending cantilevered terraces, split-blade basalt stelae, gyroscopic crowns)
 *   05 · Contact    → The Relay         (Anchored bastion, 920m cross-braced lattice tower, segmented deep-space dish & beam)
 *   + Colossal distant megastructures along the Ringworld arch for extreme environmental scale.
 */

export interface Landmark {
  id: string;
  group: THREE.Group;
  /** Height above the anchor where the in-world beacon floats. */
  labelH: number;
}

export function createLandmarks(shared: Shared, bhPos: THREE.Vector3) {
  // Physically distinct PBR materials: geological basalt/stone vs dark machined titanium vs brushed electrum alloy
  const stone = makeArch(shared, { kind: 'stone', color: [0.105, 0.096, 0.088], roughness: 0.88, metallic: 0.02 });
  const basalt = makeArch(shared, { kind: 'basalt', color: [0.058, 0.056, 0.058], roughness: 0.64, metallic: 0.08 });
  const metalDark = makeArch(shared, { kind: 'metal', color: [0.045, 0.048, 0.055], roughness: 0.30, metallic: 0.88 });
  const metalPlate = makeArch(shared, {
    kind: 'metal',
    color: [0.068, 0.070, 0.078],
    roughness: 0.34,
    metallic: 0.84,
    bands: 22,
    bandGlow: 0.35,
  });
  const alloy = makeArch(shared, { kind: 'alloy', color: [0.42, 0.31, 0.19], roughness: 0.22, metallic: 0.94 });
  const inscribed = makeArch(shared, {
    kind: 'basalt',
    color: [0.062, 0.060, 0.062],
    roughness: 0.56,
    metallic: 0.14,
    bands: 14,
    glyphs: 0.38,
    bandGlow: 0.34,
  });

  const amber = makeArch(shared, { color: [0, 0, 0], emissive: [2.4, 1.38, 0.56] });
  const amberSoft = makeArch(shared, { color: [0, 0, 0], emissive: [0.85, 0.48, 0.22] });
  const cyan = makeArch(shared, { color: [0, 0, 0], emissive: [0.62, 1.55, 2.5] });
  const white = makeArch(shared, { color: [0, 0, 0], emissive: [2.2, 2.15, 2.0] });

  const landmarks: Landmark[] = [];
  const spinners: { o: THREE.Object3D; axis: THREE.Vector3; speed: number }[] = [];
  const pulses: { m: THREE.ShaderMaterial; base: number; speed: number; phase: number }[] = [];
  const portals: THREE.ShaderMaterial[] = [];

  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    return o;
  };

  const place = (id: string) => {
    const st = STATIONS.find((s) => s.id === id)!;
    const [s, x] = st.anchor;
    const g = new THREE.Group();
    ringPos(s, x, heightAt(s, x), g.position);
    ringQuat(s, g.quaternion);
    g.updateMatrixWorld();
    const bhLocal = bhPos.clone().sub(g.position).applyQuaternion(g.quaternion.clone().invert()).normalize();
    return { g, bhLocal, st };
  };

  const plazaRing = (g: THREE.Group, r: number, w = 2.4, mat: THREE.Material = amberSoft, segs = 128) => {
    const m = mesh(new THREE.RingGeometry(r, r + w, segs), mat, 0, 0.7, 0);
    m.rotation.x = -Math.PI / 2;
    g.add(m);
  };

  /* ───────── 01 · About: The Observatory (Meridional Armillary Citadel) ───────── */
  {
    const { g, bhLocal } = place('about');
    // Stepped octagonal stone & titanium ziggurat plinths
    g.add(mesh(new THREE.CylinderGeometry(235, 248, 12, 8), stone, 0, 6, 0));
    g.add(mesh(new THREE.CylinderGeometry(188, 198, 14, 8), basalt, 0, 19, 0));
    g.add(mesh(new THREE.CylinderGeometry(144, 152, 16, 16), metalPlate, 0, 34, 0));
    g.add(mesh(new THREE.CylinderGeometry(110, 114, 46, 16), inscribed, 0, 65, 0));

    // 8 radial structural buttress piers clamping the drum
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const bx = Math.cos(a) * 124;
      const bz = Math.sin(a) * 124;
      const pier = new THREE.Group();
      pier.position.set(bx, 26, bz);
      pier.rotation.y = -a;
      pier.add(mesh(new THREE.BoxGeometry(36, 68, 14).translate(0, 34, 0), metalDark));
      pier.add(mesh(new THREE.BoxGeometry(42, 6, 18), alloy, 0, 68, 0));
      pier.add(mesh(new THREE.BoxGeometry(2.2, 62, 15), amberSoft, 16, 34, 0));
      g.add(pier);
    }

    // Faceted split-shutter observatory vault (two opposing ribbed shells leaving an open sky-slit!)
    const vaultYaw = Math.atan2(bhLocal.x, bhLocal.z);
    const vault = new THREE.Group();
    vault.position.set(0, 88, 0);
    vault.rotation.y = vaultYaw;
    for (const side of [-1, 1]) {
      const phiStart = side > 0 ? 0.22 : Math.PI + 0.22;
      const shell = mesh(
        new THREE.SphereGeometry(106, 24, 12, phiStart, Math.PI - 0.44, 0.08, Math.PI * 0.46),
        metalDark,
      );
      vault.add(shell);
      // Sharp structural arch ribs bordering the observation slit
      const archRib = mesh(
        new THREE.TorusGeometry(107.5, 2.8, 6, 48, Math.PI * 0.92).rotateY(Math.PI / 2),
        alloy,
        side * 22,
        0,
        0,
      );
      vault.add(archRib);
    }
    vault.add(mesh(new THREE.TorusGeometry(109, 2.2, 6, 64).rotateX(Math.PI / 2), alloy, 0, 2, 0));
    vault.add(mesh(new THREE.TorusGeometry(111, 0.9, 6, 64).rotateX(Math.PI / 2), amber, 0, 0, 0));
    g.add(vault);

    // Precision co-axial truss telescope tracking Gargantua
    const scope = new THREE.Group();
    scope.position.set(0, 146, 0);
    // Primary mirror cell + segmented barrel + structural truss struts + secondary ring
    scope.add(mesh(new THREE.CylinderGeometry(20, 24, 38, 12).rotateX(Math.PI / 2).translate(0, 0, 18), metalDark));
    scope.add(mesh(new THREE.CylinderGeometry(14, 18, 92, 12).rotateX(Math.PI / 2).translate(0, 0, 82), metalPlate));
    scope.add(mesh(new THREE.CylinderGeometry(15.5, 15.5, 42, 12, 1, true).rotateX(Math.PI / 2).translate(0, 0, 168), metalDark));
    for (let k = 0; k < 4; k++) {
      const ang = (k / 4) * Math.PI * 2 + Math.PI / 4;
      scope.add(
        mesh(
          new THREE.CylinderGeometry(1.1, 1.1, 70, 6).rotateX(Math.PI / 2),
          alloy,
          Math.cos(ang) * 14.5,
          Math.sin(ang) * 14.5,
          142,
        ),
      );
    }
    scope.add(mesh(new THREE.TorusGeometry(16.5, 1.4, 6, 32).translate(0, 0, 188), alloy));
    scope.add(mesh(new THREE.TorusGeometry(15.2, 0.6, 6, 32).translate(0, 0, 189), amber));
    scope.lookAt(scope.position.clone().add(bhLocal));
    g.add(scope);

    // 3-Axis Precision Machined Astrolabe / Orrery Rings
    for (const [r, tube, y, tilt, speed, mat] of [
      [205, 2.4, 245, 0.34, 0.045, alloy],
      [162, 1.7, 252, -0.52, -0.075, metalDark],
      [122, 1.2, 258, 0.88, 0.11, amberSoft],
    ] as [number, number, number, number, number, THREE.Material][]) {
      const piv = new THREE.Group();
      piv.position.set(0, y, 0);
      piv.rotation.set(tilt, 0, tilt * 0.42);
      const ringGroup = new THREE.Group();
      ringGroup.add(mesh(new THREE.TorusGeometry(r, tube, 6, 128).rotateX(Math.PI / 2), mat));
      ringGroup.add(mesh(new THREE.TorusGeometry(r - tube * 1.6, 0.55, 4, 128).rotateX(Math.PI / 2), amberSoft));
      piv.add(ringGroup);
      g.add(piv);
      spinners.push({ o: ringGroup, axis: new THREE.Vector3(0, 1, 0), speed });
    }

    // 760m Razor-Sharp Tri-Blade Meridian Spire
    const spire = new THREE.Group();
    spire.position.set(210, 0, 245);
    spire.add(mesh(new THREE.CylinderGeometry(28, 38, 28, 6).translate(0, 14, 0), basalt));
    for (let b = 0; b < 3; b++) {
      const blade = mesh(new THREE.BoxGeometry(6, 740, 26).translate(0, 370, 8), metalPlate);
      blade.rotation.y = (b / 3) * Math.PI * 2;
      spire.add(blade);
    }
    spire.add(mesh(new THREE.CylinderGeometry(1.4, 8, 780, 6).translate(0, 390, 0), alloy));
    const tip = glowSprite(0xffd8a8, 95);
    tip.position.set(0, 785, 0);
    spire.add(tip);
    g.add(spire);

    // Ring of 12 Split-Blade Sentinel Stelae around the outer court
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const sx = Math.cos(a) * 282;
      const sz = Math.sin(a) * 282;
      const stele = new THREE.Group();
      stele.position.set(sx, 0, sz);
      stele.rotation.y = -a;
      stele.add(mesh(new THREE.BoxGeometry(14, 6, 14).translate(0, 3, 0), stone));
      stele.add(mesh(new THREE.BoxGeometry(4.2, 74, 9).translate(-3.4, 37, 0), basalt));
      stele.add(mesh(new THREE.BoxGeometry(4.2, 74, 9).translate(3.4, 37, 0), basalt));
      stele.add(mesh(new THREE.BoxGeometry(11, 3, 11).translate(0, 58, 0), alloy));
      stele.add(mesh(new THREE.OctahedronGeometry(4.6, 0).scale(0.8, 1.5, 0.8), amber, 0, 84, 0));
      g.add(stele);
    }

    plazaRing(g, 315, 2.8, alloy, 8);
    plazaRing(g, 395, 1.6, amberSoft, 128);
    landmarks.push({ id: 'about', group: g, labelH: 410 });
  }

  /* ───────── 02 · Skills: The Array (10 Finned Resonance Towers in 3 Constellations) ───────── */
  {
    const { g } = place('skills');
    g.add(mesh(new THREE.CylinderGeometry(330, 344, 10, 8), stone, 0, 5, 0));
    g.add(mesh(new THREE.CylinderGeometry(265, 272, 6, 16), basalt, 0, 12, 0));
    plazaRing(g, 272, 2.5, alloy, 16);
    plazaRing(g, 352, 1.5, amberSoft, 128);

    const clusters: { c: [number, number]; items: number[]; col: THREE.Material; hex: number }[] = [
      { c: [-155, -15], items: [88, 85, 80, 78], col: amber, hex: 0xffc890 }, // Web: WordPress 88, Elementor 85, HTML/CSS 80, Schema 78
      { c: [60, 115], items: [90, 85, 76, 70], col: white, hex: 0xf2f0ff }, // SEO: SEO 90, GSC 85, Screaming Frog 76, Moz 70
      { c: [160, -125], items: [82, 75], col: cyan, hex: 0x9fd8ff }, // Marketing: Digital Marketing 82, Google Ads 75
    ];

    const lines: number[] = [];
    for (const cl of clusters) {
      // Raised constellation island plinth
      g.add(mesh(new THREE.CylinderGeometry(92, 98, 8, 8), metalDark, cl.c[0], 16, cl.c[1]));
      const tops: THREE.Vector3[] = [];

      cl.items.forEach((lvl, i) => {
        const a = (i / cl.items.length) * Math.PI * 2 + cl.c[0] * 0.01;
        const rr = cl.items.length > 2 ? 58 : 40;
        const x = cl.c[0] + Math.cos(a) * rr;
        const z = cl.c[1] + Math.sin(a) * rr;
        const H = lvl * 3.5;

        const tower = new THREE.Group();
        tower.position.set(x, 20, z);
        // Chamfered plinth + hexagonal core shaft + 4 cantilevered waveguide cooling fins
        tower.add(mesh(new THREE.CylinderGeometry(13, 17, 14, 6).translate(0, 7, 0), stone));
        tower.add(mesh(new THREE.CylinderGeometry(6.8, 10.5, H, 6).translate(0, H / 2, 0), inscribed));
        for (let f = 0; f < 4; f++) {
          const fin = mesh(new THREE.BoxGeometry(2.4, H * 0.86, 8.5).translate(0, H * 0.45, 7.5), metalDark);
          fin.rotation.y = (f / 4) * Math.PI * 2;
          tower.add(fin);
        }
        // Vertical luminous mastery conduit bar along tower shaft
        tower.add(mesh(new THREE.BoxGeometry(1.1, H * 0.82, 1.1).translate(0, H * 0.46, 11.2), cl.col));
        tower.add(mesh(new THREE.CylinderGeometry(11, 9, 6, 6).translate(0, H + 2, 0), alloy));

        // Rotating gimbal ring + faceted bipyramid emitter crystal
        const gimbal = mesh(new THREE.TorusGeometry(14, 0.9, 6, 32), alloy, 0, H + 28, 0);
        tower.add(gimbal);
        spinners.push({ o: gimbal, axis: new THREE.Vector3(0, 1, 0.35).normalize(), speed: 0.35 + i * 0.08 });

        const crystal = mesh(new THREE.OctahedronGeometry(9.5, 0).scale(0.85, 1.85, 0.85), cl.col, 0, H + 28, 0);
        tower.add(crystal);
        spinners.push({ o: crystal, axis: new THREE.Vector3(0, 1, 0), speed: -0.45 - i * 0.1 });

        const sp = glowSprite(cl.hex, 54, 0.78);
        sp.position.set(0, H + 28, 0);
        tower.add(sp);

        g.add(tower);
        tops.push(new THREE.Vector3(x, 20 + H + 28, z));
      });

      for (let i = 0; i < tops.length; i++) {
        const a = tops[i];
        const b = tops[(i + 1) % tops.length];
        if (tops.length === 2 && i === 1) break;
        lines.push(a.x, a.y, a.z, b.x, b.y, b.z);
      }
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    g.add(
      new THREE.LineSegments(
        lg,
        new THREE.LineBasicMaterial({
          color: 0xffd2a0,
          transparent: true,
          opacity: 0.62,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      ),
    );
    landmarks.push({ id: 'skills', group: g, labelH: 430 });
  }

  /* ───────── 03 · Projects: The Archive of Gates (Viaduct, 6 Portal Frames & Archive Citadel) ───────── */
  {
    const { g } = place('projects');
    // Stepped processional viaduct with side parapets & recessed light channels
    g.add(mesh(new THREE.BoxGeometry(118, 6, 780), stone, 0, 3, 95));
    g.add(mesh(new THREE.BoxGeometry(92, 4, 770), basalt, 0, 8, 95));
    g.add(mesh(new THREE.BoxGeometry(4, 9, 770), metalDark, -48, 10.5, 95));
    g.add(mesh(new THREE.BoxGeometry(4, 9, 770), metalDark, 48, 10.5, 95));
    g.add(mesh(new THREE.BoxGeometry(1.6, 0.8, 760), amber, -41, 10.4, 95));
    g.add(mesh(new THREE.BoxGeometry(1.6, 0.8, 760), amber, 41, 10.4, 95));

    const hues: [number, number, number][] = [
      [1.0, 0.54, 0.24], // pooyansport.com
      [0.62, 0.56, 1.0], // aidbax.ir
      [0.36, 0.76, 1.0], // newabzar.com
      [0.44, 0.88, 0.62], // abzaramini.com
      [1.0, 0.78, 0.34], // bestabzar1.ir
      [1.0, 0.52, 0.64], // takabzarplus.ir
    ];
    const gateZ = [-140, 65, 270];
    let gi = 0;
    for (const z of gateZ) {
      for (const side of [-1, 1]) {
        const gate = new THREE.Group();
        gate.position.set(side * 104, 6, z);
        gate.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;

        // Twin battered piers + machined exo-ribs + cantilevered double entablature lintel
        for (const px of [-48, 48]) {
          gate.add(mesh(new THREE.BoxGeometry(34, 12, 36).translate(0, 6, 0), stone, px, 0, 0));
          gate.add(mesh(new THREE.BoxGeometry(16, 188, 20).translate(0, 94, 0), inscribed, px, 12, 0));
          gate.add(mesh(new THREE.BoxGeometry(6, 178, 26).translate(0, 89, 0), metalDark, px + Math.sign(px) * 9, 12, 0));
          gate.add(mesh(new THREE.BoxGeometry(22, 6, 24), alloy, px, 198, 0));
        }
        // Double-beam cantilevered lintel crown
        gate.add(mesh(new THREE.BoxGeometry(142, 16, 26), metalDark, 0, 208, 0));
        gate.add(mesh(new THREE.BoxGeometry(118, 9, 18), alloy, 0, 221, 0));
        gate.add(mesh(new THREE.BoxGeometry(112, 1.4, 1.6), amber, 0, 199, 11));

        const pm = portalMaterial(hues[gi]);
        portals.push(pm);
        gate.add(mesh(new THREE.PlaneGeometry(78, 182), pm, 0, 104, 0));
        g.add(gate);
        gi++;
      }
    }

    // Monumental Brutalist Archive Citadel at the terminus of the causeway
    const citadel = new THREE.Group();
    citadel.position.set(0, 0, 505);
    citadel.add(mesh(new THREE.BoxGeometry(240, 18, 96).translate(0, 9, 0), stone));
    citadel.add(mesh(new THREE.BoxGeometry(176, 320, 64).translate(0, 160, 0), inscribed));
    // Flanking buttressed wing towers
    for (const sx of [-104, 104]) {
      citadel.add(mesh(new THREE.BoxGeometry(44, 245, 76).translate(0, 122.5, 0), metalPlate, sx, 18, 4));
      citadel.add(mesh(new THREE.BoxGeometry(48, 6, 80), alloy, sx, 264, 4));
    }
    citadel.add(mesh(new THREE.BoxGeometry(186, 10, 72), alloy, 0, 322, 0));
    citadel.add(mesh(new THREE.BoxGeometry(92, 46, 44).translate(0, 23, 0), metalDark, 0, 327, 0));

    const vaultDoor = portalMaterial([1.0, 0.74, 0.42]);
    portals.push(vaultDoor);
    citadel.add(mesh(new THREE.PlaneGeometry(58, 220).translate(0, 110, 0), vaultDoor, 0, 18, -32.6));
    citadel.add(mesh(new THREE.BoxGeometry(68, 4, 6), alloy, 0, 240, -33));
    const top = glowSprite(0xffc890, 125, 0.75);
    top.position.set(0, 395, 0);
    citadel.add(top);
    g.add(citadel);

    landmarks.push({ id: 'projects', group: g, labelH: 420 });
  }

  /* ───────── 04 · Experience: The Waystones (Ascending Terraces & Split-Blade Stelae) ───────── */
  {
    const { g } = place('experience');
    const steps = [
      { z: -195, h: 14, H: 220 }, // Aidbax (Feb 2022)
      { z: 15, h: 32, H: 235 }, // Pooyan Sport (Mar 2022)
      { z: 225, h: 52, H: 255 }, // firstt Mobalan (Sep 2023)
    ];

    steps.forEach((st, i) => {
      // Cantilevered stone & dark-titanium terrace deck
      g.add(mesh(new THREE.BoxGeometry(230, st.h, 195).translate(0, st.h / 2, 0), stone, 0, 0, st.z));
      g.add(mesh(new THREE.BoxGeometry(236, 4, 200), metalDark, 0, st.h, st.z));
      g.add(mesh(new THREE.BoxGeometry(236, 1.2, 1.8), amberSoft, 0, st.h + 2.2, st.z - 99));

      // Split-blade monolith stele: twin bevelled basalt blades framing a suspended luminous spine
      const mx = i % 2 ? 54 : -54;
      const stele = new THREE.Group();
      stele.position.set(mx, st.h + 2, st.z);
      stele.rotation.z = (i % 2 ? -1 : 1) * 0.025;
      stele.add(mesh(new THREE.BoxGeometry(46, 10, 24).translate(0, 5, 0), metalDark));
      stele.add(mesh(new THREE.BoxGeometry(16, st.H, 13).translate(-11, st.H / 2 + 10, 0), inscribed));
      stele.add(mesh(new THREE.BoxGeometry(16, st.H * 0.94, 13).translate(11, st.H * 0.47 + 10, 0), inscribed));
      // Structural alloy clamps bridging the split blades
      for (const frac of [0.28, 0.58, 0.84]) {
        stele.add(mesh(new THREE.BoxGeometry(40, 4.5, 16), alloy, 0, 10 + st.H * frac, 0));
      }
      // Luminous core filament inside the canyon gap between the blades
      stele.add(mesh(new THREE.BoxGeometry(1.6, st.H * 0.88, 2.2).translate(0, st.H * 0.44 + 12, 0), amber));
      g.add(stele);

      // Precision dual-ring gyroscope suspended above the stele
      const gyro = new THREE.Group();
      gyro.position.set(mx, st.h + st.H + 46, st.z);
      const outerR = mesh(new THREE.TorusGeometry(34, 1.6, 6, 72).rotateX(Math.PI / 2), alloy);
      const innerR = mesh(new THREE.TorusGeometry(24, 1.0, 6, 64), amber);
      gyro.add(outerR, innerR);
      g.add(gyro);
      spinners.push({ o: outerR, axis: new THREE.Vector3(1, 0.2, 0).normalize(), speed: 0.16 + i * 0.05 });
      spinners.push({ o: innerR, axis: new THREE.Vector3(0, 1, 0.4).normalize(), speed: -0.24 - i * 0.06 });
    });

    // Illuminated chronological spine ascending the terraces
    g.add(mesh(new THREE.BoxGeometry(14, 4, 680), basalt, 0, 53, 15));
    g.add(mesh(new THREE.BoxGeometry(2.4, 1.4, 680), amber, 0, 55.4, 15));
    for (const z of [-195, 15, 225]) {
      const n = glowSprite(0xffd2a0, 52);
      n.position.set(0, 62, z);
      g.add(n);
    }
    landmarks.push({ id: 'experience', group: g, labelH: 390 });
  }

  /* ───────── 05 · Contact: The Relay (920m Deep-Space Graviton Lattice & Dish) ───────── */
  {
    const { g, bhLocal } = place('contact');
    // Octagonal anchored fortress bastion + 4 diagonal buttresses
    g.add(mesh(new THREE.CylinderGeometry(205, 238, 34, 8), stone, 0, 17, 0));
    g.add(mesh(new THREE.CylinderGeometry(158, 168, 14, 8), metalPlate, 0, 41, 0));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const bx = Math.cos(a) * 185;
      const bz = Math.sin(a) * 185;
      const butt = mesh(new THREE.BoxGeometry(36, 48, 86), metalDark, bx, 24, bz);
      butt.rotation.y = -a;
      g.add(butt);
    }
    plazaRing(g, 252, 2.6, alloy, 8);

    // 840m Tapered 4-Mast Aerospace Lattice Tower with cross-bracing
    const H = 840;
    const baseY = 48;
    const rBot = 108;
    const rTop = 14;
    const corners = (t: number) => {
      const r = rBot + (rTop - rBot) * t;
      const y = baseY + H * t;
      return [0, 1, 2, 3].map((i) => {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
      });
    };

    const addStrut = (A: THREE.Vector3, B: THREE.Vector3, rad: number, mat: THREE.Material) => {
      const len = A.distanceTo(B);
      const sMesh = mesh(new THREE.CylinderGeometry(rad, rad * 1.15, len, 6).translate(0, len / 2, 0), mat, A.x, A.y, A.z);
      sMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
      g.add(sMesh);
    };

    const botPts = corners(0);
    const topPts = corners(1);
    for (let i = 0; i < 4; i++) addStrut(botPts[i], topPts[i], 4.2, metalDark);

    const tiers = 10;
    for (let k = 0; k < tiers; k++) {
      const t0 = k / tiers;
      const t1 = (k + 1) / tiers;
      const p0 = corners(t0);
      const p1 = corners(t1);
      const rRing = rBot + (rTop - rBot) * t1;
      const yRing = baseY + H * t1;
      g.add(mesh(new THREE.TorusGeometry(rRing * 1.01, 1.8, 6, 48).rotateX(Math.PI / 2), k % 2 ? alloy : metalDark, 0, yRing, 0));
      if (k % 2 === 1) {
        g.add(mesh(new THREE.TorusGeometry(rRing * 0.96, 0.7, 4, 48).rotateX(Math.PI / 2), amberSoft, 0, yRing, 0));
      }
      // X-bracing diagonals on all 4 faces
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        addStrut(p0[i], p1[j], 1.1, metalDark);
        addStrut(p0[j], p1[i], 1.1, metalDark);
      }
    }

    // Central high-energy waveguide core running up the tower axis
    g.add(mesh(new THREE.CylinderGeometry(2.2, 3.6, H, 8).translate(0, baseY + H / 2, 0), alloy));
    g.add(mesh(new THREE.CylinderGeometry(0.9, 1.2, H, 6).translate(0, baseY + H / 2, 0), amberSoft));

    // Segmented Deep-Space Parabolic Dish + Tripod Receiver aimed at Gargantua
    const head = new THREE.Group();
    head.position.set(0, baseY + H + 26, 0);
    head.add(mesh(new THREE.SphereGeometry(98, 24, 12, 0, Math.PI * 2, 0, 0.64).rotateX(Math.PI / 2).translate(0, 0, -66), metalDark));
    head.add(mesh(new THREE.TorusGeometry(58, 2.2, 6, 24).translate(0, 0, 12), alloy));
    head.add(mesh(new THREE.TorusGeometry(36, 1.4, 6, 24).translate(0, 0, -4), amberSoft));
    for (let s = 0; s < 3; s++) {
      const a = (s / 3) * Math.PI * 2;
      const pDish = new THREE.Vector3(Math.cos(a) * 56, Math.sin(a) * 56, 10);
      const pFeed = new THREE.Vector3(0, 0, 58);
      const len = pDish.distanceTo(pFeed);
      const leg = mesh(new THREE.CylinderGeometry(1.0, 1.4, len, 6).translate(0, len / 2, 0), alloy, pDish.x, pDish.y, pDish.z);
      leg.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), pFeed.clone().sub(pDish).normalize());
      head.add(leg);
    }
    head.add(mesh(new THREE.CylinderGeometry(5, 8, 16, 8).rotateX(Math.PI / 2).translate(0, 0, 58), alloy));

    const beamLen = 22000;
    const beamMat = makeGlow([1.0, 0.72, 0.44], 0.46, 1.25, 0.6);
    head.add(mesh(new THREE.CylinderGeometry(30, 5.5, beamLen, 24, 1, true).rotateX(Math.PI / 2).translate(0, 0, beamLen / 2 + 62), beamMat));
    const beamCore = makeGlow([1.0, 0.88, 0.72], 0.88, 2.1, 0.0);
    head.add(mesh(new THREE.CylinderGeometry(4.2, 1.4, beamLen, 8, 1, true).rotateX(Math.PI / 2).translate(0, 0, beamLen / 2 + 62), beamCore));
    pulses.push({ m: beamMat, base: 0.46, speed: 1.35, phase: 0 });
    head.lookAt(head.position.clone().add(bhLocal));
    g.add(head);

    const beacon = glowSprite(0xfff0dc, 165);
    beacon.position.copy(head.position);
    g.add(beacon);
    landmarks.push({ id: 'contact', group: g, labelH: 980 });
  }

  /* ───────── 06 · Diegetic Physical Projection Pedestals for Station Terminals ───────── */
  const pedestals = new THREE.Group();
  const tmpCamPos = new THREE.Vector3();
  const tmpCamDir = new THREE.Vector3();
  STATIONS.forEach((st, idx) => {
    if (!st.holo) return;
    const [dist, rx] = st.holo;
    sampleFlight(POSES[idx], POSES[idx], 1, tmpCamPos, tmpCamDir);
    const upVec = ringUp(POSES[idx].cam.s);
    const rightVec = new THREE.Vector3().crossVectors(tmpCamDir, upVec).normalize();
    const vHalf = Math.tan(THREE.MathUtils.degToRad(50 / 2)) * dist;
    const hHalf = vHalf * 1.65;
    const panelWorld = tmpCamPos.clone().addScaledVector(tmpCamDir, dist).addScaledVector(rightVec, rx * hHalf);
    const rcP = toRing(panelWorld);
    const gH = heightAt(rcP.s, rcP.x);

    const mount = new THREE.Group();
    ringPos(rcP.s, rcP.x, gH, mount.position);
    ringQuat(rcP.s, mount.quaternion);
    const pylonH = Math.max(12, rcP.h - gH - 36);
    mount.add(mesh(new THREE.CylinderGeometry(9, 13, 5, 8).translate(0, 2.5, 0), stone));
    mount.add(mesh(new THREE.CylinderGeometry(2.4, 4.2, pylonH, 6).translate(0, pylonH / 2, 0), metalDark));
    mount.add(mesh(new THREE.BoxGeometry(24, 2.2, 6), alloy, 0, pylonH, 0));
    mount.add(mesh(new THREE.BoxGeometry(18, 0.8, 1.4), amber, 0, pylonH + 1.4, 0));
    // Upward emitter light fan into the holographic terminal
    const fanMat = makeGlow([1.0, 0.72, 0.42], 0.22, 1.4, 0.3);
    mount.add(mesh(new THREE.ConeGeometry(28, 34, 4, 1, true).rotateY(Math.PI / 4).translate(0, pylonH + 17, 0), fanMat));
    pedestals.add(mount);
  });

  /* ───────── 07 · Colossal Megastructure Landmarks Along the Ringworld Arch ───────── */
  const monuments = new THREE.Group();

  // Orbital Stabilizer Gyro-Halos suspended high in the atmosphere & upper cloud sea
  for (const [s, x, h, r, tilt] of [
    [1350, 220, 1520, 780, 0.24],
    [6600, -1350, 1960, 960, -0.34],
    [14200, 920, 1840, 1080, 0.38],
    [-6400, 680, 1780, 920, -0.22],
    [26500, -400, 2400, 1450, 0.28],
    [-21000, -900, 2250, 1350, -0.31],
  ]) {
    const piv = new THREE.Group();
    ringPos(s, x, h, piv.position);
    ringQuat(s, piv.quaternion);
    const inner = new THREE.Group();
    inner.rotation.set(Math.PI / 2 + tilt, tilt * 0.6, 0);
    inner.add(mesh(new THREE.TorusGeometry(r, 24, 8, 144), metalDark));
    inner.add(mesh(new THREE.TorusGeometry(r - 28, 3.2, 6, 144), alloy));
    inner.add(mesh(new THREE.TorusGeometry(r - 32, 1.6, 4, 144), amberSoft));
    piv.add(inner);
    monuments.add(piv);
    spinners.push({ o: inner, axis: new THREE.Vector3(0, 0, 1), speed: 0.018 });
  }

  // Colossal Atmospheric Processor Arches spanning valleys in the middle & far distance
  for (const [s, x, span, archH] of [
    [3950, -2100, 1150, 1420],
    [16800, -650, 1650, 1980],
    [-13800, 1100, 1550, 1860],
    [38000, 300, 2200, 2650],
    [-34000, -500, 2100, 2500],
  ]) {
    const g = new THREE.Group();
    const gH = heightAt(s, x);
    ringPos(s, x, gH - 20, g.position);
    ringQuat(s, g.quaternion);
    // Twin colossal battered processor towers + upper skybridge & atmospheric vent spire
    for (const side of [-1, 1]) {
      g.add(mesh(new THREE.BoxGeometry(135, archH, 165).translate(side * span * 0.5, archH * 0.5, 0), metalPlate));
      g.add(mesh(new THREE.BoxGeometry(65, archH * 1.24, 75).translate(side * span * 0.5, archH * 0.62, 0), metalDark));
    }
    g.add(mesh(new THREE.BoxGeometry(span + 180, 95, 130).translate(0, archH * 0.86, 0), metalDark));
    g.add(mesh(new THREE.BoxGeometry(span + 140, 6, 136).translate(0, archH * 0.81, 0), amberSoft));
    monuments.add(g);
  }

  // Colossal Floating Split-Keystone Relic
  {
    const piv = new THREE.Group();
    ringPos(3800, -2350, 1480, piv.position);
    ringQuat(3800, piv.quaternion);
    const k = new THREE.Group();
    k.add(mesh(new THREE.OctahedronGeometry(95, 0).scale(0.85, 6.2, 0.85), inscribed));
    k.add(mesh(new THREE.TorusGeometry(135, 3.5, 6, 72).rotateX(Math.PI / 2), alloy));
    piv.add(k);
    const kr = mesh(new THREE.TorusGeometry(195, 2.4, 6, 96).rotateX(Math.PI / 2), amber);
    piv.add(kr);
    monuments.add(piv);
    spinners.push({ o: k, axis: new THREE.Vector3(0, 1, 0), speed: 0.028 });
    spinners.push({ o: kr, axis: new THREE.Vector3(0, 1, 0), speed: -0.055 });
  }

  const all = new THREE.Group();
  landmarks.forEach((l) => all.add(l.group));
  all.add(pedestals);
  all.add(monuments);

  return {
    group: all,
    landmarks,
    update(t: number, dt: number) {
      for (const s of spinners) s.o.rotateOnAxis(s.axis, s.speed * dt);
      for (const p of pulses) p.m.uniforms.uOpacity.value = p.base * (0.76 + 0.24 * Math.sin(t * p.speed + p.phase));
      for (const p of portals) p.uniforms.uTime.value = t;
    },
  };
}

/** Precision refractive interference portal aperture shader. */
function portalMaterial(hue: [number, number, number]) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uHue: { value: new THREE.Vector3(...hue) } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uHue;
      varying vec2 vUv;
      float h(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
      float n(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
      }
      void main() {
        vec2 p = (vUv - 0.5) * vec2(1.0, 2.2);
        float r = length(p);
        float a = atan(p.y, p.x);
        float sw = n(vec2(a * 3.0 + r * 7.5 - uTime * 0.55, r * 5.0 - uTime * 0.28)) * 0.6
                 + n(vec2(a * 6.0 - uTime * 0.85, r * 14.0)) * 0.4;
        // Crisp concentric harmonic standing-wave rings inside aperture
        float rings = smoothstep(0.75, 0.98, sin(r * 26.0 - uTime * 1.8) * 0.5 + 0.5) * 0.28;
        vec2 e = min(vUv, 1.0 - vUv);
        float edge = 1.0 - smoothstep(0.0, 0.055, min(e.x, e.y * 0.45));
        float fineFrame = smoothstep(0.032, 0.042, min(e.x, e.y * 0.45)) * (1.0 - smoothstep(0.042, 0.052, min(e.x, e.y * 0.45)));
        float body = (0.14 + 0.48 * sw + rings) * smoothstep(1.08, 0.16, r);
        vec3 c = uHue * (body * 0.88 + edge * 1.45 + fineFrame * 1.8);
        float al = clamp(body + edge, 0.0, 1.0);
        gl_FragColor = vec4(c * al, al);
      }
    `,
  });
}
