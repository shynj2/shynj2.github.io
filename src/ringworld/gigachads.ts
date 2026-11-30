import * as THREE from 'three';
import { glowSprite, makeGlow } from './materials';

/**
 * Hidden Final Destination — "The Two Giga Chads" Celestial Monument (SHYN & RESYNC).
 *
 * Accessible EXCLUSIVELY by clicking the special brightest star and completing the FTL journey.
 * Inspired by Michelangelo's "The Creation of Adam", sculpted in chiseled heroic cosmic bronze,
 * obsidian basalt, and starlit marble, with their extended index fingers separated by a tiny
 * luminous cosmic gap, and monumental architectural inscriptions "SHYN" and "RESYNC" beneath
 * the first and second figures respectively.
 */

export interface CosmicSanctuary {
  group: THREE.Group;
  /** Midpoint right between the two nearly-touching index fingertips (local to group). */
  focalPoint: THREE.Vector3;
  update(t: number, dt: number, camPos: THREE.Vector3): void;
}

/** Custom PBR-inspired celestial chiseled bronze-marble shader with dual cosmic rim lights & constellation veins. */
function createSculptureMaterial(tint: [number, number, number], veinTint: [number, number, number], metallic = 0.62, roughness = 0.34) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uCam: { value: new THREE.Vector3() },
      uTint: { value: new THREE.Vector3(...tint) },
      uVein: { value: new THREE.Vector3(...veinTint) },
      uMetallic: { value: metallic },
      uRoughness: { value: roughness },
    },
    vertexShader: /* glsl */ `
      varying vec3 vW;
      varying vec3 vL;
      varying vec3 vN;
      void main() {
        vL = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vW = wp.xyz;
        vN = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uTime;
      uniform vec3 uCam;
      uniform vec3 uTint;
      uniform vec3 uVein;
      uniform float uMetallic;
      uniform float uRoughness;
      varying vec3 vW;
      varying vec3 vL;
      varying vec3 vN;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.23));
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      float noise3(vec3 x) {
        vec3 i = floor(x), f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
          f.z
        );
      }
      float fbm(vec3 p) {
        float v = 0.0, a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise3(p);
          p *= 2.04;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        // Subtle chiseled stone/bronze micro-grain perturbation
        float g1 = fbm(vL * 1.35);
        float g2 = fbm(vL * 5.2);
        vec3 N = normalize(vN + (vec3(
          noise3(vL * 6.0 + vec3(0.1,0,0)) - noise3(vL * 6.0 - vec3(0.1,0,0)),
          noise3(vL * 6.0 + vec3(0,0.1,0)) - noise3(vL * 6.0 - vec3(0,0.1,0)),
          noise3(vL * 6.0 + vec3(0,0,0.1)) - noise3(vL * 6.0 - vec3(0,0,0.1))
        )) * 0.14);

        vec3 V = normalize(uCam - vW);
        float NoV = max(dot(N, V), 0.001);

        // Key light: warm golden celestial zenith-front light
        vec3 L1 = normalize(vec3(0.18, 0.72, 0.67));
        vec3 C1 = vec3(2.35, 1.85, 1.32);
        // Rim light 1: sapphire cosmic backlight sculpting heroic muscle contours
        vec3 L2 = normalize(vec3(-0.35, 0.42, -0.84));
        vec3 C2 = vec3(0.75, 1.35, 2.45);
        // Fill light: warm amber uplight from the central spark & inscription plinths
        vec3 L3 = normalize(vec3(0.0, -0.78, 0.45));
        vec3 C3 = vec3(1.15, 0.72, 0.38);

        vec3 albedo = uTint * (0.82 + 0.34 * g1) * (0.90 + 0.18 * g2);
        float rough = clamp(uRoughness + (g2 - 0.5) * 0.14, 0.14, 0.88);
        vec3 F0 = mix(vec3(0.045), albedo, uMetallic);
        vec3 diffK = albedo * (1.0 - uMetallic) / 3.14159265;

        vec3 col = vec3(0.0);
        // Direct Cook-Torrance-inspired multi-light shading
        for (int i = 0; i < 3; i++) {
          vec3 L = i == 0 ? L1 : (i == 1 ? L2 : L3);
          vec3 Lc = i == 0 ? C1 : (i == 1 ? C2 : C3);
          float NoL = max(dot(N, L), 0.0);
          if (NoL > 0.0) {
            vec3 H = normalize(V + L);
            float NoH = max(dot(N, H), 0.0);
            float VoH = max(dot(V, H), 0.0);
            float a2 = pow(rough * rough, 2.0);
            float dDen = NoH * NoH * (a2 - 1.0) + 1.0;
            float D = min(a2 / max(3.14159 * dDen * dDen, 0.0001), 3.4);
            vec3 F = F0 + (1.0 - F0) * pow(1.0 - VoH, 5.0);
            col += (diffK * (1.0 - F) + F * D * 0.25) * Lc * NoL;
          }
        }

        // Sculptural grazing Fresnel contour glow
        float rim = pow(1.0 - NoV, 3.6);
        col += mix(vec3(0.45, 0.72, 1.25), vec3(1.4, 1.02, 0.62), max(N.y, 0.0)) * rim * 0.48;

        // Subtle golden-starlight kintsugi / constellation veins running through the chiseled stone
        float veinRaw = abs(fbm(vL * 0.42 + vec3(0.0, 0.4, 0.0)) - 0.485);
        float vein = smoothstep(0.011, 0.0015, veinRaw) * smoothstep(0.35, 0.75, g1);
        col += uVein * vein * (0.65 + 0.35 * sin(uTime * 1.2 + vL.x * 0.4));

        // Ambient cosmic hemisphere
        col += albedo * mix(vec3(0.035, 0.042, 0.068), vec3(0.09, 0.08, 0.07), N.y * 0.5 + 0.5);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/** Create a crisp, monumental 3D inscription plaque texture ("SHYN" / "RESYNC"). */
function createMonumentalTitleTexture(word: string, subtitle: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Subtle architectural frame lines
  ctx.strokeStyle = 'rgba(255, 206, 148, 0.52)';
  ctx.lineWidth = 3;
  ctx.strokeRect(44, 44, canvas.width - 88, canvas.height - 88);

  // Corner fiducials
  ctx.fillStyle = 'rgba(255, 224, 178, 0.9)';
  for (const [cx, cy] of [
    [44, 44],
    [canvas.width - 44, 44],
    [44, canvas.height - 44],
    [canvas.width - 44, canvas.height - 44],
  ]) {
    ctx.fillRect(cx - 7, cy - 7, 14, 14);
  }

  // Horizontal flank rules
  ctx.beginPath();
  ctx.moveTo(110, 240);
  ctx.lineTo(430, 240);
  ctx.moveTo(canvas.width - 430, 240);
  ctx.lineTo(canvas.width - 110, 240);
  ctx.strokeStyle = 'rgba(255, 198, 132, 0.42)';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Monumental primary inscription
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(255, 185, 105, 0.65)';
  ctx.shadowBlur = 28;
  const grad = ctx.createLinearGradient(0, 120, 0, 340);
  grad.addColorStop(0, '#fff4df');
  grad.addColorStop(0.52, '#ffd399');
  grad.addColorStop(1, '#c98b49');
  ctx.fillStyle = grad;
  ctx.font = '600 206px "Instrument Serif", Georgia, "Times New Roman", serif';
  // Spaced monumental lettering
  const spaced = word.split('').join('\u200A');
  ctx.fillText(spaced, canvas.width / 2, 236);

  // Subtitle micro-engraving
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(242, 232, 218, 0.72)';
  ctx.font = '600 24px "Manrope", system-ui, sans-serif';
  ctx.fillText(subtitle.split('').join(' '), canvas.width / 2, 398);

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

/** Build a chiseled, faceted anatomical muscle block (octagonal/decagonal tapered prism with flat norms). */
function muscleBlock(
  rxTop: number,
  rzTop: number,
  rxBot: number,
  rzBot: number,
  len: number,
  segs = 10,
  flat = true,
): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 1, len, segs, 3, false);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = y / len + 0.5; // 0 bottom -> 1 top
    // Anatomical muscle belly swell in middle
    const swell = 1 + 0.16 * Math.sin(Math.PI * THREE.MathUtils.clamp(t, 0, 1));
    const rx = THREE.MathUtils.lerp(rxBot, rxTop, t) * swell;
    const rz = THREE.MathUtils.lerp(rzBot, rzTop, t) * swell;
    pos.setX(i, pos.getX(i) * rx);
    pos.setZ(i, pos.getZ(i) * rz);
  }
  // Translate so origin is at the top joint (y=0) extending down to y=-len, or bottom->top
  g.translate(0, len / 2, 0);
  const out = flat ? g.toNonIndexed() : g;
  out.computeVertexNormals();
  return out;
}

function chiseledPlate(w: number, h: number, d: number, taperTop = 0.86): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d, 2, 2, 2);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i) / (h * 0.5);
    const x = pos.getX(i) / (w * 0.5);
    const z = pos.getZ(i) / (d * 0.5);
    const bevel = 1 - 0.1 * (x * x * z * z);
    const k = y > 0 ? taperTop : 1.0;
    pos.setX(i, pos.getX(i) * k * bevel);
    pos.setZ(i, pos.getZ(i) * bevel);
  }
  const out = g.toNonIndexed();
  out.computeVertexNormals();
  return out;
}

/**
 * Sculpt one monumental, heroic, idealized muscular "Giga Chad" celestial figure
 * posed in Michelangelo's "Creation of Adam" reclining/floating gesture.
 *
 * `side`: -1 for the left figure (facing +X, reaching +X), +1 for the right figure (facing -X, reaching -X).
 * Returns the figure group AND the exact local coordinate of the extended index fingertip!
 */
function buildGigaChadFigure(side: -1 | 1, bodyMat: THREE.Material, accentMat: THREE.Material, cragMat: THREE.Material) {
  const root = new THREE.Group();
  // Mirror cleanly across X for architectural symmetry, while keeping slight organic pose nuance
  const inner = new THREE.Group();
  // Base Build: figure built in canonical left-side coordinates (reclining left, reaching toward +X)
  // Then for side === 1 we mirror X (`scale.x = -1`) so both face each other symmetrically with reaching index fingers!
  if (side === 1) inner.scale.x = -1;
  root.add(inner);

  const addM = (parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    parent.add(m);
    return m;
  };

  /* ───── 1. Sculpted Floating Celestial Basalt-Gold Throne Crag / Mantle ───── */
  const crag = new THREE.Group();
  crag.position.set(-22, -13.5, -5.5);
  for (let i = 0; i < 9; i++) {
    const rx = 14 - i * 1.1;
    const slab = addM(
      crag,
      new THREE.DodecahedronGeometry(rx, 0).scale(1.85, 0.52, 1.18).toNonIndexed(),
      cragMat,
      -12 + i * 4.4,
      -i * 0.9 + Math.sin(i * 1.3) * 1.8,
      Math.cos(i * 0.9) * 2.4,
    );
    slab.geometry.computeVertexNormals();
    slab.rotation.set(0.12 * i, 0.25 * i, -0.18);
  }
  // Golden celestial arc rib cradling the crag
  const haloArc = addM(
    crag,
    new THREE.TorusGeometry(30, 0.65, 6, 72, Math.PI * 1.15),
    accentMat,
    4,
    8,
    -4,
  );
  haloArc.rotation.set(0.18, 0.12, 0.45);
  inner.add(crag);

  /* ───── 2. Heroic Torso & Pelvis (Creation-of-Adam Reclined Contrapposto) ───── */
  const pelvis = new THREE.Group();
  pelvis.position.set(-20.0, -5.0, 0);
  // Reclined torso leans ~52° from vertical toward +X (reaching across the cosmos!)
  inner.add(pelvis);

  const pelvisMesh = addM(pelvis, chiseledPlate(7.4, 5.2, 5.6, 1.08), bodyMat, 0, 0, 0);
  pelvisMesh.rotation.z = -0.72;

  const torso = new THREE.Group();
  torso.position.set(1.8, 2.2, 0);
  torso.rotation.z = -0.76; // Heroic upward-and-forward lean toward the center
  torso.rotation.y = 0.18;  // Chest turned slightly toward the viewer so full muscular front is visible!
  pelvis.add(torso);

  // Waist / External obliques + V-taper Latissimus Dorsi + Broad Ribcage
  addM(torso, muscleBlock(4.8, 3.3, 3.6, 2.7, 6.2, 10), bodyMat, 0, 0, 0); // Lower waist
  addM(torso, muscleBlock(6.5, 4.1, 4.7, 3.2, 8.4, 12), bodyMat, 0, 5.4, 0); // Broad V-taper ribcage & lats

  // Chiseled Latissimus wings on flanks
  for (const sx of [-1, 1]) {
    const lat = addM(torso, chiseledPlate(2.4, 7.6, 3.2, 1.35), bodyMat, sx * 4.5, 8.8, -0.5);
    lat.rotation.z = -sx * 0.24;
  }

  // Sculpted Heroic Pectoralis Major Plates (Left & Right)
  for (const sx of [-1, 1]) {
    const pec = addM(torso, chiseledPlate(4.3, 4.1, 2.3, 1.12), bodyMat, sx * 2.35, 11.2, 2.55);
    pec.rotation.set(-0.14, sx * 0.14, -sx * 0.08);
  }

  // 8-Pack Chiseled Rectus Abdominis & Serratus Anterior
  for (let row = 0; row < 4; row++) {
    const w = 1.65 - row * 0.08;
    const y = 8.2 - row * 1.95;
    const z = 2.65 - row * 0.12;
    for (const sx of [-1, 1]) {
      const ab = addM(torso, chiseledPlate(w, 1.55, 1.25, 0.94), bodyMat, sx * 0.96, y, z);
      ab.rotation.x = 0.06;
    }
  }
  // Serratus anterior ribs
  for (let r = 0; r < 3; r++) {
    for (const sx of [-1, 1]) {
      const ser = addM(torso, chiseledPlate(1.2, 0.75, 1.8, 0.9), bodyMat, sx * 4.6, 8.6 - r * 1.1, 1.4);
      ser.rotation.set(0, sx * 0.3, sx * 0.45);
    }
  }

  // Clavicles & Massive Heroic Trapezius Mantle
  for (const sx of [-1, 1]) {
    const clav = addM(torso, chiseledPlate(4.6, 0.85, 1.1, 1.0), bodyMat, sx * 2.6, 13.6, 2.3);
    clav.rotation.z = sx * 0.12;
    const trap = addM(torso, chiseledPlate(3.6, 3.2, 3.4, 0.65), bodyMat, sx * 2.4, 14.5, -0.2);
    trap.rotation.z = sx * 0.38;
  }

  /* ───── 3. Sculpted Neck & Iconic Chiseled "Giga Chad" Head ───── */
  const neck = new THREE.Group();
  neck.position.set(0, 14.2, 0.3);
  // Counter-rotate so head gazes level & nobly across the gap toward the other figure's hand & face!
  neck.rotation.z = 0.68;
  neck.rotation.y = 0.42; // Looking toward +X (the opposing figure)
  torso.add(neck);

  addM(neck, muscleBlock(1.85, 1.95, 2.25, 2.2, 3.4, 8), bodyMat, 0, 0, 0);

  const head = new THREE.Group();
  head.position.set(0, 3.2, 0.25);
  neck.add(head);

  // Cranium + Ultra-Chiseled Square Mandibular Jawline + Chin Cleft + Brow Ridge + Nose + Sculpted Hair
  addM(head, chiseledPlate(3.7, 3.8, 4.3, 1.06), bodyMat, 0, 2.4, -0.15); // Cranial vault
  // Square Giga-Chad Jaw & Mandible
  const jaw = addM(head, chiseledPlate(3.55, 2.35, 3.6, 1.05), bodyMat, 0, 0.55, 0.55);
  jaw.rotation.x = 0.08;
  // Pronounced square chin block
  addM(head, chiseledPlate(1.75, 1.25, 1.4, 0.92), bodyMat, 0, -0.15, 2.15);
  // High Zygomatic Cheekbones
  for (const sx of [-1, 1]) {
    const cheek = addM(head, chiseledPlate(1.35, 1.15, 1.8, 0.9), bodyMat, sx * 1.48, 1.65, 1.45);
    cheek.rotation.y = sx * 0.28;
  }
  // Heroic Supraorbital Brow Ridge
  addM(head, chiseledPlate(3.45, 0.72, 1.4, 0.95), bodyMat, 0, 2.55, 1.88);
  // Classical Chiseled Nasal Bridge
  const nose = addM(head, chiseledPlate(0.68, 1.55, 1.15, 0.72), bodyMat, 0, 1.68, 2.32);
  nose.rotation.x = -0.22;
  // Swept Neoclassical Sculpted Hair Crown & Beard Planes
  const hairCrown = addM(head, chiseledPlate(3.95, 1.75, 4.65, 0.88), bodyMat, 0, 4.35, -0.25);
  hairCrown.rotation.x = -0.14;
  addM(head, chiseledPlate(3.62, 1.85, 2.4, 1.04), bodyMat, 0, 0.22, 1.38); // Chiseled full beard plane

  /* ───── 4. Extended Reaching Arm (+X) & Articulated Creation-of-Adam Hand ───── */
  // Attached to the leading (+X / front-inner) shoulder!
  const reachShoulder = new THREE.Group();
  reachShoulder.position.set(5.8, 13.0, 0.8);
  // Undo torso lean so arm extends nearly horizontally toward the center gap!
  reachShoulder.rotation.z = 0.76 - 1.48; // Cylinder +Y points right (+X) and slightly upward
  reachShoulder.rotation.x = -0.08;
  reachShoulder.rotation.y = -0.16;
  torso.add(reachShoulder);

  // Massive capped 3-head Deltoid
  const deltR = addM(reachShoulder, new THREE.DodecahedronGeometry(2.85, 1).scale(1.0, 1.18, 0.95).toNonIndexed(), bodyMat, 0, 0.4, 0);
  deltR.geometry.computeVertexNormals();

  // Upper Arm: Humerus + Prominent Biceps Brachii peak + Triceps horseshoe (length 9.6)
  addM(reachShoulder, muscleBlock(1.85, 1.85, 2.35, 2.25, 9.6, 10), bodyMat, 0, 0.4, 0);
  addM(reachShoulder, chiseledPlate(1.9, 5.2, 2.1, 0.88), bodyMat, -0.55, 5.0, 0.85); // Biceps peak
  addM(reachShoulder, chiseledPlate(2.0, 5.4, 1.9, 0.9), bodyMat, 0.65, 4.6, -0.75); // Triceps

  // Elbow & Sculpted Forearm (length 8.8)
  const reachElbow = new THREE.Group();
  reachElbow.position.set(0, 9.8, 0);
  reachElbow.rotation.z = -0.09; // Subtle graceful Creation-of-Adam elbow poise
  reachShoulder.add(reachElbow);

  addM(reachElbow, muscleBlock(1.25, 1.15, 2.05, 1.85, 8.8, 10), bodyMat, 0, 0, 0);

  // Wrist & Iconic Michelangelo Hand (Index finger extended toward center, other fingers gently relaxed)
  const hand = new THREE.Group();
  hand.position.set(0, 8.8, 0);
  hand.rotation.z = 0.14; // Wrist slightly arched, index finger extending cleanly!
  reachElbow.add(hand);

  // Palm / Metacarpals
  addM(hand, chiseledPlate(0.85, 2.55, 2.15, 0.95), bodyMat, 0, 1.25, 0);

  // INDEX FINGER — Extended straight toward the opposing Giga Chad!
  const idxFinger = new THREE.Group();
  idxFinger.position.set(0.05, 2.45, 0.72);
  idxFinger.rotation.z = -0.06;
  hand.add(idxFinger);
  addM(idxFinger, muscleBlock(0.28, 0.28, 0.36, 0.36, 1.35, 6), bodyMat, 0, 0, 0);
  addM(idxFinger, muscleBlock(0.22, 0.22, 0.28, 0.28, 1.05, 6), bodyMat, 0, 1.3, 0);
  addM(idxFinger, muscleBlock(0.16, 0.16, 0.22, 0.22, 0.78, 6), bodyMat, 0, 2.3, 0);

  // Exact fingertip marker in hand-space -> we'll compute its exact position to place the figure with a 1.15m gap!
  const fingerTipMarker = new THREE.Object3D();
  fingerTipMarker.position.set(0, 3.12, 0);
  idxFinger.add(fingerTipMarker);

  // Middle, Ring, Little fingers — gracefully relaxed/curled downward underneath the index finger (Creation of Adam)
  [
    { z: 0.22, len: 1.28, curl: -0.44 },
    { z: -0.28, len: 1.18, curl: -0.60 },
    { z: -0.76, len: 0.98, curl: -0.76 },
  ].forEach((fg) => {
    const f1 = new THREE.Group();
    f1.position.set(0.08, 2.42, fg.z);
    f1.rotation.z = fg.curl;
    hand.add(f1);
    addM(f1, muscleBlock(0.26, 0.26, 0.34, 0.34, fg.len, 6), bodyMat, 0, 0, 0);
    const f2 = new THREE.Group();
    f2.position.set(0, fg.len, 0);
    f2.rotation.z = fg.curl * 0.95;
    f1.add(f2);
    addM(f2, muscleBlock(0.19, 0.19, 0.26, 0.26, fg.len * 0.85, 6), bodyMat, 0, 0, 0);
  });

  // Thumb draped naturally below the index finger
  const thumb = new THREE.Group();
  thumb.position.set(0.24, 1.05, 1.05);
  thumb.rotation.set(0.32, 0, 0.42);
  hand.add(thumb);
  addM(thumb, muscleBlock(0.28, 0.28, 0.38, 0.38, 1.55, 6), bodyMat, 0, 0, 0);

  /* ───── 5. Trailing Arm (-X, Resting Nobly Along the Celestial Crag) ───── */
  const backShoulder = new THREE.Group();
  backShoulder.position.set(-5.8, 12.6, -0.4);
  backShoulder.rotation.z = 2.76;
  backShoulder.rotation.x = 0.18;
  torso.add(backShoulder);

  const deltL = addM(backShoulder, new THREE.DodecahedronGeometry(2.75, 1).scale(1.0, 1.15, 0.95).toNonIndexed(), bodyMat, 0, 0.4, 0);
  deltL.geometry.computeVertexNormals();
  addM(backShoulder, muscleBlock(1.85, 1.85, 2.35, 2.25, 9.2, 10), bodyMat, 0, 0.4, 0);

  const backElbow = new THREE.Group();
  backElbow.position.set(0, 9.4, 0);
  backElbow.rotation.z = -1.08;
  backElbow.rotation.x = 0.22;
  backShoulder.add(backElbow);
  addM(backElbow, muscleBlock(1.25, 1.15, 2.0, 1.8, 8.4, 10), bodyMat, 0, 0, 0);
  addM(backElbow, chiseledPlate(0.9, 2.6, 2.0, 0.85), bodyMat, 0, 9.4, 0);

  /* ───── 6. Sculpted Heroic Legs (One Nobly Bent, One Extended in Weightless Poise) ───── */
  // Front/Upper Bent Leg (Quadriceps + Patella + Calf)
  const legBent = new THREE.Group();
  legBent.position.set(1.2, -0.6, 2.1);
  legBent.rotation.z = -1.18; // Thigh angled forward-upward
  legBent.rotation.x = 0.16;
  pelvis.add(legBent);
  addM(legBent, muscleBlock(2.55, 2.45, 3.55, 3.35, 12.4, 10), bodyMat, 0, 0, 0);
  // Patella knee cap
  addM(legBent, new THREE.OctahedronGeometry(1.65, 1), bodyMat, 0.4, 12.4, 0.3);

  const shinBent = new THREE.Group();
  shinBent.position.set(0, 12.4, 0);
  shinBent.rotation.z = -1.35; // Bent back heroically
  legBent.add(shinBent);
  addM(shinBent, muscleBlock(1.45, 1.45, 2.45, 2.45, 11.8, 10), bodyMat, 0, 0, 0);
  addM(shinBent, chiseledPlate(1.6, 3.8, 1.5, 0.78), bodyMat, 1.1, 12.2, 0); // Sculpted foot

  // Extended Trailing Leg (Floating gracefully along the celestial crag)
  const legExt = new THREE.Group();
  legExt.position.set(-1.6, -1.2, -2.0);
  legExt.rotation.z = -1.82;
  legExt.rotation.y = -0.18;
  pelvis.add(legExt);
  addM(legExt, muscleBlock(2.5, 2.4, 3.5, 3.3, 12.8, 10), bodyMat, 0, 0, 0);

  const shinExt = new THREE.Group();
  shinExt.position.set(0, 12.8, 0);
  shinExt.rotation.z = -0.42;
  legExt.add(shinExt);
  addM(shinExt, muscleBlock(1.45, 1.45, 2.4, 2.4, 12.0, 10), bodyMat, 0, 0, 0);
  addM(shinExt, chiseledPlate(1.6, 3.8, 1.5, 0.78), bodyMat, 1.0, 12.4, 0);

  // Compute exact world/group-space position of fingerTipMarker so we align the two fingertips with a tiny 1.15m gap!
  root.updateMatrixWorld(true);
  const tipPos = new THREE.Vector3();
  fingerTipMarker.getWorldPosition(tipPos);

  return { group: root, tipPos };
}

/** Build the complete hidden Celestial Sanctuary ("The Two Giga Chads: SHYN & RESYNC"). */
export function createCosmicSanctuary(): CosmicSanctuary {
  const group = new THREE.Group();
  group.visible = false; // Strictly hidden unless reached via Brightest Star FTL!

  // Celestial Sculpture Materials:
  // First Figure (SHYN): Warm Starlit Electrum-Bronze & Golden Veins
  const matShyn = createSculptureMaterial([0.36, 0.28, 0.20], [1.85, 1.32, 0.68], 0.64, 0.31);
  // Second Figure (RESYNC): Celestial Platinum-Silver Bronze & Sapphire-Gold Veins
  const matResync = createSculptureMaterial([0.27, 0.30, 0.36], [0.95, 1.55, 2.25], 0.66, 0.30);
  // Floating Astral Crag Basalt
  const matCrag = createSculptureMaterial([0.065, 0.068, 0.082], [1.1, 0.82, 0.48], 0.18, 0.76);
  // Machined Celestial Gold Alloy
  const matGold = createSculptureMaterial([0.56, 0.41, 0.22], [2.0, 1.6, 0.9], 0.92, 0.22);

  const leftFig = buildGigaChadFigure(-1, matShyn, matGold, matCrag);
  const rightFig = buildGigaChadFigure(1, matResync, matGold, matCrag);

  // Position both figures symmetrically so their extended index fingertips meet near (0, 6, 0)
  // separated by a deliberate, unmistakable 1.18m Creation-of-Adam cosmic gap!
  const GAP = 1.18;
  const targetY = 6.0;
  leftFig.group.position.set(-GAP * 0.5 - leftFig.tipPos.x, targetY - leftFig.tipPos.y, -leftFig.tipPos.z);
  rightFig.group.position.set(GAP * 0.5 - rightFig.tipPos.x, targetY - rightFig.tipPos.y, -rightFig.tipPos.z);

  group.add(leftFig.group, rightFig.group);

  /* ───── Subtle Celestial Singularity Spark in the Tiny Gap Between Their Index Fingers ───── */
  const sparkPoint = new THREE.Vector3(0, targetY, 0);
  const sparkCore = glowSprite(0xfff2d6, 3.2, 0.92);
  sparkCore.position.copy(sparkPoint);
  group.add(sparkCore);

  const sparkHalo = glowSprite(0x9fd6ff, 9.5, 0.38);
  sparkHalo.position.copy(sparkPoint);
  group.add(sparkHalo);

  const rippleRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.45, 0.035, 6, 64),
    makeGlow([1.0, 0.84, 0.58], 0.55, 1.4, 0.0),
  );
  rippleRing.position.copy(sparkPoint);
  group.add(rippleRing);

  /* ───── Monumental Architectural Typography: "SHYN" (First Figure) & "RESYNC" (Second Figure) ───── */
  const buildInscriptionMonolith = (x: number, word: string, subtitle: string) => {
    const ped = new THREE.Group();
    ped.position.set(x, -27.2, 14.5);

    // Chiseled architectural architrave bar beneath the figure
    const beam = new THREE.Mesh(new THREE.BoxGeometry(36, 1.2, 3.6), matCrag);
    beam.position.set(0, -4.8, -0.6);
    ped.add(beam);

    const trim = new THREE.Mesh(new THREE.BoxGeometry(37.5, 0.28, 3.9), matGold);
    trim.position.set(0, -4.05, -0.6);
    ped.add(trim);

    // High-resolution luminous monumental inscription plane (readable front & angled views)
    const tex = createMonumentalTitleTexture(word, subtitle);
    const plaqueMat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const plaque = new THREE.Mesh(new THREE.PlaneGeometry(36, 9.0), plaqueMat);
    plaque.position.set(0, 0.6, 0);
    ped.add(plaque);

    return ped;
  };

  // Center each monumental inscription directly beneath its figure's heroic torso!
  const leftCenterX = leftFig.group.position.x - 16.5;
  const rightCenterX = rightFig.group.position.x + 16.5;
  group.add(buildInscriptionMonolith(leftCenterX, 'SHYN', 'FIRST CELESTIAL ARCHITECT'));
  group.add(buildInscriptionMonolith(rightCenterX, 'RESYNC', 'SECOND CELESTIAL SOVEREIGN'));

  /* ───── Framing Grand Celestial Astrolabe & Deep Nebula Sanctuary Halo ───── */
  const astrolabe = new THREE.Group();
  astrolabe.position.set(0, 2, -26);
  const outerHalo = new THREE.Mesh(new THREE.TorusGeometry(86, 0.65, 8, 160), matGold);
  const innerHalo = new THREE.Mesh(new THREE.TorusGeometry(68, 0.35, 6, 144), makeGlow([0.85, 0.72, 0.52], 0.42, 1.2, 0.0));
  innerHalo.rotation.set(0.32, 0.28, 0);
  const crossHalo = new THREE.Mesh(new THREE.TorusGeometry(108, 0.42, 6, 160), matCrag);
  crossHalo.rotation.set(Math.PI * 0.44, 0.16, 0.22);
  astrolabe.add(outerHalo, innerHalo, crossHalo);
  group.add(astrolabe);

  // Volumetric celestial nebula backdrop veil behind the monument
  const nebulaMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float n(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float s = 0.0, a = 0.5;
        for (int i = 0; i < 5; i++) { s += a * n(p); p *= 2.03; a *= 0.5; }
        return s;
      }
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p * vec2(0.75, 1.15));
        float f1 = fbm(p * 2.2 + vec2(uTime * 0.012, -uTime * 0.008));
        float f2 = fbm(p * 4.5 - vec2(uTime * 0.018, f1 * 0.8));
        float mask = smoothstep(1.05, 0.12, r);
        vec3 gold = vec3(0.95, 0.64, 0.32) * smoothstep(0.35, 0.85, f1) * exp(-r * 1.6);
        vec3 sapph = vec3(0.22, 0.46, 0.92) * smoothstep(0.30, 0.82, f2) * mask * 0.65;
        vec3 col = (gold + sapph) * mask * 0.48;
        gl_FragColor = vec4(col, clamp(length(col), 0.0, 0.85));
      }
    `,
  });
  const nebulaPlane = new THREE.Mesh(new THREE.PlaneGeometry(340, 210), nebulaMat);
  nebulaPlane.position.set(0, 4, -68);
  group.add(nebulaPlane);

  // Drifting golden-azure celestial starlight dust around the sculptures
  const dustN = 650;
  const dustPos = new Float32Array(dustN * 3);
  for (let i = 0; i < dustN; i++) {
    dustPos[i * 3] = (Math.random() - 0.5) * 210;
    dustPos[i * 3 + 1] = (Math.random() - 0.5) * 110;
    dustPos[i * 3 + 2] = (Math.random() - 0.5) * 120;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dustMat = new THREE.PointsMaterial({
    color: 0xffe2b8,
    size: 0.48,
    transparent: true,
    opacity: 0.68,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const dust = new THREE.Points(dustGeo, dustMat);
  group.add(dust);

  const mats = [matShyn, matResync, matCrag, matGold];

  return {
    group,
    focalPoint: sparkPoint,
    update(t: number, dt: number, camPos: THREE.Vector3) {
      if (!group.visible) return;
      for (const m of mats) {
        m.uniforms.uTime.value = t;
        m.uniforms.uCam.value.copy(camPos);
      }
      nebulaMat.uniforms.uTime.value = t;

      // Subtle weightless cosmic breathing of the two figures (~0.35m slow harmonic float)
      const breatheL = Math.sin(t * 0.55) * 0.28;
      const breatheR = Math.sin(t * 0.55 + 0.35) * 0.28;
      leftFig.group.position.y = targetY - leftFig.tipPos.y + breatheL;
      rightFig.group.position.y = targetY - rightFig.tipPos.y + breatheR;

      // Subtle near-touch singularity pulse
      const pulse = 0.88 + 0.18 * Math.sin(t * 2.4);
      sparkCore.scale.setScalar(3.2 * pulse);
      sparkHalo.scale.setScalar(9.5 * (0.92 + 0.12 * Math.cos(t * 1.7)));
      rippleRing.rotation.y = t * 0.45;
      rippleRing.rotation.x = Math.sin(t * 0.3) * 0.5;

      outerHalo.rotation.z += dt * 0.025;
      innerHalo.rotation.y -= dt * 0.038;
      crossHalo.rotation.x += dt * 0.016;
      dust.rotation.y += dt * 0.008;
    },
  };
}
