import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RW, type Tier } from './config';
import type { Shared } from './glsl';
import { makeArch } from './materials';
import { CIRC, W, heightAt, ringPos, ringQuat, type Zone } from './ringmath';

/**
 * Urban districts & arcology megatowers:
 * Three distinct sharp architectural silhouettes (stepped ziggurat setbacks, chamfered octagonal
 * high-rises, and twin-blade megastructure spires) rendered with PBR hull plating and multi-tier windows.
 */
function buildArchetypes() {
  const dropBottom = (g: THREE.BufferGeometry) => {
    const ng = g.index ? g.toNonIndexed() : g;
    ng.deleteAttribute('uv');
    return ng;
  };

  // Archetype 0: Stepped brutalist setback tower with bevelled crown
  const setback = mergeGeometries([
    dropBottom(new THREE.BoxGeometry(1.0, 0.52, 1.0).translate(0, 0.26, 0)),
    dropBottom(new THREE.BoxGeometry(0.76, 0.32, 0.76).translate(0, 0.68, 0)),
    dropBottom(new THREE.BoxGeometry(0.52, 0.16, 0.52).translate(0, 0.92, 0)),
  ])!;

  // Archetype 1: Sharp faceted octagonal tower with structural collar
  const octagonal = mergeGeometries([
    dropBottom(new THREE.CylinderGeometry(0.48, 0.56, 0.78, 8).translate(0, 0.39, 0)),
    dropBottom(new THREE.CylinderGeometry(0.32, 0.44, 0.22, 8).translate(0, 0.89, 0)),
  ])!;

  // Archetype 2: Twin-blade arcology megaspire with skybridge & needle mast
  const megaspire = mergeGeometries([
    dropBottom(new THREE.BoxGeometry(1.15, 0.22, 1.15).translate(0, 0.11, 0)),
    dropBottom(new THREE.BoxGeometry(0.36, 0.78, 0.86).translate(-0.26, 0.61, 0)),
    dropBottom(new THREE.BoxGeometry(0.36, 0.72, 0.86).translate(0.26, 0.58, 0)),
    dropBottom(new THREE.BoxGeometry(0.68, 0.07, 0.44).translate(0, 0.66, 0)),
    dropBottom(new THREE.BoxGeometry(0.08, 0.24, 0.08).translate(-0.26, 1.12, 0)),
  ])!;

  return [setback, octagonal, megaspire];
}

export function createCity(shared: Shared, tier: Tier, sample: (s: number, x: number) => Zone) {
  const totalTarget = RW.city.count[tier];
  const geos = buildArchetypes();
  const shares = [0.56, 0.34, 0.10];

  const mat = makeArch(shared, {
    kind: 'metal',
    color: [0.058, 0.06, 0.066],
    roughness: 0.36,
    metallic: 0.78,
    windows: 0.34,
    windowScale: 1.15,
  });

  const group = new THREE.Group();
  const m4 = new THREE.Matrix4();
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const qy = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const col = new THREE.Color();
  const upAxis = new THREE.Vector3(0, 1, 0);

  let rnd = 1234567;
  const rand = () => {
    rnd = (rnd * 1103515245 + 12345) & 0x7fffffff;
    return rnd / 0x7fffffff;
  };

  let totalPlaced = 0;

  geos.forEach((geo, idx) => {
    const target = Math.round(totalTarget * shares[idx]);
    const isMegaArchetype = idx === 2;
    const mesh = new THREE.InstancedMesh(geo, mat, target);
    let n = 0;
    let tries = 0;
    while (n < target && tries < target * 45) {
      tries++;
      const s = rand() * CIRC;
      const x = (rand() * 2 - 1) * W * 0.92;
      const z = sample(s, x);
      const minCity = isMegaArchetype ? 0.42 : 0.08;
      if (z.city < minCity || rand() > Math.pow(z.city, isMegaArchetype ? 1.8 : 1.25)) continue;

      const mega = isMegaArchetype || rand() < RW.city.megaChance * z.city;
      const core = z.city;
      const h = mega ? 340 + Math.pow(rand(), 1.4) * 580 : 18 + Math.pow(rand(), 2.4) * 195 * (0.35 + core);
      const w = mega ? 34 + rand() * 28 : 14 + rand() * 34;
      const d = mega ? 34 + rand() * 28 : 14 + rand() * 34;
      const g = heightAt(s, x);
      ringPos(s, x, g - 5, p);
      ringQuat(s, q);
      qy.setFromAxisAngle(upAxis, Math.floor(rand() * 4) * (Math.PI * 0.5));
      q.multiply(qy);
      sc.set(w, h + 5, d);
      mesh.setMatrixAt(n, m4.compose(p, q, sc));
      const t = rand();
      col.setRGB(0.82 + t * 0.34, 0.84 + t * 0.24, 0.90 + (1 - t) * 0.22);
      mesh.setColorAt(n, col);
      n++;
    }
    mesh.count = n;
    mesh.frustumCulled = false;
    totalPlaced += n;
    group.add(mesh);
  });

  return { mesh: group, count: totalPlaced };
}
