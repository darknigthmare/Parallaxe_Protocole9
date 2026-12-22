import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Original procedural anatomy, in metres. Every pose of a hand and every level of detail comes from the same curves. */
export type Vec = readonly [number, number, number];
export type Ring = { at: Vec; a: number; b: number };
const clamp = THREE.MathUtils.clamp, smooth = THREE.MathUtils.smoothstep;
const bell = (x: number, center: number, width: number) => Math.exp(-(((x - center) / width) ** 2));

/** Closed superelliptic tube. `a` is the half-width along X, `b` along the other normal; power 2 is round, 5 nearly square. */
export function limb(rings: readonly Ring[], segments = 14, power = 2, reference = new THREE.Vector3(1, 0, 0)): THREE.BufferGeometry {
  const positions: number[] = [], uvs: number[] = [], index: number[] = [], n = rings.length, points = rings.map(r => new THREE.Vector3(...r.at));
  const tangent = new THREE.Vector3(), side = new THREE.Vector3(), other = new THREE.Vector3(), p = new THREE.Vector3();
  points.forEach((point, i) => {
    tangent.subVectors(points[Math.min(n - 1, i + 1)], points[Math.max(0, i - 1)]).normalize();
    side.copy(reference).addScaledVector(tangent, -reference.dot(tangent)).normalize(); other.crossVectors(tangent, side);
    for (let j = 0; j <= segments; j++) {
      const t = (j / segments) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), shape = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / power);
      p.copy(point).addScaledVector(side, shape(c) * rings[i].a).addScaledVector(other, shape(s) * rings[i].b);
      positions.push(p.x, p.y, p.z); uvs.push(j / segments, i / (n - 1));
    }
  });
  const row = segments + 1;
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < segments; j++) { const k = i * row + j; index.push(k, k + 1, k + row, k + 1, k + row + 1, k + row); }
  for (const end of [0, n - 1]) {
    const pole = positions.length / 3; positions.push(...points[end].toArray()); uvs.push(.5, end ? 1 : 0);
    for (let j = 0; j < segments; j++) { const k = end * row + j; if (end) index.push(pole, k, k + 1); else index.push(pole, k + 1, k); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(index);
  g.computeVertexNormals(); weldSeam(g, n, row); return g;
}
/** The first and last column are the same line in space: share their normal so no crease shows. */
function weldSeam(g: THREE.BufferGeometry, rows: number, row: number) {
  const normal = g.attributes.normal, v = new THREE.Vector3(), w = new THREE.Vector3();
  for (let i = 0; i < rows; i++) { const a = i * row, b = a + row - 1; v.fromBufferAttribute(normal, a).add(w.fromBufferAttribute(normal, b)).normalize(); normal.setXYZ(a, v.x, v.y, v.z); normal.setXYZ(b, v.x, v.y, v.z); }
}
/** Rounded digit through joint points: narrower between joints, round at the tip. */
function digit(points: readonly Vec[], radius: number, rings: number, segments: number) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)), false, 'centripetal'), last = points.length - 1, list: Ring[] = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings, at = curve.getPoint(t), joint = Math.cos(t * last * Math.PI * 2) * .05, tip = t > .86 ? Math.sqrt(Math.max(.05, 1 - ((t - .86) / .14) ** 2)) : 1;
    const r = radius * (1.02 - t * .2 + joint) * tip; list.push({ at: at.toArray() as unknown as Vec, a: r, b: r * .95 });
  }
  return limb(list, segments);
}
function merge(parts: THREE.BufferGeometry[]) { const g = mergeGeometries(parts); parts.forEach(p => p.dispose()); if (!g) throw new Error('Anatomie incohérente'); return g; }

