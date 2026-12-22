import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

import { ARM, EYE, LEG, RADIO_IN_HAND, bootGeometry, handGeometry, headGeometry, helmetGeometry, jacketGeometry, lidGeometry, limb, pathOf, soleGeometry, strideRate, talkPose, visorGeometry, walkPose } from './inspector-anatomy';

export type InspectorIdentity = { id: string; name: string; slot: number; color?: number; outfit?: number };
/** H18 — cosmetic only. Badge number, height, silhouette and radio side never change with an outfit. */
export const OUTFITS: readonly { name: string; cloth: number | null; trim: number; band: number | null }[] = [
  { name: 'Service', cloth: null, trim: 0x98bbb1, band: null },
  { name: 'Relève de nuit', cloth: 0x2f3f58, trim: 0xa9b8cc, band: 0xa9b8cc },
  { name: 'Terminus', cloth: 0x7a5a2c, trim: 0xe0c27a, band: 0xe0c27a },
  { name: 'Aile blanche', cloth: 0x7f9490, trim: 0xe3eae2, band: 0x3f7f78 },
  { name: 'Observatoire', cloth: 0x4c4a6e, trim: 0xc6b9e0, band: 0xc6b9e0 },
  { name: 'Archives', cloth: 0x5c4a38, trim: 0xb7a889, band: 0x8c3f34 },
];
export type InspectorAnimation = {
  time: number; speed: number; /** Direction of travel seen by the walker; 0 is ahead. */ heading?: number; /** Stride phase shared by a body and its own reflection. */ phase?: number; talking?: boolean; pitch?: number; independent?: boolean; mannequin?: boolean; radioSignal?: boolean;
  badgeMissing?: boolean; badgeCode?: string; heightOffset?: boolean; handsSwap?: boolean;
  visorTarget?: THREE.Vector3; noContact?: boolean; seated?: boolean;
};
export const INSPECTOR_COLORS = [0x3e756f, 0xa47b3d, 0x526e9c, 0x805d8c] as const;

