import * as THREE from 'three';
import type { PublicPresence } from './presence';

/** P0 — draped control figure with an orange beacon. Everyone sees it: it is never the private anomaly. */
export function createPresenceModel() {
  const root = new THREE.Group(); root.name = 'Présence P0 — règle d’équipe'; root.visible = false;
  const cloth = new THREE.MeshStandardMaterial({ color: 0x46504c, roughness: .96, side: THREE.DoubleSide });
  const hollow = new THREE.MeshStandardMaterial({ color: 0x050808, roughness: 1 });
  const beacon = new THREE.MeshStandardMaterial({ color: 0xff9b3d, emissive: 0xff8420, emissiveIntensity: 1.5, roughness: .4 });
  const rail = new THREE.MeshStandardMaterial({ color: 0x37423f, roughness: .5, metalness: .6 });
  const part = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; root.add(o); return o; };
  // Folded drapery: the radius is modulated around a lathe, deeper towards the floor.
  const profile = [[.46, 0], [.42, .18], [.34, .62], [.27, 1.02], [.25, 1.28], [.27, 1.42], [.20, 1.53], [.13, 1.60], [.155, 1.70], [.16, 1.80], [.12, 1.90], [.001, 1.95]].map(([x, y]) => new THREE.Vector2(x, y));
  const drape = new THREE.LatheGeometry(profile, 72), at = drape.attributes.position;
  for (let i = 0; i < at.count; i++) {
    const x = at.getX(i), y = at.getY(i), z = at.getZ(i), angle = Math.atan2(z, x), depth = Math.max(0, 1.5 - y) * .085 + .008;
    const k = 1 + (Math.sin(angle * 9 + y * 1.4) * .6 + Math.sin(angle * 17 - y * 2.3) * .4) * depth; at.setXYZ(i, x * k, y, z * k);
  }
  drape.computeVertexNormals(); part(drape, cloth);
  const face = part(new THREE.SphereGeometry(.125, 28, 20), hollow, 0, 1.73, -.082); face.scale.set(.85, 1.2, .8);
  part(new THREE.CylinderGeometry(.40, .43, .05, 40), rail, 0, .025, 0);
  part(new THREE.CylinderGeometry(.05, .06, .05, 24), rail, 0, 1.975, 0); part(new THREE.SphereGeometry(.05, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), beacon, 0, 2.0, 0);
  const light = new THREE.PointLight(0xff9240, 0, 5, 2); light.position.set(0, 2.15, 0); root.add(light);
  let state: PublicPresence | null = null, placed = false;
  return {
    root,
    set(next: PublicPresence | null) { if (!next || !state || state.phase === 'gone') placed = false; state = next; },
    /** `eye` only turns the figure. The beacon breathes below 1 Hz and never blinks. */
    update(dt: number, time: number, eye: { x: number; z: number }, reduceMotion = false) {
      root.visible = !!state && state.phase !== 'gone'; if (!state || !root.visible) { light.intensity = 0; return; }
      if (!placed) { root.position.set(state.x, 0, state.z); placed = true; }
      const k = 1 - Math.exp(-dt * 5); root.position.x += (state.x - root.position.x) * k; root.position.z += (state.z - root.position.z) * k;
      root.rotation.y = Math.atan2(-(eye.x - root.position.x), -(eye.z - root.position.z));
      const breath = state.watched || reduceMotion ? 1 : .8 + Math.sin(time * 2.4) * .2;
      beacon.emissive.set(state.watched ? 0x8fd6c0 : 0xff8420); beacon.color.copy(beacon.emissive); light.color.copy(beacon.emissive);
      beacon.emissiveIntensity = (state.phase === 'warning' ? .9 : 1.7) * breath; light.intensity = (state.phase === 'warning' ? 1.5 : 4) * breath;
    },
    dispose() { root.traverse(o => { (o as THREE.Mesh).geometry?.dispose(); }); for (const m of [cloth, hollow, beacon, rail]) m.dispose(); },
  };
}