export type HandPose = 'relaxed' | 'grip' | 'press';
export const HAND_POSES: readonly HandPose[] = ['relaxed', 'grip', 'press'];
/** Bend of each joint, added along the finger. The talkie lies across the palm: fingers close around one edge, the thumb over the other. */
const BEND: Record<HandPose, Vec> = { relaxed: [.24, .42, .24], grip: [1.30, .75, 1.2], press: [1.30, .75, 1.2] };
function handParts(side: number, pose: HandPose, fine: boolean) {
  const seg = fine ? 12 : 6, parts: THREE.BufferGeometry[] = [];
  parts.push(limb([
    { at: [0, .022, .002], a: .027, b: .024 }, { at: [0, .004, .001], a: .028, b: .022 }, { at: [0, -.018, 0], a: .034, b: .019 }, { at: [0, -.042, .001], a: .040, b: .0175 },
    { at: [0, -.066, .001], a: .0415, b: .0155 }, { at: [0, -.080, 0], a: .038, b: .012 }, { at: [0, -.086, -.001], a: .030, b: .006 },
  ], fine ? 20 : 10, 2.6));
  const lengths = [.88, 1, .97, .80];
  for (let i = 0; i < 4; i++) {
    const x = -.0285 + i * .019, finger = side > 0 ? 3 - i : i, scale = lengths[finger], points: Vec[] = [[x, -.066, 0], [x, -.080, -.001]];
    let angle = 0, y = -.080, z = -.001; const spread = pose === 'relaxed' ? (i - 1.5) * .0022 : 0;
    BEND[pose].forEach((bend, k) => { angle += bend + (pose === 'relaxed' ? (3 - finger) * .05 : 0); const l = [.044, .028, .023][k] * scale; y -= Math.cos(angle) * l; z -= Math.sin(angle) * l; points.push([x + spread * (k + 1), y, z]); });
    parts.push(digit(points, .0092, fine ? 14 : 7, seg));
    // Moulded knuckle guard on the back of the glove.
    parts.push(limb([{ at: [x, -.082, .009], a: .002, b: .002 }, { at: [x, -.078, .012], a: .0075, b: .005 }, { at: [x, -.066, .0135], a: .0085, b: .0055 }, { at: [x, -.055, .0115], a: .003, b: .002 }], fine ? 10 : 6));
  }
  // Index and thumb are on the same side; the thumb crosses the talkie's edge, then closes on its key.
  const thumb: Record<HandPose, Vec[]> = {
    relaxed: [[.020, -.010, -.008], [.037, -.030, -.017], [.044, -.055, -.026], [.044, -.078, -.034]],
    grip: [[.020, -.010, -.008], [.034, -.004, -.026], [.037, -.004, -.052], [.030, -.018, -.074]],
    press: [[.020, -.010, -.008], [.034, -.003, -.027], [.036, -.005, -.056], [.024, -.024, -.072]],
  };
  parts.push(digit(thumb[pose].map(([x, y, z]) => [x * side, y, z] as Vec), .0120, fine ? 12 : 6, seg));
  parts.push(limb([{ at: [0, .030, .002], a: .036, b: .031 }, { at: [0, .026, .002], a: .038, b: .033 }, { at: [0, .004, .001], a: .036, b: .030 }, { at: [0, -.001, .001], a: .031, b: .025 }], fine ? 20 : 10, 2.4));
  return merge(parts);
}
/** One mesh and one draw per hand. Morph targets are absolute, in HAND_POSES order without the relaxed base. */
export function handGeometry(side: number, fine = true): THREE.BufferGeometry {
  const base = handParts(side, 'relaxed', fine), poses = HAND_POSES.slice(1).map(pose => handParts(side, pose, fine));
  base.morphAttributes.position = poses.map(g => g.attributes.position as THREE.BufferAttribute); base.morphAttributes.normal = poses.map(g => g.attributes.normal as THREE.BufferAttribute);
  poses.forEach(g => g.dispose()); return base;
}

