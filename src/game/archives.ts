import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Reflector } from 'three/addons/objects/Reflector.js';
import { inspectionValues, type InspectionReading, type InspectionView } from './inspection-data';
import type { Weather } from './weather';
import { createWeatherKit, type WeatherQuality } from './weather-world';

type ReflectionFactory = (width: number, height: number, tint?: number, opacity?: number) => Reflector;
/** Light well: opening and basin share this footprint. Its rim is a fixed collision envelope. */
const WELL = { x: -2.12, z: 1.7, w: 2.0, d: 4.0, rim: .46, water: .33 };

/** Optional records depot: rolling stacks, microfilm, classification table and an open rain well. */
export function createArchivesWorld(reflection: ReflectionFactory) {
  const id = 'archives' as const, root = new THREE.Group(); root.name = 'Dépôt d’archives — puits de pluie';
  const targets: THREE.Object3D[] = [], colliders: { x: number; z: number; rx: number; rz: number }[] = [], reflectors: Reflector[] = [];
  const lights: { light: THREE.PointLight; intensity: number; color: THREE.Color }[] = [];
  const materials = new Set<THREE.Material>(), textures = new Set<THREE.Texture>();
  const kit = createWeatherKit();
  let effects = new Set<string>(), weather: Weather | null = null, disposed = false, values = inspectionValues({ phase: 'reference' }), relayCode = '0909';

  const mat = (p: THREE.MeshStandardMaterialParameters) => { const m = new THREE.MeshStandardMaterial(p); materials.add(m); return m; };
  const concrete = mat({ color: 0x7c8079, roughness: .92 }), pale = mat({ color: 0x9aa096, roughness: .88 }), floor = mat({ color: 0x465049, roughness: .42 });
  const steel = mat({ color: 0x76868a, metalness: .75, roughness: .36 }), green = mat({ color: 0x3c5a4e, metalness: .25, roughness: .52, side: THREE.DoubleSide }), dark = mat({ color: 0x172020, roughness: .7 });
  const brass = mat({ color: 0xa88e55, metalness: .7, roughness: .38 }), paper = mat({ color: 0xc9c1a0, roughness: .95 }), paint = mat({ color: 0xb7a55f, roughness: .8 });
  const files = [0x8f7a55, 0x6f6a58, 0x9c8f70, 0x5d6b63].map(color => mat({ color, roughness: .93 }));
  const glow = mat({ color: 0xf0dcb0, emissive: 0xffd9a0, emissiveIntensity: 1.6 });
  const invisible = new THREE.MeshBasicMaterial({ visible: false }); materials.add(invisible);

  function part(geometry: THREE.BufferGeometry, material: THREE.Material, parent: THREE.Object3D = root) {
    const mesh = new THREE.Mesh(geometry, material); mesh.castShadow = mesh.receiveShadow = true; parent.add(mesh); return mesh;
  }
  function box(w: number, h: number, d: number, x: number, y: number, z: number, material: THREE.Material = concrete, parent: THREE.Object3D = root) {
    const mesh = part(new THREE.BoxGeometry(w, h, d), material, parent); mesh.position.set(x, y, z); return mesh;
  }
  function rod(r: number, length: number, x: number, y: number, z: number, axis: 'x' | 'y' | 'z', material: THREE.Material = steel, parent: THREE.Object3D = root, segments = 14) {
    const mesh = part(new THREE.CylinderGeometry(r, r, length, segments), material, parent); mesh.position.set(x, y, z);
    if (axis === 'x') mesh.rotation.z = Math.PI / 2; if (axis === 'z') mesh.rotation.x = Math.PI / 2; return mesh;
  }
  function group(name: string, x = 0, y = 0, z = 0, yaw = 0, parent: THREE.Object3D = root) { const g = new THREE.Group(); g.name = name; g.position.set(x, y, z); g.rotation.y = yaw; parent.add(g); return g; }
  function tag(object: THREE.Object3D, target: string, label: string) { object.userData.inspect = { id: target, label }; targets.push(object); return object; }
  function obstacle(x: number, z: number, rx: number, rz: number) { colliders.push({ x, z, rx, rz }); }
  function lamp(x: number, y: number, z: number, intensity: number, color: number, distance = 9) {
    const light = new THREE.PointLight(color, intensity, distance, 2); light.position.set(x, y, z); root.add(light); lights.push({ light, intensity, color: light.color.clone() });
  }
  function label(lines: string[], background: string, ink: string) {
    const canvas = document.createElement('canvas'); canvas.width = 768; canvas.height = Math.max(192, lines.length * 96);
    const ctx = canvas.getContext('2d')!; ctx.fillStyle = background; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = ink; ctx.lineWidth = 5; ctx.strokeRect(16, 16, canvas.width - 32, canvas.height - 32);
    ctx.fillStyle = ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    lines.forEach((line, i) => { ctx.font = `${line.length > 28 ? 34 : line.length > 18 ? 44 : 60}px monospace`; ctx.fillText(line, canvas.width / 2, (i + .5) * (canvas.height - 40) / lines.length + 20); });
    const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4; textures.add(map); return map;
  }
  /** A display keeps one texture and replaces it only when its public text changes. */
  function display(w: number, h: number, x: number, y: number, z: number, lines: string[], parent: THREE.Object3D = root, emissive = .15, background = '#152c29', ink = '#d6d3ab') {
    const material = mat({ map: null, emissive: 0xffffff, emissiveIntensity: emissive, roughness: .75 }), mesh = part(new THREE.PlaneGeometry(w, h), material, parent);
    mesh.castShadow = false; mesh.position.set(x, y, z); let key = '';
    const show = (next: string[]) => {
      if (next.join('\n') === key) return; key = next.join('\n');
      const old = material.map; material.map = material.emissiveMap = label(next, background, ink); material.needsUpdate = true;
      if (old) { textures.delete(old); old.dispose(); }
    };
    show(lines); return { show };
  }
  const wallGroup = (side: number, z: number, name: string) => group(name, side * 3.62, 0, z, -side * Math.PI / 2);

  // Shell. The ceiling has a real opening over the well.
  box(7.65, .2, 28.4, 0, -.1, -2, floor);
  for (const side of [-1, 1]) { box(.2, 3.7, 28.4, side * 3.82, 1.8, -2); box(.05, 1.15, 28.2, side * 3.70, .575, -2, green); box(.07, .05, 28.2, side * 3.69, 1.17, -2, steel); }
  for (const z of [-16, 12.1]) box(7.65, 3.7, .2, 0, 1.8, z);
  const x0 = WELL.x - WELL.w / 2, x1 = WELL.x + WELL.w / 2, z0 = WELL.z - WELL.d / 2, z1 = WELL.z + WELL.d / 2;
  box(3.8 - x1, .16, 28.4, (3.8 + x1) / 2, 3.54, -2, pale); box(x0 + 3.8, .16, 28.4, (x0 - 3.8) / 2, 3.54, -2, pale);
  box(WELL.w, .16, 12.2 - z1, WELL.x, 3.54, (12.2 + z1) / 2, pale); box(WELL.w, .16, z0 + 16.2, WELL.x, 3.54, (z0 - 16.2) / 2, pale);
  const shaft = 3.4;
  for (const [x, w, z, d] of [[x0 - .08, .16, WELL.z, WELL.d + .3], [x1 + .08, .16, WELL.z, WELL.d + .3], [WELL.x, WELL.w, z0 - .08, .16], [WELL.x, WELL.w, z1 + .08, .16]] as const) box(w, shaft, d, x, 3.46 + shaft / 2, z);
  for (let y = 4.1; y < 6.6; y += .62) for (const x of [x0 + .01, x1 - .01]) box(.02, .025, WELL.d, x, y, WELL.z, dark);
  for (let z = -14.4; z < 12; z += 3.3) {
    if (z < z0 - .3 || z > z1 + .3) box(7.5, .24, .26, 0, 3.36, z);
    for (const side of [-1, 1]) box(.24, 3.45, .34, side * 3.62, 1.72, z);
  }
  for (const [x, r] of [[3.35, .055], [3.18, .035], [3.05, .035]]) rod(r, 28, x, 3.12, -2, 'z', x > 3.3 ? green : steel);
  for (const x of [-.92, .92]) box(.05, .006, 25.5, x, .004, -2, paint);
  for (let z = -15; z < 12; z += 2.2) box(7.3, .004, .012, 0, .003, z, dark);
  tag(box(7.1, .01, 27.6, 0, .02, -2, invisible), 'floor', 'Sol du dépôt');
  tag(box(7.1, .02, 27.6, 0, 3.40, -2, invisible), 'ceiling', 'Plafond du dépôt');
  for (const z of [9.4, 5.2, -3.6, -8.2, -12.4]) {
    const shade = part(new THREE.CylinderGeometry(.07, .30, .20, 28, 1, true), green); shade.position.set(.15, 2.86, z);
    const bulb = part(new THREE.SphereGeometry(.085, 18, 12), glow); bulb.position.set(.15, 2.78, z); bulb.castShadow = false;
    rod(.012, .62, .15, 3.24, z, 'y', dark); lamp(.15, 2.62, z, 15, 0xffd6a0);
  }

  // Rain well: sky, falling rain, basin and guard rail stay in place for everyone.
  const well = group('Puits de pluie', WELL.x, 0, WELL.z);
  const pane = kit.skyPane(WELL.w, WELL.d); pane.position.y = 6.75; well.add(pane);
  for (const [w, d, x, z] of [[.14, WELL.d + .28, -WELL.w / 2 - .07, 0], [.14, WELL.d + .28, WELL.w / 2 + .07, 0], [WELL.w, .14, 0, -WELL.d / 2 - .07], [WELL.w, .14, 0, WELL.d / 2 + .07]] as const) {
    box(w, WELL.rim, d, x, WELL.rim / 2, z, pale, well); box(w + .05, .045, d + .05, x, WELL.rim + .02, z, dark, well);
  }
  const lampPosition = new THREE.Vector3(1.9, 2.5, -1.9), basin = kit.basin(WELL.w, WELL.d, lampPosition); basin.position.y = WELL.water; well.add(basin);
  const basinUniforms = (basin.material as THREE.ShaderMaterial).uniforms;
  const rain = kit.rain(420, [WELL.w - .15, 6.3, WELL.d - .15], 7.5, 2.6); rain.position.y = WELL.water + 3.15; well.add(rain);
  for (const z of [-WELL.d / 2, 0, WELL.d / 2]) rod(.018, .56, WELL.w / 2 + .07, WELL.rim + .30, z, 'y', steel, well);
  for (const y of [.74, 1.02]) rod(.022, WELL.d + .1, WELL.w / 2 + .07, y, 0, 'z', steel, well);
  const gauge = group('Repère du puits', WELL.w / 2 + .15, .24, -1.1, Math.PI / 2, well); display(.66, .22, 0, 0, .012, ['PUITS · REPÈRE 09'], gauge, .10, '#d0c79c', '#24382f');
  tag(well, 'rain-well', 'Puits de pluie — niveau du bassin'); obstacle(WELL.x, WELL.z, WELL.w / 2 + .15, WELL.d / 2 + .15);
  lamp(WELL.x, 4.3, WELL.z, 17, 0x9fc0d2, 8);

  // Rolling stacks. Positions never change: none of the archive clues relies on hidden movement.
  let serial = 0;
  function stack(side: number, z: number) {
    const g = group('Rayonnage mobile ' + ++serial, side * 2.62, 0, z), width = 1.72, height = 2.62, depth = .66, inner = -side * (width / 2 + .035);
    box(width, .12, depth, 0, .10, 0, dark, g); box(width, .05, depth, 0, height, 0, green, g);
    for (const x of [-width / 2, width / 2]) box(.05, height, depth, x, height / 2, 0, green, g);
    box(width, height - .2, .02, 0, height / 2, 0, dark, g);
    for (let level = 0; level < 5; level++) {
      const y = .22 + level * .48; box(width, .025, depth, 0, y, 0, steel, g);
      for (const face of [-1, 1]) for (let x = -width / 2 + .06; x < width / 2 - .10;) {
        const n = Math.sin(serial * 91.7 + level * 37.1 + face * 11.3 + x * 53.9) * 43758.5, r = n - Math.floor(n), w = .075 + r * .10, h = .27 + (r * 7 % 1) * .11;
        if (r > .10) { box(w - .008, h, .27, x + w / 2, y + .015 + h / 2, face * .175, files[Math.floor(r * 40) % 4], g); if (r > .45) box(w * .6, .07, .004, x + w / 2, y + h * .66, face * .313, paper, g); }
        x += w;
      }
    }
    // Hand wheel and row number face the aisle.
    const end = group('Volant', inner, 1.16, 0, -side * Math.PI / 2, g), wheel = part(new THREE.TorusGeometry(.19, .016, 10, 40), brass, end); wheel.position.z = .09;
    for (let i = 0; i < 3; i++) { const spoke = rod(.009, .37, 0, 0, .09, 'y', brass, end, 8); spoke.rotation.z = i * Math.PI / 3; }
    rod(.035, .11, 0, 0, .05, 'z', steel, end); display(.42, .20, 0, .74, .012, ['RAYON 09-' + 'ABCDEFGH'[serial - 1]], end, .10, '#cbc39c', '#243a31');
    obstacle(side * 2.62, z, .90, .37);
  }
  for (const z of [-3.1, -4.6, -6.1, -7.6]) stack(-1, z);
  for (const z of [.4, -1.1, -2.6]) stack(1, z);
  for (const side of [-1, 1]) for (const x of [2.05, 3.15]) box(.05, .012, side < 0 ? 6.1 : 4.3, side * x, .008, side < 0 ? -5.35 : -1.1, steel);

  // Microfilm M9: the date is a normal value to compare in the same passage.
  const reader = group('Lecteur de microfilms', -2.72, 0, 6.45, Math.PI / 2);
  box(1.30, .06, .78, 0, .76, 0, pale, reader); for (const x of [-.58, .58]) for (const z of [-.32, .32]) box(.05, .74, .05, x, .37, z, steel, reader);
  box(.86, .74, .42, 0, 1.17, -.12, green, reader); box(.90, .06, .62, 0, 1.56, -.02, dark, reader); box(.76, .58, .03, 0, 1.20, .10, dark, reader);
  const film = display(.68, .48, 0, 1.20, .118, ['RELEVÉ 09', values.edition], reader, .85, '#20342f', '#cfe3bd');
  for (const x of [-.53, .53]) { const reel = part(new THREE.TorusGeometry(.13, .022, 10, 36), steel, reader); reel.position.set(x, .97, .02); rod(.12, .035, x, .97, .02, 'z', dark, reader, 28); }
  tag(reader, 'newspaper', 'Microfilm M9 — date du relevé'); obstacle(-2.86, 6.45, .52, .74);

  // Classification table C9: one stamped sheet.
  const table = group('Table de classement', 2.62, 0, -6.4, -Math.PI / 2);
  box(1.95, .07, .98, 0, .80, 0, pale, table); for (const x of [-.88, .88]) for (const z of [-.40, .40]) box(.06, .77, .06, x, .385, z, green, table);
  for (let i = 0; i < 3; i++) for (let k = 0; k < 3 + i; k++) box(.30, .028, .40, -.72 + i * .10, .85 + k * .030, -.22 + i * .02, files[(i + k) % 4], table);
  const sheet = group('Fiche tamponnée', .20, .98, .02, 0, table); sheet.rotation.x = -.62; box(.86, .60, .02, 0, 0, -.015, dark, sheet);
  const stamp = display(.80, .54, 0, 0, .002, ['DOSSIER 09', values.stamp], sheet, .16, '#d5cca8', '#5b2b22');
  rod(.045, .10, .78, .89, .22, 'y', brass, table); rod(.028, .10, .78, .98, .22, 'y', dark, table);
  tag(table, 'document', 'Table C9 — tampon du dossier'); obstacle(2.68, -6.4, .56, 1.05);

  // Two contradictory statements are the documented reference, not a clue.
  const board = wallGroup(1, -9.6, 'Feuilles contradictoires'); box(1.62, 1.02, .05, 0, 1.78, .03, dark, board);
  display(.74, .84, -.39, 1.78, .060, ['TÉMOIN A', '03:09', 'TABLEAU VIDE', 'SIGNÉ'], board, .10, '#d5cda9', '#29392f');
  display(.74, .84, .39, 1.78, .060, ['TÉMOIN B', '03:09', 'UN PAYSAGE', 'SIGNÉ'], board, .10, '#cdc7ac', '#29392f');
  tag(board, 'regulations', 'Feuilles A et B — deux témoignages conservés');

  // Functions shared by every location keep their usual places.
  const door = group('Sas', 0, 0, -15.78); box(2.10, 2.92, .16, 0, 1.46, 0, steel, door);
  for (const side of [-1, 1]) { box(.96, 2.76, .08, side * .5, 1.38, .12, green, door); box(.06, .46, .08, side * .15, 1.12, .20, brass, door); }
  const exitSign = display(1.42, .34, 0, 3.12, .10, ['SORTIE 09'], door, 1.1, '#153a34'); tag(door, 'exit', 'Sas de diagnostic');
  const terminal = group('Terminal', 0, 0, -12.9); box(.64, .08, .52, 0, .04, 0, steel, terminal); box(.14, .95, .14, 0, .53, 0, green, terminal);
  const head = group('Tête du terminal', 0, 1.08, .03, 0, terminal); head.rotation.x = -.4; box(.74, .46, .05, 0, 0, 0, dark, head); display(.66, .36, 0, 0, .029, ['PROTOCOLE 09', 'DIAGNOSTIC'], head, .65);
  tag(terminal, 'exit', 'Terminal de diagnostic'); obstacle(0, -12.9, .42, .32);
  const relay = group('Relais', 2.72, 1.36, 7.72); relay.rotation.x = -.14; box(.66, .43, .07, 0, 0, 0, dark, relay); rod(.03, 1.2, 2.72, .60, 7.70, 'y');
  const relayScreen = display(.58, .35, 0, 0, .040, ['RELAIS', '0909'], relay, .7); tag(relay, 'radio', 'Relais du dépôt — comparez le code');
  const mirrorFrame = wallGroup(1, 3.75, 'Miroir'); box(1.33, 2.65, .09, 0, 1.65, .035, steel, mirrorFrame);
  const mirror = reflection(1.18, 2.50, 0x8a9890, 1); mirror.position.set(0, 1.65, .09); mirrorFrame.add(mirror); reflectors.push(mirror); tag(mirrorFrame, 'mirror', 'Miroir de contrôle du dépôt');
  const officeFrame = wallGroup(-1, -11.3, 'Guichet'); box(2.24, 2.0, .10, 0, 2.03, .02, dark, officeFrame);
  const glass = reflection(2.12, 1.84, 0x74877f, 1); glass.position.set(0, 2.03, .10); officeFrame.add(glass); reflectors.push(glass); tag(officeFrame, 'window', 'Guichet vitré, sans personne');

  // One draw per material inside each inspectable root.
  const groups: THREE.Group[] = []; root.traverse(o => { if ((o as THREE.Group).isGroup) groups.push(o as THREE.Group); });
  for (const g of groups) {
    const batches = new Map<THREE.Material, THREE.Mesh[]>();
    for (const child of g.children) {
      const m = child as THREE.Mesh; if (!m.isMesh || (m as Reflector).isReflector || m.userData.inspect || Array.isArray(m.material) || (m.material as THREE.ShaderMaterial).isShaderMaterial) continue;
      batches.set(m.material, [...(batches.get(m.material) ?? []), m]);
    }
    for (const [material, meshes] of batches) if (meshes.length > 2) {
      const copies = meshes.map(m => { m.updateMatrix(); return m.geometry.clone().applyMatrix4(m.matrix); }), merged = mergeGeometries(copies); copies.forEach(c => c.dispose());
      if (merged) { meshes.forEach(m => { g.remove(m); m.geometry.dispose(); }); part(merged, material, g); }
    }
  }

  function setView(next: Set<string>, code = '0909', view: InspectionView = { phase: 'reference' }) {
    if (disposed) return; effects = new Set(next);
    values = inspectionValues({ ...view, effects: [...effects] });
    film.show(['RELEVÉ 09', values.edition]); stamp.show(['DOSSIER 09', values.stamp]); relayCode = /^\d{4}$/.test(code) ? code : '0909'; relayScreen.show(['RELAIS', relayCode]);
    exitSign.show(effects.has('exit_false') ? ['AUCUNE SORTIE'] : ['SORTIE 09']);
    const black = effects.has('blackout'), red = effects.has('red_light');
    for (const item of lights) { item.light.intensity = item.intensity * (black ? .015 : 1); item.light.color.copy(item.color); if (red) item.light.color.set(0xe92c1e); }
    glow.emissive.set(red ? 0xf72c1f : 0xffd9a0); glow.emissiveIntensity = black ? .015 : 1.6;
    basinUniforms.uTint.value.set(red ? 0xff5a48 : 0xffffff); basinUniforms.uLampPower.value = black ? .06 : 1;
  }
  function getReading(target?: { id: string; label: string } | null): InspectionReading | null {
    if (disposed || !target) return null;
    const reading = (title: string, ...lines: string[]) => ({ title, location: target.label, lines });
    if (target.id === 'newspaper') return reading('Microfilm M9', 'RELEVÉ 09', values.edition);
    if (target.id === 'document') return reading('Dossier de classement', 'DOSSIER 09', values.stamp);
    if (target.id === 'regulations') return reading('Témoignages conservés', 'A · 03:09 · TABLEAU VIDE · SIGNÉ', 'B · 03:09 · UN PAYSAGE · SIGNÉ', 'Les deux feuilles font partie de la référence.');
    if (target.label.startsWith('Puits')) return reading('Puits de pluie', 'EAU AU REPÈRE 09', 'BASSIN VIDE DE TOUT OBJET', ...(weather ? ['MÉTÉO DU PASSAGE, COMMUNE À L’ÉQUIPE : ' + weather.label] : []));
    if (target.id === 'radio' && target.label.startsWith('Relais')) return reading('Relais du dépôt', 'RELAIS', relayCode);
    return null;
  }
  function dispose() {
    if (disposed) return; disposed = true; kit.dispose();
    const geometries = new Set<THREE.BufferGeometry>();
    root.traverse(o => { const m = o as THREE.Mesh; if (m.geometry) geometries.add(m.geometry); if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach(v => materials.add(v)); });
    geometries.forEach(g => g.dispose()); materials.forEach(m => m.dispose()); textures.forEach(t => t.dispose()); reflectors.forEach(r => r.getRenderTarget().dispose());
  }
  setView(new Set());
  return {
    id, root, targets, colliders, reflectors, lights, setView, getReading, dispose,
    setWeather(next: Weather | null, reduceMotion = false) { if (!disposed) { weather = next; kit.setWeather(next, reduceMotion); } },
    setQuality: (q: WeatherQuality) => kit.setQuality(q),
    update(time: number) { if (!disposed) kit.update(time); },
  };
}
