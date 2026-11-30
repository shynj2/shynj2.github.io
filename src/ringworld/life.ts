import * as THREE from 'three';
import { STATIONS } from './config';
import type { Shared } from './glsl';
import { glowSprite, makeArch } from './materials';
import { ringPos, ringQuat } from './ringmath';

/**
 * Signs of life across the inner sky: sleek sub-cloud transport craft, colossal high-altitude
 * orbital freighters drifting between cloud layers, and flocks of gliders circling the monuments.
 */
export function createLife(shared: Shared) {
  const group = new THREE.Group();
  const hull = makeArch(shared, {
    kind: 'metal',
    color: [0.058, 0.06, 0.068],
    roughness: 0.24,
    metallic: 0.9,
    bands: 4.5,
    bandColor: [1.0, 0.74, 0.44],
    bandGlow: 0.55,
  });

  // Faceted angular hull + twin swept stabilizers (sharp sci-fi craft, no round blobs)
  const shipGeo = new THREE.ConeGeometry(0.24, 1.4, 4).rotateX(Math.PI / 2).scale(1.15, 0.42, 1);
  const finGeo = new THREE.BoxGeometry(1.25, 0.03, 0.34).translate(0, 0, -0.38);

  let rnd = 4242;
  const rand = () => {
    rnd = (rnd * 1103515245 + 12345) & 0x7fffffff;
    return rnd / 0x7fffffff;
  };
  interface Ship {
    o: THREE.Group;
    s: number;
    x: number;
    h: number;
    v: number;
    bob: number;
  }
  const ships: Ship[] = [];
  const mk = (size: number, h: number, v: number) => {
    const o = new THREE.Group();
    const body = new THREE.Mesh(shipGeo, hull);
    body.scale.setScalar(size);
    const fin = new THREE.Mesh(finGeo, hull);
    fin.scale.setScalar(size);
    const eng = glowSprite(0x9fd2ff, size * 0.95, 0.9);
    eng.position.set(0, 0, -size * 0.78);
    const nav = glowSprite(0xffb070, size * 0.36, 0.8);
    nav.position.set(0, size * 0.12, size * 0.65);
    o.add(body, fin, eng, nav);
    group.add(o);
    ships.push({
      o,
      s: -7500 + rand() * 22500,
      x: (rand() * 2 - 1) * 3600,
      h,
      v,
      bob: rand() * 10,
    });
  };
  for (let i = 0; i < 24; i++) mk(22 + rand() * 26, 380 + rand() * 640, (rand() < 0.5 ? -1 : 1) * (55 + rand() * 95));
  for (let i = 0; i < 5; i++) mk(150 + rand() * 95, 2550 + rand() * 680, 18 + rand() * 16);

  const flockCentres: [number, number, number][] = STATIONS.filter((st) => st.id !== 'overview').map((st, idx) => [
    st.anchor[0],
    st.anchor[1],
    idx === 4 ? 540 : 320,
  ]);
  flockCentres.push([3900, -1850, 260]);

  const perFlock = 9;
  const wing = new THREE.BufferGeometry();
  wing.setAttribute(
    'position',
    new THREE.Float32BufferAttribute([0, 0, 0.6, -1, 0, -0.2, 0, 0, -0.1, 0, 0, 0.6, 0, 0, -0.1, 1, 0, -0.2], 3),
  );
  wing.setAttribute('aSide', new THREE.Float32BufferAttribute([0, -1, 0, 0, 0, 1], 1));
  const birdMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uTime: shared.uTime, uCam: shared.uCam },
    vertexShader: /* glsl */ `
      attribute float aSide;
      uniform float uTime;
      varying float vD;
      uniform vec3 uCam;
      void main() {
        float id = float(gl_InstanceID);
        vec3 p = position;
        p.y += abs(aSide) * sin(uTime * 4.6 + id * 1.7) * 0.48;
        vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
        vD = distance(wp.xyz, uCam);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vD;
      void main() { gl_FragColor = vec4(vec3(0.022, 0.024, 0.028), 1.0); }
    `,
  });
  const birds = new THREE.InstancedMesh(wing, birdMat, flockCentres.length * perFlock);
  birds.frustumCulled = false;
  group.add(birds);
  const bq = new THREE.Quaternion();
  const bp = new THREE.Vector3();
  const bs = new THREE.Vector3();
  const m4 = new THREE.Matrix4();
  const birdSeeds = Array.from({ length: flockCentres.length * perFlock }, () => [rand(), rand(), rand()]);
  const up = new THREE.Vector3(0, 1, 0);
  const yaw = new THREE.Quaternion();

  return {
    group,
    update(t: number, dt: number) {
      for (const sh of ships) {
        sh.s += sh.v * dt;
        if (sh.s > 15000) sh.s -= 22500;
        if (sh.s < -7500) sh.s += 22500;
        ringPos(sh.s, sh.x + Math.sin(t * 0.045 + sh.bob) * 90, sh.h + Math.sin(t * 0.35 + sh.bob) * 6, sh.o.position);
        ringQuat(sh.s, sh.o.quaternion);
        if (sh.v < 0) sh.o.rotateY(Math.PI);
      }
      birdSeeds.forEach((sd, i) => {
        const c = flockCentres[Math.floor(i / perFlock)];
        const r = 130 + sd[0] * 190;
        const w = (0.11 + sd[1] * 0.09) * (sd[2] > 0.5 ? 1 : -1);
        const a = t * w + sd[2] * 6.28;
        const s = c[0] + Math.cos(a) * r;
        const x = c[1] + Math.sin(a) * r;
        ringPos(s, x, c[2] + 75 + Math.sin(t * 0.3 + i) * 16 + sd[1] * 80, bp);
        ringQuat(s, bq);
        yaw.setFromAxisAngle(up, -a + (w > 0 ? 0 : Math.PI));
        bq.multiply(yaw);
        bs.setScalar(2.8 + sd[0] * 2.2);
        birds.setMatrixAt(i, m4.compose(bp, bq, bs));
      });
      birds.instanceMatrix.needsUpdate = true;
    },
  };
}