/** Small stable differences between the four inspectors; none carries a clue. */
const FEATURES = [{ jaw: 1, nose: 1, brow: 1 }, { jaw: .93, nose: .88, brow: .75 }, { jaw: 1.05, nose: 1.14, brow: 1.15 }, { jaw: .96, nose: .95, brow: .85 }] as const;
export const EYE = { x: .033, y: .100, z: -.0768, radius: .0122 } as const;
/** Sculpted head around the head joint. Morph 0 opens the mouth. Lips and cheeks are vertex colours multiplied by the skin material. */
export function headGeometry(slot = 0, fine = true): THREE.BufferGeometry {
  // Four colour components: the renderer's colour morph needs them.
  const closed = headShape(slot, fine, 0), open = headShape(slot, fine, 1);
  closed.morphAttributes.position = [open.attributes.position as THREE.BufferAttribute]; closed.morphAttributes.normal = [open.attributes.normal as THREE.BufferAttribute]; closed.morphAttributes.color = [open.attributes.color as THREE.BufferAttribute]; open.dispose(); return closed;
}
function headShape(slot: number, fine: boolean, mouth: number): THREE.BufferGeometry {
  const f = FEATURES[Math.abs(slot) % 4], across = fine ? 72 : 30, down = fine ? 88 : 24, positions: number[] = [], colors: number[] = [], uvs: number[] = [], index: number[] = [];
  for (let i = 0; i <= down; i++) for (let j = 0; j <= across; j++) {
    // Two thirds of the columns look forward, where the relief is.
    const u = (j / across) * 2 - 1, longitude = Math.PI * (u * .52 + u ** 3 * .48), v = i / down, latitude = Math.PI * (v - .055 * Math.sin(v * Math.PI * 2));
    const up = Math.cos(latitude), flat = Math.sin(latitude), dx = Math.sin(longitude) * flat, dz = -Math.cos(longitude) * flat, front = clamp(-dz * 1.6, 0, 1);
    let y = .098 + up * .127, x = dx * .083, z = dz * .101 + .004;
    const low = smooth(.075 - y, 0, .105);
    const fore = smooth(-dz, -.45, .45); x *= 1 - low * (.12 + .18 * fore) * (2 - f.jaw); z *= 1 - low * (.34 - .36 * fore);
    if (y < -.012) y = -.012 + (y + .012) * .8;
    const ax = Math.abs(x), hollow = mouth * bell(ax, 0, .0165) * bell(y, .0262, .0038); let out = 0;
    out += .0050 * f.brow * bell(ax, .032, .024) * bell(y, .1215, .0085);
    out -= .0075 * bell(ax, EYE.x, .0165) * bell(y, EYE.y, .0120);
    out += .0045 * bell(ax, .050, .018) * bell(y, .070, .017);
    const bridge = clamp((.118 - y) / .054, 0, 1);
    if (y > .040) out += f.nose * (.005 + .0145 * bridge ** 1.35) * bell(ax, 0, .0068 + .0052 * bridge) * smooth(y, .0360, .0630) * (1 - smooth(y, .112, .130));
    out += .0055 * f.nose * bell(ax, .0100, .0056) * bell(y, .0585, .0062);
    out += .0045 * bell(ax, 0, .026) * bell(y, .028, .017);
    out += .0040 * bell(ax, .0045, .0135) * bell(y, .0325, .0038) + .0050 * bell(ax, 0, .0145) * bell(y, .0205, .0045);
    out -= .0048 * bell(ax, 0, .0215) * bell(y, .0264, .0021);
    out -= .0022 * bell(ax, 0, .0035) * bell(y, .0425, .0060);
    out += .0065 * f.jaw * bell(ax, 0, .019) * bell(y, -.008, .013);
    const closedY = y;
    // The jaw drops, the gap between the lips becomes a hollow.
    if (mouth) { out -= .020 * hollow; y -= .0125 * front * smooth(.0290 - y, 0, .006) * (1 - .5 * smooth(ax, .02, .06)); }
    z -= out * front;
    positions.push(x, y, z); uvs.push(j / across, v);
    const lips = front * Math.max(bell(ax, .003, .0170) * bell(closedY, .0325, .0036), bell(ax, 0, .0155) * bell(closedY, .0205, .0044)), cheek = front * bell(ax, .047, .018) * bell(closedY, .064, .018), shade = front * bell(ax, 0, .0220) * bell(closedY, .0264, .0017);
    const dark = 1 - Math.max(.55 * shade, .93 * front * Math.min(1, hollow * 1.4)) - .16 * front * bell(ax, EYE.x, .019) * bell(closedY, EYE.y, .013);
    colors.push(dark * (1 - .06 * lips), dark * (1 - .30 * lips - .07 * cheek), dark * (1 - .26 * lips - .07 * cheek), 1);
  }
  const row = across + 1; for (let i = 0; i < down; i++) for (let j = 0; j < across; j++) { const k = i * row + j; index.push(k, k + 1, k + row, k + 1, k + row + 1, k + row); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4)); g.setIndex(index);
  g.computeVertexNormals(); weldSeam(g, down + 1, row); return g;
}
/** Both pairs of lids in one mesh; morph 0 closes them. */
export function lidGeometry(fine = true): THREE.BufferGeometry {
  const cap = (side: number, turn: number, lower: boolean) => { const g = new THREE.SphereGeometry(EYE.radius * (lower ? 1.07 : 1.11), fine ? 20 : 10, fine ? 10 : 5, 0, Math.PI * 2, 0, Math.PI * .5); if (lower) g.rotateX(Math.PI); g.rotateX(turn); g.translate(side * EYE.x, EYE.y, EYE.z); return g; };
  const build = (turn: number) => merge([-1, 1].flatMap(side => [cap(side, turn, false), cap(side, -.48, true)]));
  const open = build(.34), closed = build(-.50); open.morphAttributes.position = [closed.attributes.position as THREE.BufferAttribute]; open.morphAttributes.normal = [closed.attributes.normal as THREE.BufferAttribute]; closed.dispose(); return open;
}
/** Helmet rim: above the brows in front, over the ears, low on the nape. The eyes are never covered. */
export function helmetRim(longitude: number) { const back = (1 - Math.cos(longitude)) / 2; return .142 - .062 * smooth(back, .08, .52) - .045 * smooth(back, .55, 1); }
export function helmetGeometry(fine = true): THREE.BufferGeometry {
  const across = fine ? 56 : 20, down = fine ? 18 : 8, positions: number[] = [], uvs: number[] = [], index: number[] = [], C = [0, .118, .004], R = [.104, .128, .124];
  for (let i = 0; i <= down + 2; i++) for (let j = 0; j <= across; j++) {
    const a = (j / across) * Math.PI * 2 - Math.PI, limit = Math.acos(clamp((helmetRim(a) - C[1]) / R[1], -1, 1)), t = Math.min(1, i / down) * limit, inner = i > down ? .955 - (i - down - 1) * .05 : 1, lip = i === down ? 1.018 : 1;
    positions.push(C[0] + Math.sin(a) * Math.sin(t) * R[0] * inner * lip, C[1] + Math.cos(t) * R[1] + (i === down + 2 ? .012 : 0), C[2] - Math.cos(a) * Math.sin(t) * R[2] * inner * lip); uvs.push(j / across, i / (down + 2));
  }
  const row = across + 1; for (let i = 0; i < down + 2; i++) for (let j = 0; j < across; j++) { const k = i * row + j; index.push(k, k + 1, k + row, k + 1, k + row + 1, k + row); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(index); g.computeVertexNormals(); weldSeam(g, down + 3, row); return g;
}
/** Curved visor in front of the eyes; the mouth stays free for the microphone. */
export function visorGeometry(fine = true): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(.122, .116, .088, fine ? 36 : 14, fine ? 4 : 1, true, Math.PI - 1.25, 2.5); g.scale(.93, 1, 1.06); g.translate(0, .106, .002); return g;
}
/** Boot around the ankle joint, 10 cm above the floor. The sole is flat and touches it. */
export const ANKLE = .10;
export function bootGeometry(fine = true): THREE.BufferGeometry {
  const profile: readonly [number, number, number][] = [[.078, -.050, .020], [.074, -.010, .036], [.055, .030, .043], [.020, .048, .046], [-.025, .040, .046], [-.070, .004, .049], [-.115, -.022, .053], [-.155, -.036, .054], [-.185, -.048, .046], [-.200, -.062, .026]];
  return limb(profile.map(([z, top, half]) => ({ at: [0, (top - .084) / 2, z] as Vec, a: half, b: (top + .084) / 2 })), fine ? 20 : 10, 2.7);
}
export function soleGeometry(fine = true): THREE.BufferGeometry {
  const profile: readonly [number, number][] = [[.084, .024], [.079, .040], [.050, .048], [0, .048], [-.050, .049], [-.110, .057], [-.160, .058], [-.192, .049], [-.208, .026]];
  return limb(profile.map(([z, half]) => ({ at: [0, -.088, z] as Vec, a: half, b: .012 })), fine ? 20 : 10, 4);
}
/** Jacket with a chest, a waist and sloping shoulders, centred on the torso joint. */
export function jacketGeometry(fine = true): THREE.BufferGeometry {
  const profile: readonly [number, number, number][] = [[-.255, .150, .095], [-.245, .183, .118], [-.140, .184, .117], [-.020, .200, .124], [.100, .214, .130], [.170, .212, .122], [.215, .186, .106], [.250, .132, .086], [.285, .080, .070], [.305, .064, .062]];
  return limb(profile.map(([y, a, b]) => ({ at: [0, y, .008] as Vec, a, b })), fine ? 36 : 16, 2.7);
}

