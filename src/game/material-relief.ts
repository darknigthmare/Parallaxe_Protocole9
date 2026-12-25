import * as THREE from 'three';

/** Original tiling relief: gradient in RG, micro-roughness in B, cavity in A. No image file. */
export function reliefPixels(size = 128): Uint8Array<ArrayBuffer> {
  const hash = (x: number, y: number, p: number) => { const n = Math.sin((x % p) * 127.1 + (y % p) * 311.7 + p * 17.3) * 43758.5453; return n - Math.floor(n); };
  const noise = (u: number, v: number, p: number) => {
    const x = u * p, y = v * p, i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, s = a * a * (3 - 2 * a), t = b * b * (3 - 2 * b);
    return (hash(i, j, p) * (1 - s) + hash(i + 1, j, p) * s) * (1 - t) + (hash(i, j + 1, p) * (1 - s) + hash(i + 1, j + 1, p) * s) * t;
  };
  const height = new Float32Array(size * size), data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size;
    height[y * size + x] = noise(u, v, 5) * .42 + noise(u, v, 13) * .28 + noise(u, v, 29) * .18 + noise(u, v, 61) * .12;
  }
  const at = (x: number, y: number) => height[((y + size) % size) * size + (x + size) % size];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4, h = at(x, y), byte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)));
    data[i] = byte(.5 + (at(x + 1, y) - at(x - 1, y)) * 2.2); data[i + 1] = byte(.5 + (at(x, y + 1) - at(x, y - 1)) * 2.2);
    data[i + 2] = byte(.5 + (noise(x / size, y / size, 9) - .5) * .9 + (h - .5) * .5); data[i + 3] = byte(.5 + (h - .5) * 1.6);
  }
  return data;
}

/** scale (tiles per metre along x/y/z), bump, roughness spread, cavity. Metals are brushed along one axis. */
export function reliefProfile(material: { roughness: number; metalness: number }): { scale: [number, number, number]; bump: number; spread: number; cavity: number } {
  if (material.metalness > .5) return { scale: [1.1, 6, 6], bump: .07, spread: .32, cavity: .08 };
  if (material.roughness > .9) return { scale: [2.2, 2.2, 2.2], bump: .32, spread: .10, cavity: .22 };
  if (material.roughness < .5) return { scale: [.9, .9, .9], bump: .06, spread: .40, cavity: .10 };
  return { scale: [1.7, 1.7, 1.7], bump: .14, spread: .22, cavity: .16 };
}

/** Text, screens, glass and light sources stay untouched: they carry readable evidence. */
export function acceptsRelief(material: THREE.Material): material is THREE.MeshStandardMaterial {
  const m = material as THREE.MeshStandardMaterial;
  return !!m.isMeshStandardMaterial && !m.transparent && !m.emissiveMap && !m.normalMap
    && !(m.emissiveIntensity > 0 && m.emissive.getHex() !== 0) && (!m.map || m.map.wrapT === THREE.RepeatWrapping);
}

/** Object-space triplanar detail: no UV requirement, and nothing swims when an inspected object moves. */
export function createRelief() {
  const map = new THREE.DataTexture(reliefPixels(), 128, 128, THREE.RGBAFormat);
  map.wrapS = map.wrapT = THREE.RepeatWrapping; map.magFilter = THREE.LinearFilter; map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true; map.anisotropy = 2; map.needsUpdate = true;
  const strength = { value: 1 }, seen = new WeakSet<THREE.Material>();
  function patch(material: THREE.MeshStandardMaterial) {
    const p = reliefProfile(material), scale = { value: new THREE.Vector3(...p.scale) }, amount = { value: new THREE.Vector3(p.bump, p.spread, p.cavity) };
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, { uReliefMap: { value: map }, uRelief: strength, uReliefScale: scale, uReliefAmount: amount });
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vReliefPosition;varying vec3 vReliefNormal;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvReliefPosition=position;vReliefNormal=normal;');
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
uniform sampler2D uReliefMap;uniform float uRelief;uniform vec3 uReliefScale;uniform vec3 uReliefAmount;uniform mat3 normalMatrix;
varying vec3 vReliefPosition;varying vec3 vReliefNormal;`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
vec3 reliefGradient=vec3(0.);
if(uRelief>0.){
  vec3 rn=normalize(vReliefNormal),rw=rn*rn;rw*=rw;rw/=rw.x+rw.y+rw.z;vec3 rp=vReliefPosition*uReliefScale;
  vec4 rx=texture2D(uReliefMap,rp.zy),ry=texture2D(uReliefMap,rp.xz),rz=texture2D(uReliefMap,rp.xy);
  vec2 surface=(rx.ba*rw.x+ry.ba*rw.y+rz.ba*rw.z-.5)*uRelief;
  reliefGradient=vec3(0.,rx.y-.5,rx.x-.5)*rw.x+vec3(ry.x-.5,0.,ry.y-.5)*rw.y+vec3(rz.x-.5,rz.y-.5,0.)*rw.z;
  reliefGradient-=rn*dot(rn,reliefGradient);
  roughnessFactor=clamp(roughnessFactor*(1.+surface.x*2.*uReliefAmount.y),.05,1.);
  diffuseColor.rgb*=1.+surface.y*uReliefAmount.z;
}`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if(uRelief>0.)normal=normalize(normal-normalMatrix*reliefGradient*uReliefAmount.x*2.*uRelief);`);
    };
    material.customProgramCacheKey = () => 'parallaxe-relief';
    material.needsUpdate = true;
  }
  return {
    map,
    apply(root: THREE.Object3D) {
      root.traverse(object => {
        const material = (object as THREE.Mesh).material; if (!material) return;
        for (const m of Array.isArray(material) ? material : [material]) if (!seen.has(m) && acceptsRelief(m)) { seen.add(m); patch(m); }
      });
    },
    setStrength(value: number) { strength.value = THREE.MathUtils.clamp(Number.isFinite(value) ? value : 0, 0, 1); },
    dispose() { map.dispose(); },
  };
}
