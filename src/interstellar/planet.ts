import * as THREE from 'three';
import { CONFIG } from './config';
import { NOISE_GLSL } from './space';
import { PLANET_POS } from './path';

/**
 * A small, quiet world at the end of the journey: frozen dark seas, pale ice sheets and
 * dust-brown rock, lit warm from Gargantua's side with a cold fill, wrapped in a thin
 * blue-white atmosphere rim.
 */
export function createPlanet() {
  const group = new THREE.Group();
  group.position.copy(PLANET_POS);
  const R = CONFIG.planet.radius;

  const uniforms = {
    uKey: { value: new THREE.Vector3(1, 0, 0) }, // direction toward Gargantua (warm key)
    uFill: { value: new THREE.Vector3(-0.4, 0.5, 0.8).normalize() },
    uTime: { value: 0 },
    uAtmo: { value: CONFIG.planet.atmosphere },
  };

  const surface = new THREE.Mesh(
    new THREE.SphereGeometry(R, 96, 64),
    new THREE.ShaderMaterial({
      uniforms,
      vertexShader: /* glsl */ `
        varying vec3 vN;
        varying vec3 vObj;
        varying vec3 vWorld;
        void main() {
          vObj = normalize(position);
          vN = normalize(mat3(modelMatrix) * normal);
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }
      `,
      fragmentShader: /* glsl */ `
        ${NOISE_GLSL}
        uniform vec3 uKey, uFill;
        uniform float uTime;
        varying vec3 vN;
        varying vec3 vObj;
        varying vec3 vWorld;
        void main() {
          vec3 n = normalize(vN);
          vec3 v = normalize(cameraPosition - vWorld);
          vec3 p = vObj * 2.2;
          float e = fbm(p + vec3(0.0, uTime * 0.002, 0.0));
          float cracks = abs(fbm3(p * 4.0 + 3.0) - 0.5);
          float lat = abs(vObj.y);

          vec3 sea = vec3(0.05, 0.065, 0.08);
          vec3 ice = vec3(0.62, 0.68, 0.74);
          vec3 rock = vec3(0.46, 0.35, 0.25);
          vec3 frost = vec3(0.78, 0.8, 0.82);

          float iceMask = smoothstep(0.44, 0.52, e + lat * 0.18) * mix(0.72, 1.0, smoothstep(0.0, 0.07, cracks));
          float rockMask = smoothstep(0.6, 0.68, e);
          vec3 albedo = mix(sea, ice, iceMask);
          albedo = mix(albedo, rock * (0.7 + 0.6 * fbm3(p * 9.0)), rockMask);
          albedo = mix(albedo, frost, smoothstep(0.72, 0.9, lat) * 0.8);

          float key = max(dot(n, uKey), 0.0);
          float wrap = smoothstep(-0.25, 0.4, dot(n, uKey));
          float fill = max(dot(n, uFill), 0.0);
          vec3 light = vec3(1.0, 0.72, 0.45) * (key * 0.9 + wrap * 0.18) * 1.25 + vec3(0.42, 0.52, 0.7) * (fill * 0.55 + 0.04);

          // glints off the frozen sea
          vec3 hlf = normalize(uKey + v);
          float spec = pow(max(dot(n, hlf), 0.0), 60.0) * (1.0 - iceMask) * (1.0 - rockMask) * key;

          vec3 c = albedo * light + vec3(1.0, 0.8, 0.6) * spec * 0.8;
          // atmospheric haze toward the limb
          float fres = pow(1.0 - max(dot(n, v), 0.0), 2.5);
          c = mix(c, vec3(0.45, 0.6, 0.85) * (wrap * 0.6 + 0.1), fres * 0.55);
          gl_FragColor = vec4(c, 1.0);
        }
      `,
    }),
  );
  group.add(surface);

  const atmo = new THREE.Mesh(
    new THREE.SphereGeometry(R * 1.075, 96, 64),
    new THREE.ShaderMaterial({
      uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        varying vec3 vN;
        varying vec3 vWorld;
        void main() {
          vN = normalize(mat3(modelMatrix) * normal);
          vec4 w = modelMatrix * vec4(position, 1.0);
          vWorld = w.xyz;
          gl_Position = projectionMatrix * viewMatrix * w;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uKey;
        uniform float uAtmo;
        varying vec3 vN;
        varying vec3 vWorld;
        void main() {
          vec3 n = normalize(-vN);
          vec3 v = normalize(cameraPosition - vWorld);
          // visible shell spans dot(n,v) in [0, ~0.37] — brightest right at the planet's limb
          float t = clamp(dot(n, v) / 0.38, 0.0, 1.0);
          float rim = pow(t, 3.5);
          float edge = 1.0;
          float lit = smoothstep(-0.55, 0.6, dot(-n, uKey));
          // forward scattering when Gargantua is behind the planet
          float fwd = pow(max(dot(-v, uKey), 0.0), 6.0);
          vec3 c = vec3(0.45, 0.68, 1.0) * rim * (0.06 + lit * 0.4) + vec3(1.0, 0.66, 0.4) * fwd * rim * 0.22;
          gl_FragColor = vec4(c * edge * uAtmo, 1.0);
        }
      `,
    }),
  );
  group.add(atmo);

  return {
    group,
    uniforms,
    update(time: number, bhPos: THREE.Vector3, camPos: THREE.Vector3) {
      uniforms.uTime.value = time;
      uniforms.uKey.value.copy(bhPos).sub(group.position).normalize();
      // cold fill from a distant star roughly behind the viewer (upper left)
      const toCam = camPos.clone().sub(group.position).normalize();
      uniforms.uFill.value.copy(toCam).add(new THREE.Vector3(0, 0.55, 0)).addScaledVector(uniforms.uKey.value, -0.3).normalize();
      surface.rotation.y = time * 0.004;
    },
  };
}
