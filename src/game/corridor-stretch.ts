import * as THREE from 'three';

/**
 * hall_stretch — one perception of the Saint-Clair corridor is 4.20 m longer.
 * The network anchors never move: positions, collisions and votes keep the common metres.
 * The longer room is completely still. No camera, field of view or wall moves while somebody walks.
 */
export const STUD_STEP = 1.4, STUD_ROWS = 20, EXTRA_ROWS = 3, EXTRA_LENGTH = STUD_STEP * EXTRA_ROWS;
export const STRETCH_START = 6.5, STRETCH_END = -6.5, STRETCH_RAMP = 2.5;
/** Posts stand at 11.1, 9.7 … −15.5. The last three on each side are repeated further on. */
const LAST_POSTS = 11.1 - STUD_STEP * (STUD_ROWS - EXTRA_ROWS) + .5;
const GAIN = EXTRA_LENGTH / (STRETCH_START - STRETCH_END - STRETCH_RAMP);
/** Common z to perceived z. One to one near both ends, at most 1.4 perceived metres per common metre between them. */
export function perceivedZ(z: number): number {
  const length = STRETCH_START - STRETCH_END, d = THREE.MathUtils.clamp(STRETCH_START - z, 0, length), ramp = (t: number) => t ** 3 - t ** 4 / 2;
  const into = Math.min(1, d / STRETCH_RAMP), left = (length - d) / STRETCH_RAMP;
  const area = d < STRETCH_RAMP ? STRETCH_RAMP * ramp(into) : left < 1 ? length - STRETCH_RAMP - STRETCH_RAMP * ramp(left) : STRETCH_RAMP / 2 + d - STRETCH_RAMP;
  return z - GAIN * area;
}

/** One original piece inside merged architecture. Posts repeat every STUD_STEP and are never moved. */
export type ShellPart = { start: number; count: number; post: boolean };

/** Reversible: rigid objects slide inside temporary holders, only long pieces get longer copies. */
export function createCorridorStretch(roots: readonly THREE.Object3D[]) {
  const holders: THREE.Group[] = [], swapped: { mesh: THREE.Mesh; geometry: THREE.BufferGeometry }[] = [];
  /** Longer copies are built once, on the first visit, then reused. */
  const copies = new Map<THREE.Mesh, THREE.BufferGeometry>();
  const box = new THREE.Box3(), v = new THREE.Vector3();
  let active = false;
  const long = (near: number, far: number) => near - far > 2.4 && Math.abs(perceivedZ(near) - near - perceivedZ(far) + far) > .002;
  const shift = (near: number, far: number) => perceivedZ((near + far) / 2) - (near + far) / 2;
  function hold(object: THREE.Object3D, offset: number) {
    if (Math.abs(offset) < 1e-4) return;
    const parent = object.parent!, holder = new THREE.Group(), inverse = parent.matrixWorld.clone().invert(), origin = new THREE.Vector3().applyMatrix4(inverse);
    holder.name = 'Décalage de perception'; holder.position.set(0, 0, offset).applyMatrix4(inverse).sub(origin);
    // Replaced in place, so the order of the parent's children is untouched.
    parent.children[parent.children.indexOf(object)] = holder; holder.parent = parent; holder.children.push(object); object.parent = holder; holders.push(holder);
  }
  function swap(mesh: THREE.Mesh, geometry: THREE.BufferGeometry) {
    geometry.computeBoundingSphere(); geometry.computeBoundingBox(); copies.set(mesh, geometry); swapped.push({ mesh, geometry: mesh.geometry }); mesh.geometry = geometry;
  }
  function architecture(mesh: THREE.Mesh, parts: readonly ShellPart[]) {
    const source = mesh.geometry, position = source.attributes.position, z = new Map<ShellPart, [number, number]>(), added: ShellPart[] = [];
    for (const part of parts) {
      let near = -Infinity, far = Infinity;
      for (let i = part.start; i < part.start + part.count; i++) { near = Math.max(near, position.getZ(i)); far = Math.min(far, position.getZ(i)); }
      z.set(part, [near, far]); if (part.post && near < LAST_POSTS) added.push(part);
    }
    const geometry = new THREE.BufferGeometry(), total = position.count + added.reduce((sum, part) => sum + part.count, 0);
    for (const [name, attribute] of Object.entries(source.attributes)) {
      const size = attribute.itemSize, array = new Float32Array(total * size); array.set(attribute.array as Float32Array);
      let at = position.count * size; for (const part of added) { array.set((attribute.array as Float32Array).subarray(part.start * size, (part.start + part.count) * size), at); at += part.count * size; }
      geometry.setAttribute(name, new THREE.BufferAttribute(array, size, attribute.normalized));
    }
    const moved = geometry.attributes.position;
    for (const part of parts) if (!part.post) {
      const [near, far] = z.get(part)!, stretched = long(near, far), offset = shift(near, far);
      for (let i = part.start; i < part.start + part.count; i++) moved.setZ(i, stretched ? perceivedZ(moved.getZ(i)) : moved.getZ(i) + offset);
    }
    // The longer wall simply carries three more posts on each side, at the usual spacing: that can be counted.
    for (let i = position.count; i < total; i++) moved.setZ(i, moved.getZ(i) - EXTRA_LENGTH);
    swap(mesh, geometry);
  }
  function visit(object: THREE.Object3D) {
    const mesh = object as THREE.Mesh, ready = copies.get(mesh);
    if (ready) { swapped.push({ mesh, geometry: mesh.geometry }); mesh.geometry = ready; return; }
    if (mesh.isMesh && object.userData.parts) { architecture(mesh, object.userData.parts as ShellPart[]); return; }
    box.setFromObject(object); if (box.isEmpty()) { object.getWorldPosition(v); box.min.z = box.max.z = v.z; }
    if (!long(box.max.z, box.min.z)) { hold(object, shift(box.max.z, box.min.z)); return; }
    if (!mesh.isMesh) { for (const child of [...object.children]) visit(child); return; }
    const geometry = mesh.geometry.clone(), position = geometry.attributes.position, inverse = mesh.matrixWorld.clone().invert();
    for (let i = 0; i < position.count; i++) { v.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld); v.z = perceivedZ(v.z); v.applyMatrix4(inverse); position.setXYZ(i, v.x, v.y, v.z); }
    swap(mesh, geometry);
  }
  function set(next: boolean) {
    if (next === active) return; active = next;
    roots.forEach(root => root.updateMatrixWorld(true));
    if (next) roots.forEach(root => [...root.children].forEach(visit));
    else {
      for (const holder of holders) { const object = holder.children[0], parent = holder.parent!; if (object) { parent.children[parent.children.indexOf(holder)] = object; object.parent = parent; } else holder.removeFromParent(); }
      for (const { mesh, geometry } of swapped) mesh.geometry = geometry;
      holders.length = swapped.length = 0;
    }
    roots.forEach(root => root.updateMatrixWorld(true));
  }
  return { set, isActive: () => active, z: (z: number) => active ? perceivedZ(z) : z, dispose() { set(false); copies.forEach(geometry => geometry.dispose()); copies.clear(); } };
}