/** Original articulated inspector, modelled in metres. Front is local -Z. */
export function createInspector(identity: InspectorIdentity, options: { local?: boolean; reflectionOnly?: boolean; nameplate?: boolean } = {}) {
  const root = new THREE.Group(); root.name = 'Inspecteur ' + identity.name;
  root.userData.inspector = { ...identity, originalProceduralModel: true };
  root.userData.localInspector = !!options.local;
  root.userData.reflectionOnly = !!options.reflectionOnly;
  const ownedMaterials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  let disposed = false;
  function material(config: THREE.MeshStandardMaterialParameters) { const m = new THREE.MeshStandardMaterial(config); ownedMaterials.push(m); return m; }
  const outfit = OUTFITS[identity.outfit ?? 0] ?? OUTFITS[0];
  const color = outfit.cloth ?? identity.color ?? INSPECTOR_COLORS[Math.abs(identity.slot || 0) % 4];
  const cloth = material({ color, roughness: .88 });
  const trouser = material({ color: 0x273536, roughness: .92 });
  const webbing = material({ color: 0x182323, roughness: .85 });
  const trim = material({ color: outfit.trim, roughness: .43, metalness: .25 });
  const rubber = material({ color: 0x101617, roughness: .75 });
  const skin = material({ color: [0xcaa68a, 0xa57452, 0x825d48, 0xb78e75][Math.abs(identity.slot || 0) % 4], roughness: .77 });
  const faceSkin = material({ color: skin.color, roughness: .62, vertexColors: true });
  const faceInk = material({ color: 0x18201e, roughness: .8 });
  const eyeWhite = material({ color: 0xc8d4b8, roughness: .38 });
  const irisMaterial = material({ color: 0x547d66, roughness: .28 });
  const metal = material({ color: 0x829692, roughness: .27, metalness: .78 });
  const visorMaterial = new THREE.MeshPhysicalMaterial({ color: 0x335a61, roughness: .11, metalness: .15, transparent: true, opacity: .40, side: THREE.DoubleSide, clearcoat: 1 }); ownedMaterials.push(visorMaterial);
  const screenMaterial = material({ color: 0x9ccbad, emissive: 0x6eab86, emissiveIntensity: .45, roughness: .4 });
  const diodeMaterial = material({ color: 0x7bd19c, emissive: 0x56c281, emissiveIntensity: 1.4 });
  const originalColors = new Map<THREE.Material, THREE.Color>();
  /** `far` keeps the same radius with fewer segments: under a pixel of difference beyond FAR_DETAIL. */
  function part(geometry: THREE.BufferGeometry, mat: THREE.Material, parent: THREE.Object3D = root, far?: THREE.BufferGeometry) {
    const object = new THREE.Mesh(geometry, mat); if (far) object.userData.far = far; object.castShadow = true; object.receiveShadow = true; parent.add(object); return object;
  }
  function rounded(w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, parent: THREE.Object3D = root, r = .02) {
    const object = part(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 3, h / 3, d / 3)), mat, parent, new RoundedBoxGeometry(w, h, d, 1, Math.min(r, w / 3, h / 3, d / 3))); object.position.set(x, y, z); return object;
  }
  function ball(r: number, x: number, y: number, z: number, mat: THREE.Material, parent: THREE.Object3D = root, segments = 32) {
    const object = part(new THREE.SphereGeometry(r, segments, segments / 2), mat, parent, new THREE.SphereGeometry(r, Math.max(8, Math.round(segments / 3)), Math.max(6, Math.round(segments / 5)))); object.position.set(x, y, z); return object;
  }
  function tube(radius: number, length: number, x: number, y: number, z: number, mat: THREE.Material, parent: THREE.Object3D = root, upper = radius) {
    const object = part(new THREE.CylinderGeometry(upper, radius, length, 24, 3), mat, parent, new THREE.CylinderGeometry(upper, radius, length, 10, 1)); object.position.set(x, y, z); return object;
  }
  function textMap(lines: string[], background = '#16312d') {
    const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 128;
    const ctx = canvas.getContext('2d')!; ctx.fillStyle = background; ctx.fillRect(0, 0, 256, 128);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#d6e2ce';
    lines.forEach((line, index) => { ctx.font = `${/^\d{2}$/.test(line) ? 80 : index ? 20 : 30}px monospace`; ctx.fillText(line, 128, lines.length === 1 ? 64 : 44 + index * 54); });
    const result = new THREE.CanvasTexture(canvas); result.colorSpace = THREE.SRGBColorSpace; textures.push(result); return result;
  }
  const torso = new THREE.Group(); torso.position.y = 1.16; root.add(torso); torso.name = 'Torso';
  part(jacketGeometry(), cloth, torso, jacketGeometry(false));
  rounded(.39, .37, .055, 0, -.015, -.137, webbing, torso, .025);
  for (const x of [-.17, .17]) {
    rounded(.052, .47, .025, x, .025, -.16, trim, torso, .008);
    rounded(.10, .13, .055, x * .67, -.045, -.19, cloth, torso, .014);
    rounded(.065, .022, .008, x * .67, .004, -.224, metal, torso, .005);
  }
  for (const y of [-.08, .015, .11]) rounded(.25, .014, .018, 0, y, -.18, rubber, torso, .004);
  rounded(.45, .065, .26, 0, -.25, 0, webbing, torso, .015);
  rounded(.065, .045, .020, 0, -.25, -.15, metal, torso, .008);
  rounded(.14, .23, .10, -.21, -.18, .02, webbing, torso, .025);
  rounded(.12, .20, .08, .21, -.17, .03, webbing, torso, .02);
  // Equipment, ID and sewn shoulder details are actual meshes.
  const ownBadgeCode = String(identity.slot + 1).padStart(2, '0');
  const badgeMaps = new Map<string, THREE.Texture>();
  function badgeMap(code: string) {
    if (!badgeMaps.has(code)) badgeMaps.set(code, textMap(code ? [code, 'PARALLAXE'] : []));
    return badgeMaps.get(code)!;
  }
  const patchMat = material({ map: badgeMap(ownBadgeCode), roughness: .73, emissive: 0x9faf96, emissiveIntensity: .12 });
  rounded(.19, .125, .012, .07, .13, -.178, metal, torso, .006);
  const badge = part(new THREE.PlaneGeometry(.178, .108), patchMat, torso);
  badge.position.set(.07, .13, -.185); badge.rotation.y = Math.PI; badge.name = 'Identity badge';
  badge.userData.keepSeparate = true;
  rounded(.035, .23, .04, -.105, -.035, -.226, metal, torso, .01);
  rounded(.26, .33, .11, 0, .01, .19, webbing, torso, .045);
  for (const x of [-.13, .13]) rounded(.025, .33, .024, x, .01, .25, trim, torso, .006);
  const head = new THREE.Group(); head.position.y = 1.52; root.add(head); head.name = 'Head and helmet';
  part(limb([{ at: [0, -.125, .016], a: .062, b: .060 }, { at: [0, -.085, .015], a: .054, b: .054 }, { at: [0, -.03, .014], a: .051, b: .053 }, { at: [0, .035, .012], a: .053, b: .056 }], 24), skin, head, limb([{ at: [0, -.125, .016], a: .062, b: .060 }, { at: [0, -.05, .015], a: .052, b: .054 }, { at: [0, .035, .012], a: .053, b: .056 }], 10));
  part(limb([{ at: [0, -.110, .014], a: .078, b: .074 }, { at: [0, -.075, .014], a: .068, b: .067 }, { at: [0, -.056, .016], a: .061, b: .061 }], 24), cloth, head, limb([{ at: [0, -.110, .014], a: .078, b: .074 }, { at: [0, -.056, .016], a: .061, b: .061 }], 10));
  for (const side of [-1, 1]) { const ear = ball(.028, side * .083, .078, .012, skin, head, 20); ear.scale.set(.36, 1.05, .66); }
  // The mannequin keeps a blank head: same size, no feature, visible only in that state.
  const blank = ball(.1, 0, .098, .004, skin, head, 40); blank.scale.set(.83, 1.27, 1.01); blank.userData.keepSeparate = true; blank.visible = false; blank.name = 'Tête sans visage';
  const face = new THREE.Group(); head.add(face); face.name = 'Visage';
  const sculpt = part(headGeometry(identity.slot), faceSkin, face, headGeometry(identity.slot, false)); sculpt.userData.keepSeparate = true;
  const eyes: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const eye = new THREE.Group(); eye.position.set(side * EYE.x, EYE.y, EYE.z); face.add(eye); eyes.push(eye); eye.name = side < 0 ? 'Left eye' : 'Right eye';
    ball(EYE.radius, 0, 0, 0, eyeWhite, eye, 24);
    const iris = ball(.0070, 0, 0, -EYE.radius * .845, irisMaterial, eye, 20); iris.scale.z = .42;
    const pupil = ball(.0034, 0, 0, -EYE.radius * 1.02, faceInk, eye, 14); pupil.scale.z = .30;
    const brow = part(limb([-1, -.4, .3, 1].map((t, i) => ({ at: [side * (EYE.x + t * .0175), .1205 + (i === 2 ? .0032 : i === 1 ? .0018 : 0), -.1045 + Math.max(0, t) * .0085 + (t < 0 ? .001 : 0)] as const, a: [.0012, .0026, .0024, .0008][i], b: [.0020, .0030, .0027, .0010][i] })), 8, 2, new THREE.Vector3(0, 0, 1)), faceInk, face);
    brow.name = 'Sourcil';
  }
  const lids = part(lidGeometry(), skin, face, lidGeometry(false)); lids.userData.keepSeparate = true; lids.name = 'Paupières'; lids.castShadow = false;
  part(helmetGeometry(), cloth, head, helmetGeometry(false));
  if (outfit.band !== null) {
    const strip = material({ color: outfit.band, roughness: .6 }), band = part(new THREE.TorusGeometry(.1, .006, 8, 56), strip, head, new THREE.TorusGeometry(.1, .006, 5, 18));
    band.position.set(0, .176, .004); band.rotation.x = Math.PI / 2; band.scale.set(.945, 1.125, 1.1); band.name = 'Bande de casque';
  }
  const visor = part(visorGeometry(), visorMaterial, head, visorGeometry(false)); visor.castShadow = false;
  for (const side of [-1, 1]) {
    const hinge = tube(.019, .013, side * .108, .118, -.036, rubber, head); hinge.rotation.z = Math.PI / 2;
    const cup = tube(.031, .026, side * .096, .074, .014, rubber, head, side > 0 ? .027 : .034); cup.rotation.z = Math.PI / 2;
  }
  rounded(.050, .038, .030, 0, .205, -.100, rubber, head, .010);
  rounded(.034, .022, .006, 0, .205, -.1165, screenMaterial, head, .003);
  for (const side of [-1, 1]) { const rail = rounded(.010, .016, .090, side * .091, .165, -.010, trim, head, .004); rail.rotation.z = side * -.45; }
  const boomPath = new THREE.CatmullRomCurve3([new THREE.Vector3(.110, .064, .006), new THREE.Vector3(.105, .020, -.055), new THREE.Vector3(.066, .006, -.108), new THREE.Vector3(.030, .010, -.121)]);
  part(new THREE.TubeGeometry(boomPath, 24, .0035, 8, false), metal, head, new THREE.TubeGeometry(boomPath, 8, .0035, 4, false));
  const muff = ball(.010, .024, .011, -.122, rubber, head, 16); muff.scale.set(1.35, 1, 1);

  const gloves: THREE.Mesh[] = [];
  function hand(parent: THREE.Object3D, side: number) {
    const group = new THREE.Group(); group.position.y = -.30; parent.add(group); group.name = side < 0 ? 'Left hand' : 'Right hand';
    const glove = part(handGeometry(side), rubber, group, handGeometry(side, false)); glove.userData.keepSeparate = true; glove.name = 'Gant articulé'; gloves.push(glove);
    return group;
  }
  const shoulders: THREE.Group[] = [];
  const elbows: THREE.Group[] = [];
  const hands: THREE.Group[] = [];
  const hips: THREE.Group[] = [];
  const knees: THREE.Group[] = [];
  const ankles: THREE.Group[] = [];
  for (const side of [-1, 1]) {
    const shoulder = new THREE.Group(); shoulder.position.set(side * ARM.x, ARM.y, 0); root.add(shoulder); shoulders.push(shoulder); shoulder.name = side < 0 ? 'Left shoulder' : 'Right shoulder';
    const cap = ball(.082, 0, -.030, 0, cloth, shoulder, 32); cap.scale.set(.92, 1.12, 1);
    tube(.063, .27, 0, -.17, 0, cloth, shoulder, .072);
    rounded(.035, .05, .095, side * .060, -.055, 0, trim, shoulder, .008);
    const elbow = new THREE.Group(); elbow.position.y = -.31; shoulder.add(elbow); elbows.push(elbow);
    ball(.066, 0, 0, 0, webbing, elbow, 24);
    tube(.047, .24, 0, -.14, 0, cloth, elbow, .060);
    part(limb([{ at: [0, -.232, 0], a: .050, b: .049 }, { at: [0, -.240, 0], a: .054, b: .053 }, { at: [0, -.272, 0], a: .051, b: .048 }, { at: [0, -.282, 0], a: .042, b: .038 }], 24, 2.4), webbing, elbow, limb([{ at: [0, -.232, 0], a: .052, b: .051 }, { at: [0, -.282, 0], a: .046, b: .042 }], 10, 2.4));
    hands.push(hand(elbow, side));
    const hip = new THREE.Group(); hip.position.set(side * .122, .87, 0); root.add(hip); hips.push(hip); hip.name = side < 0 ? 'Left hip' : 'Right hip';
    tube(.09, .36, 0, -.18, 0, trouser, hip, .105);
    rounded(.105, .17, .035, side * .08, -.17, -.01, cloth, hip, .02);
    const knee = new THREE.Group(); knee.position.y = -.38; hip.add(knee); knees.push(knee);
    ball(.085, 0, 0, 0, trouser, knee, 24);
    rounded(.13, .15, .055, 0, -.01, -.07, rubber, knee, .03);
    part(limb([{ at: [0, .01, 0], a: .078, b: .080 }, { at: [0, -.07, .010], a: .076, b: .082 }, { at: [0, -.14, .014], a: .074, b: .084 }, { at: [0, -.23, .006], a: .066, b: .070 }, { at: [0, -.285, .004], a: .064, b: .066 }], 24), trouser, knee, limb([{ at: [0, .01, 0], a: .078, b: .080 }, { at: [0, -.14, .014], a: .074, b: .084 }, { at: [0, -.285, .004], a: .064, b: .066 }], 10));
    part(limb([{ at: [0, -.262, .004], a: .060, b: .062 }, { at: [0, -.268, .004], a: .068, b: .070 }, { at: [0, -.300, .004], a: .062, b: .065 }, { at: [0, -.385, .006], a: .050, b: .056 }], 24), rubber, knee, limb([{ at: [0, -.262, .004], a: .066, b: .068 }, { at: [0, -.385, .006], a: .050, b: .056 }], 10));
    const ankle = new THREE.Group(); ankle.position.y = -LEG.shin; knee.add(ankle); ankles.push(ankle); ankle.name = side < 0 ? 'Left ankle' : 'Right ankle';
    part(bootGeometry(), rubber, ankle, bootGeometry(false)); part(soleGeometry(), webbing, ankle, soleGeometry(false));
    for (let i = 0; i < 4; i++) { const lace = rounded(.058, .006, .006, 0, .039 - i * .013, -.030 - i * .017, trim, ankle, .002); lace.rotation.x = -.7; }
  }
  const radio = new THREE.Group(); hands[1].add(radio); radio.position.set(RADIO_IN_HAND.x, RADIO_IN_HAND.y, RADIO_IN_HAND.z); radio.name = 'Handheld radio';
  rounded(.065, .14, .038, 0, 0, 0, rubber, radio, .011);
  rounded(.049, .040, .003, 0, .027, -.021, screenMaterial, radio, .004);
  for (let i = 0; i < 4; i++) rounded(.042, .004, .003, 0, -.022 - i * .009, -.022, metal, radio, .001);
  tube(.004, .11, -.02, .12, 0, rubber, radio);
  ball(.006, .022, .060, -.021, diodeMaterial, radio, 16);
  // Second lamp on the top edge: the state stays visible when a hand covers the front.
  ball(.007, .018, .071, .004, diodeMaterial, radio, 16);
  // The lowered prop is always present: handedness remains observable without microphone permission.
  radio.visible = true;
  const contactMaterial = new THREE.MeshBasicMaterial({ color: 0x071111, transparent: true, opacity: .24, depthWrite: false }); ownedMaterials.push(contactMaterial);
  const contactShadow = part(new THREE.CircleGeometry(.34, 40), contactMaterial);
  contactShadow.rotation.x = -Math.PI / 2; contactShadow.scale.y = .65; contactShadow.position.y = .009;
  contactShadow.castShadow = false; contactShadow.receiveShadow = false; contactShadow.name = 'Foot contact shadow';
  contactShadow.userData.keepSeparate = true;
  if (options.nameplate !== false && !options.local && !options.reflectionOnly) {
    const nameMaterial = new THREE.SpriteMaterial({ map: textMap([identity.name.slice(0, 18), `INSPECTEUR ${identity.slot + 1}`]), transparent: true, depthWrite: false });
    ownedMaterials.push(nameMaterial);
    const plate = new THREE.Sprite(nameMaterial); plate.position.y = 1.98; plate.scale.set(.78, .39, 1); root.add(plate);
  }
  // Preserve articulated joints while batching the rigid pieces of each bone.
  const boneGroups: THREE.Group[] = [];
  root.traverse(object => { if ((object as THREE.Group).isGroup) boneGroups.push(object as THREE.Group); });
  for (const bone of boneGroups.reverse()) {
    const batches = new Map<THREE.Material, THREE.Mesh[]>();
    for (const child of [...bone.children]) {
      const m = child as THREE.Mesh;
      if (!m.isMesh || Array.isArray(m.material) || m === visor || m.userData.keepSeparate) continue;
      const items = batches.get(m.material) || []; items.push(m); batches.set(m.material, items);
    }
    for (const [mat, pieces] of batches) if (pieces.length > 1) {
      const merge = (far: boolean) => {
        const copies = pieces.map(piece => { piece.updateMatrix(); let geo = (far && piece.userData.far || piece.geometry).clone() as THREE.BufferGeometry; if (geo.index) { const expanded = geo.toNonIndexed(); geo.dispose(); geo = expanded; } return geo.applyMatrix4(piece.matrix); });
        const merged = mergeGeometries(copies); copies.forEach(geo => geo.dispose()); return merged;
      };
      const merged = merge(false), far = merge(true);
      if (merged && far) { part(merged, mat, bone, far); pieces.forEach(piece => { bone.remove(piece); piece.geometry.dispose(); piece.userData.far?.dispose(); }); }
      else { merged?.dispose(); far?.dispose(); }
    }
  }
  const levels: { mesh: THREE.Mesh; near: THREE.BufferGeometry; far: THREE.BufferGeometry }[] = [];
  root.traverse(object => { const m = object as THREE.Mesh; if (m.isMesh && m.userData.far) levels.push({ mesh: m, near: m.geometry, far: m.userData.far }); });
  let farDetail = false;
  function setFarDetail(next: boolean) { if (next === farDetail) return; farDetail = next; for (const l of levels) l.mesh.geometry = next ? l.far : l.near; }
  for (const mat of ownedMaterials) if ('color' in mat) originalColors.set(mat, (mat as THREE.MeshStandardMaterial).color.clone());
  // The main camera excludes layer 1; reflector cameras include it.
  if (options.local) head.traverse(object => { if ((object as THREE.Mesh).isMesh) object.layers.set(1); });
  if (options.reflectionOnly) root.traverse(object => object.layers.set(1));
  let priorMannequin = false, lastTime = NaN, pace = 0, stride = 0, hold = 0, line = 0, voice = 0;
  const unroll = new THREE.Quaternion(), X = new THREE.Vector3(1, 0, 0), Z = new THREE.Vector3(0, 0, 1);
  const mix = THREE.MathUtils.lerp, raised = [talkPose(-1), talkPose(1)], shown = [talkPose(-1, true), talkPose(1, true)], resting = new THREE.Quaternion();
  function animate(state: InspectorAnimation) {
    const mannequin = !!state.mannequin;
    if (mannequin !== priorMannequin) {
      for (const [mat, original] of originalColors) (mat as THREE.MeshStandardMaterial).color.copy(mannequin ? new THREE.Color(0xc3bca6) : original);
      face.visible = !mannequin; blank.visible = mannequin; visor.visible = !mannequin; priorMannequin = mannequin;
    }
    const tall = !!state.heightOffset;
    root.scale.set(tall ? 1.18 : 1, tall ? 1.48 : 1, tall ? 1.18 : 1);
    root.position.y = state.seated ? -.39 : state.noContact ? .20 : 0;
    contactShadow.position.y = (.009 - root.position.y) / root.scale.y;
    if (options.local) for (const group of [torso, ...shoulders]) group.traverse(object => { if ((object as THREE.Mesh).isMesh) object.layers.set(tall ? 1 : 0); });
    const code = state.badgeMissing ? '' : /^\d{2}$/.test(state.badgeCode || '') ? state.badgeCode! : ownBadgeCode;
    patchMat.map = badgeMap(code); badge.userData.code = code;
    // A pose depends on its state. Only a short continuous step is eased; a jump, a reset or a first frame is exact.
    const elapsed = state.time - lastTime, eased = elapsed > 0 && elapsed < .25; lastTime = state.time;
    const wanted = mannequin || state.seated ? 0 : Math.max(0, Number.isFinite(state.speed) ? state.speed : 0), usingRadio = !mannequin && (!!state.talking || !!state.radioSignal);
    pace = eased && !mannequin && !state.seated ? pace + (wanted - pace) * (1 - Math.exp(-elapsed * 10)) : wanted; if (pace < .02) pace = 0;
    const path = pathOf(state.heading), aim = pace > 0 ? path.line : 0; line = eased ? line + (aim - line) * (1 - Math.exp(-elapsed * 9)) : aim;
    stride = state.phase ?? (eased ? stride + path.way * strideRate(pace) * elapsed : state.time * path.way * strideRate(pace));
    const near = usingRadio ? 1 : 0; hold = eased ? hold + THREE.MathUtils.clamp(near - hold, -elapsed * 5, elapsed * 5) : near;
    const gait = walkPose(pace, stride, line), moving = THREE.MathUtils.clamp(pace / 1.1, 0, 1), calm = mannequin ? 0 : 1 - moving;
    const breath = calm * Math.sin(state.time * 1.55) * .0035, sway = calm * Math.sin(state.time * .52 + identity.slot * 1.7);
    torso.position.set(0, 1.16 - gait.drop + breath, 0); head.position.set(0, 1.52 - gait.drop + breath * .8, 0);
    const twist = (gait.legs[1].forward - gait.legs[0].forward) * .16 + gait.turn * .28;
    torso.rotation.set(-moving * .035 * path.way * Math.cos(line), twist, sway * .008);
    for (let index = 0; index < 2; index++) {
      const side = index ? 1 : -1, leg = gait.legs[index], swing = gait.legs[1 - index].forward;
      hips[index].position.set(side * .122 * Math.cos(gait.turn), LEG.hip - gait.drop, side * -.122 * Math.sin(gait.turn)); hips[index].rotation.set(leg.hip, gait.turn, leg.tilt, 'YZX'); knees[index].rotation.x = leg.knee;
      // The sole stays level whatever the tilt of the leg.
      ankles[index].quaternion.setFromAxisAngle(X, -leg.hip - leg.knee).multiply(unroll.setFromAxisAngle(Z, -leg.tilt)).multiply(unroll.setFromAxisAngle(X, leg.pitch));
      shoulders[index].position.set(side * ARM.x, ARM.y - gait.drop + breath * 1.3, side * -Math.sin(twist) * .258);
      shoulders[index].rotation.set(swing * 1.05 + sway * side * .012, 0, side * (.075 + calm * .01));
      elbows[index].rotation.x = mannequin ? .10 : .16 + moving * .16 + Math.max(0, swing) * .55 + THREE.MathUtils.clamp((pace - 2.3) / 1.35, 0, 1) * .75;
      hands[index].rotation.set(0, 0, 0);
    }
    head.rotation.set(mannequin ? 0 : (state.pitch || 0) * .4, state.independent ? Math.sin(state.time * .75) * .33 : 0, 0);
    // A blink is short, public and identical in every perception of that inspector.
    const blink = (state.time + identity.slot * 1.37) % 4.3; lids.morphTargetInfluences![0] = blink < .16 ? Math.sin(Math.PI * blink / .16) : 0;
    // Syllables follow the public transmission state, never the content of a voice.
    const speaks = state.talking && !mannequin ? 1 : 0; voice = eased ? voice + THREE.MathUtils.clamp(speaks - voice, -elapsed * 9, elapsed * 9) : speaks;
    sculpt.morphTargetInfluences![0] = voice * Math.max(0, .42 + .38 * Math.sin(state.time * 19) + .30 * Math.sin(state.time * 7.3 + identity.slot));
    root.updateMatrixWorld(true);
    for (const eye of eyes) {
      if (state.visorTarget && !mannequin) {
        const aim = eye.parent!.worldToLocal(state.visorTarget.clone()).sub(eye.position);
        eye.rotation.set(THREE.MathUtils.clamp(Math.atan2(aim.y, Math.hypot(aim.x, aim.z)), -.45, .45), THREE.MathUtils.clamp(Math.atan2(-aim.x, -aim.z), -1.0, 1.0), 0);
      } else eye.rotation.set(0, 0, 0);
    }
    visorMaterial.opacity = state.visorTarget ? .28 : .40;
    const radioHand = state.handsSwap ? 0 : 1;
    if (radio.parent !== hands[radioHand]) hands[radioHand].add(radio);
    radio.visible = true; radio.position.x = (radioHand ? 1 : -1) * RADIO_IN_HAND.x; radio.rotation.z = (radioHand ? -1 : 1) * Math.PI / 2;
    // The empty palm turns to the thigh; the talkie stays readable from the front.
    if (!mannequin) for (let index = 0; index < 2; index++) hands[index].rotation.y = (index ? 1 : -1) * (index === radioHand ? .80 : 1.15);
    if (hold > 0) {
      const w = hold * hold * (3 - 2 * hold), side = radioHand ? 1 : -1, target = (state.radioSignal ? shown : raised)[radioHand];
      for (const [joint, wanted] of [[shoulders[radioHand], target.shoulder], [hands[radioHand], target.hand]] as const) { resting.copy(joint.quaternion); joint.quaternion.copy(w === 1 ? wanted : resting.slerp(wanted, w)); }
      elbows[radioHand].rotation.x = mix(elbows[radioHand].rotation.x, target.elbow, w);
      if (!mannequin && usingRadio) head.rotation.z = side * -.05 * w;
    }
    if (state.independent && !mannequin) {
      shoulders[1].rotation.set(2.25, 0, -.45);
      elbows[1].rotation.x = .35;
      hands[1].rotation.z = Math.sin(state.time * 4) * .30;
      hands[1].rotation.y = 0; radio.visible = false;
    }
    if (state.seated) {
      for (let index = 0; index < 2; index++) {
        hips[index].rotation.x = Math.PI / 2; knees[index].rotation.x = -Math.PI / 2; ankles[index].rotation.set(0, 0, 0);
        shoulders[index].rotation.set(.95, 0, index ? -.10 : .10); elbows[index].rotation.x = .35;
      }
      torso.rotation.set(0, 0, 0); radio.visible = false;
    }
    gloves.forEach((glove, index) => { const grip = radio.visible && index === radioHand ? 1 : 0, press = grip * (usingRadio ? hold : 0); glove.morphTargetInfluences![0] = grip - press; glove.morphTargetInfluences![1] = press; });
    screenMaterial.emissive.set(state.radioSignal ? 0xf24338 : 0x6eab86);
    diodeMaterial.color.set(state.radioSignal ? 0xff5143 : 0x7bd19c);
    diodeMaterial.emissive.set(state.radioSignal ? 0xff2116 : 0x56c281);
    diodeMaterial.emissiveIntensity = usingRadio ? 1.6 + Math.sin(state.time * (state.radioSignal ? 10 : 5)) * .5 : .4;
    // Raycasting can run before rendering; it must see the completed articulated pose.
    root.updateMatrixWorld(true);
  }
  function dispose() {
    if (disposed) return; disposed = true;
    const geometries = new Set<THREE.BufferGeometry>();
    root.traverse(object => { const m = object as THREE.Mesh; if (m.isMesh) geometries.add(m.geometry); });
    for (const l of levels) { geometries.add(l.near); geometries.add(l.far); }
    geometries.forEach(geometry => geometry.dispose()); ownedMaterials.forEach(mat => mat.dispose()); textures.forEach(map => map.dispose());
  }
  animate({ time: 0, speed: 0 });
  function setReflectionPass(enabled: boolean) {
    badge.scale.x = enabled ? -1 : 1;
    // A nested planar render updates matrices; restore them before the main pass continues.
    badge.updateMatrixWorld(true);
  }
  return { setFarDetail, isFarDetail: () => farDetail, root, head, shoulders, elbows, hands, hips, knees, ankles, gloves, face, sculpt, radio, badge, eyes, contactShadow, animate, setReflectionPass, dispose, identity: { ...identity } };
}

export type InspectorModel = ReturnType<typeof createInspector>;