/** Leg measures shared by the model and the solver. */
export const LEG = { hip: .87, thigh: .38, shin: .39 } as const;
export const ARM = { x: .246, y: 1.37, upper: .31, fore: .30 } as const;
/** Talkie in the hand frame: across the palm, antenna on the thumb side. */
export const RADIO_IN_HAND = { x: .010, y: -.046, z: -.045 } as const;
/** Arm raised so the talkie is upright at the corner of the mouth, which stays visible. `front` puts it on the axis of the gaze, so that a player can aim at their own. Rotations are local to each joint. */
export function talkPose(side: number, front = false) {
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), basis = (x: THREE.Vector3, y: THREE.Vector3) => new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, new THREE.Vector3().crossVectors(x, y)));
  const antenna = v(side * .38, .92, -.10).normalize(), z = v(side * .30, -.02, -.95); z.addScaledVector(antenna, -z.dot(antenna)).normalize();
  const x = antenna.multiplyScalar(side), hand = basis(x, new THREE.Vector3().crossVectors(z, x));
  const wrist = (front ? v(side * .010, 1.515, -.215) : v(side * .066, 1.478, -.188)).sub(v(side * RADIO_IN_HAND.x, RADIO_IN_HAND.y, RADIO_IN_HAND.z).applyQuaternion(hand)), reach = wrist.sub(v(side * ARM.x, ARM.y, 0)), d = Math.min(reach.length(), (ARM.upper + ARM.fore) * .99), along = reach.clone().normalize();
  const pole = v(side * .55, -1, -.12); pole.addScaledVector(along, -pole.dot(along)).normalize();
  const c = (ARM.upper ** 2 + d * d - ARM.fore ** 2) / (2 * ARM.upper * d), upper = along.clone().multiplyScalar(c).addScaledVector(pole, Math.sqrt(Math.max(0, 1 - c * c))), fore = along.clone().multiplyScalar(d).addScaledVector(upper, -ARM.upper).normalize();
  const hinge = new THREE.Vector3().crossVectors(upper, fore).normalize(), shoulder = basis(hinge, upper.clone().negate()), elbow = Math.acos(clamp(upper.dot(fore), -1, 1));
  return { shoulder, elbow, hand: shoulder.clone().multiply(new THREE.Quaternion().setFromAxisAngle(v(1, 0, 0), elbow)).invert().multiply(hand) };
}
/** Radians per second. The foot covers exactly the ground travelled, so it never skates. */
export function strideRate(speed: number) { return 4.8 + 2.05 * clamp(speed, 0, 4.5); }
export type Leg = { hip: number; knee: number; ankle: number; forward: number; /** Sideways tilt of the whole leg, and pitch of the sole. */ tilt: number; pitch: number };
export type Gait = { drop: number; legs: [Leg, Leg]; /** Turn of the pelvis towards the path. */ turn: number };
/** Angle of a movement seen by the walker: 0 ahead, positive to the right, about ±π backwards. */
export function headingOf(dx: number, dz: number, yaw: number) { return Math.hypot(dx, dz) < 1e-6 ? 0 : Math.atan2(Math.cos(yaw) * dx - Math.sin(yaw) * dz, -Math.sin(yaw) * dx - Math.cos(yaw) * dz); }
/** Backwards is the same cycle played in reverse along the same line. */
export function pathOf(heading = 0) { const back = Math.abs(heading) > 1.75; return { way: back ? -1 : 1, line: back ? heading - Math.sign(heading) * Math.PI : heading }; }
/** Two-bone solution. Knees only bend backwards; returns joint angles about X. */
export function solveLeg(forward: number, down: number, pitch: number): Leg {
  const { thigh, shin } = LEG, reach = Math.min(Math.hypot(forward, down), (thigh + shin) * .9995), bend = Math.acos(clamp((reach * reach - thigh * thigh - shin * shin) / (2 * thigh * shin), -1, 1));
  const hip = Math.atan2(forward, down) + Math.atan2(shin * Math.sin(bend), thigh + shin * Math.cos(bend)); return { hip, knee: -bend, ankle: pitch - hip + bend, forward, tilt: 0, pitch };
}
export function walkPose(speed: number, phase: number, line = 0): Gait {
  // The pelvis takes most of the turn; the legs open or cross for the rest.
  const turn = -line * .62, rest = line * .38;
  const v = clamp(speed, 0, 4.5), weight = clamp(v / 1.1, 0, 1), run = clamp((v - 2.3) / 1.35, 0, 1), duty = .52 - .10 * run, half = v * (Math.PI * 2 / strideRate(v)) * duty / 2;
  const drop = weight * (.044 + .014 * run + .020 * Math.cos(phase * 2)), height = LEG.hip - drop, front = half * .84, back = half * 1.16;
  const leg = (offset: number): Leg => {
    const u = (((phase / (Math.PI * 2) + offset) % 1) + 1) % 1; let forward: number, pitch: number, lift = 0;
    if (u < duty) { const s = u / duty; forward = front - s * (front + back); pitch = weight * (.26 * (1 - smooth(s, 0, .2)) - .72 * smooth(s, .5, 1)); }
    else { const s = (u - duty) / (1 - duty), e = smooth(s, 0, 1); forward = -back + e * (front + back); pitch = weight * (-.72 + .98 * smooth(s, .1, .9)); lift = weight * (.075 + .06 * run) * Math.sin(Math.PI * s); }
    // Pivot on the toes when they push, on the heel when it lands.
    const rise = pitch < 0 ? .135 * Math.sin(-pitch) - .09 * (1 - Math.cos(pitch)) : .075 * Math.sin(pitch); const down = height - ANKLE - lift - rise, side = forward * Math.sin(rest);
    return { ...solveLeg(forward * Math.cos(rest), Math.hypot(down, side), pitch), tilt: Math.atan2(side, down) };
  };
  return { drop, legs: [leg(0), leg(.5)], turn };
}
