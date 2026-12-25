import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { headingOf, pathOf, strideRate } from './inspector-anatomy';
import { createCorridorStretch, type ShellPart } from './corridor-stretch';
import { createInspector, type InspectorIdentity, type InspectorModel, type InspectorAnimation } from './avatar';
import { createLocation, reflectiveGlass, type LocationWorld } from './locations';
import { createInspectionProps, INSPECTION_EFFECTS, type InspectionMember } from './inspection-props';
import { CABIN_EFFECTS } from './cabin';
import { createObservationWorld } from './observation-world';
import { OBSERVATION_EFFECTS, type StarMask } from './observation-state';
import { isLevelId, type LevelId } from './levels';
import { missionNote } from './mission-records';
import { weatherFor, type Weather } from './weather';
import { createRelief } from './material-relief';
import { createPostFx } from './post-fx';
import { createPresenceModel } from './presence-model';
import type { PublicPresence } from './presence';
import { createWeatherKit } from './weather-world';
import { createAcousticState, ACOUSTIC_EFFECTS } from './acoustic-state';
import { createSpokenWorld } from './spoken-world';
import { SPOKEN_EFFECTS } from './spoken-state';
import { createTemporalWorld } from './temporal-world';
import { createShadowWorld } from './shadow-world';
import { createFootstepState } from './footstep-state';
import { TEMPORAL_EFFECTS, PROP_ANCHORS, isPropTarget, type PropEvent } from './temporal-state';

/** Original procedural environment. No downloaded models or textures are required. */
export type SceneInput = { forward: number; strafe: number; lookX?: number; lookY?: number; sprint?: boolean };
export type ScenePose = { x: number; y: number; z: number; yaw: number; pitch: number };
type InspectorTarget = { kind: 'self' | 'peer' | 'double'; id: string };
type SceneTarget = { id: string; label: string; inspector?: InspectorTarget };
export type PersonalView = { effects?: string[]; variant?: number; phase?: string; loop?: number; relayCode?: string; levelId?: LevelId; arrowDirection?: 'left' | 'right'; syncTime?: string; starMask?: StarMask; knockCount?: 0 | 3 | 4; contextKey?: string };
export const SCENE_EFFECTS = [
  'observatory_earth', 'clock_reverse', 'clock_missing', 'clock_stop_gaze', 'portrait_eyes', 'coat_without_body', 'fire_extinguisher_full', 'portrait_empty', 'door_number', 'door_open',
  'plant_dead', 'plant_tall', 'trolley_missing', 'red_light', 'blackout', 'shadow_figure',
  'ceiling_eyes', 'floor_trail', 'exit_false', 'chair_float', 'mirror_stranger', 'phone_float',
  'hall_stretch', 'window_watcher', 'wall_message', 'corridor_fog', 'carpet_wrong_weave', 'duplicate_chair', 'blood_handprint', 'missing_reflection', 'relay_mismatch',
  'reflection_delay', 'reflection_absent', 'reflection_independent', 'avatar_mannequin', 'avatar_double', 'avatar_shadow', 'radio_signal',
  'metro_train', 'metro_destination', 'metro_signal', 'metro_tracks', 'clinic_bed', 'clinic_monitor', 'clinic_curtain', 'clinic_wheelchair',
  'ceiling_lower', 'wall_pulse', 'luggage_breath', 'curtain_breath', 'clinic_bed_count', 'metro_shadow_train', 'paired_arrow', 'paired_clock',
  'avatar_badge_missing', 'avatar_height_offset', 'avatar_hands_swap', 'avatar_visor_watch', 'avatar_no_contact',
  'reflection_seated', 'reflection_badge_code', 'metro_timetable_loop', 'metro_route_poster', 'metro_platform_count', 'metro_tunnel_daylight',
  'clinic_tag_echo', 'clinic_shadow_bed', 'clinic_iv_reverse', ...INSPECTION_EFFECTS,
  'mirror_extra_door', 'reflection_no_team', 'root_under_door', 'water_up_wall', 'extra_door', 'exit_breath', ...CABIN_EFFECTS, ...OBSERVATION_EFFECTS, ...ACOUSTIC_EFFECTS, ...SPOKEN_EFFECTS, ...TEMPORAL_EFFECTS, 'footsteps_unowned', 'shadow_points',
] as const;

export function createScene(canvas: HTMLCanvasElement, opts: {
  onInteract?: (target: string) => void; onReady?: () => void;
  onGraphicsState?: (state: 'lost' | 'restored' | 'failed') => void;
} = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  // One counter epoch covers the main view AND nested planar reflections.
  renderer.info.autoReset = false;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.35;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x0b1719, 1);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b1719);
  scene.fog = new THREE.FogExp2(0x142326, .013);
  function bakeEnvironment() {
    const generator = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    try { return generator.fromScene(room, .04); }
    finally { room.dispose(); generator.dispose(); }
  }
  let environmentTarget = bakeEnvironment();
  scene.environment = environmentTarget.texture; scene.environmentIntensity = .28;
  const relief = createRelief(), postFx = createPostFx(renderer);
  const camera = new THREE.PerspectiveCamera(65, 1, .06, 65);
  camera.rotation.order = 'YXZ';
  const world = new THREE.Group();
  world.name = 'Saint-Clair — hôtel';
  scene.add(world);
  const hotelLights = new THREE.Group(); hotelLights.name = 'Éclairage Saint-Clair'; scene.add(hotelLights);
  const commonWorld = new THREE.Group(); commonWorld.name = 'Effets communs aux quatre lieux'; scene.add(commonWorld);
  let levelId: LevelId = 'hotel';
  const extraWorlds: Partial<Record<Exclude<LevelId, 'hotel'>, LocationWorld>> = {};
  const textures: THREE.Texture[] = [];
  const targets: THREE.Object3D[] = [];
  const lightSources: { light: THREE.PointLight | THREE.SpotLight; base: number; color: THREE.Color }[] = [];
  const lightPanels: THREE.Mesh[] = [];
  const anomalyRoots = new Map<string, THREE.Object3D>();
  const occluders: { x: number; z: number; rx: number; rz: number }[] = [];
  const pose: ScenePose = { x: 0, y: 1.67, z: 9, yaw: 0, pitch: 0 };
  let input: SceneInput = { forward: 0, strafe: 0 };
  let active = false;
  let cameraInvertY = false;
  let cameraReduceMotion = false;
  let weather: Weather | null = null;
  let observationActive = true;
  const acoustics = createAcousticState();
  const footsteps = createFootstepState();
  let sharedMotion = false, motionSnapshotAge = 0, lastMotionServerTime = -1;
  let motionContextKey = "";
  let lastMotionReceipt = performance.now();
  let motionPeers: {id:string;pose:{x:number;z:number;yaw?:number};connected:boolean}[] = [];
  let alive = true;
  let elapsed = 0;
  let quality: 'low' | 'medium' | 'high' = 'high';
  let effects = new Set<string>();
  let phase = 'menu';
  let loop = 0;
  let currentWidth = 0;
  let currentHeight = 0;
  let flashlightOn = false;
  let frame = 0;
  let target: SceneTarget | null = null;
  let shaderCompiled = false;
  let disposed = false;
  let graphicsAvailable = true;
  let relayCode = '0909';
  let arrowDirection: 'left' | 'right' = 'right';
  let syncTime = '03:09';
  let environmentKey = '';
  let environmentStarted = 0;
  let talking = false;
  let selfIdentity: InspectorIdentity = { id: 'local', name: 'Inspecteur', slot: 0 };
  let inspectionRoster: InspectionMember[] | null = null;
  let selfAvatar = createInspector(selfIdentity, { local: true });
  let reflectionAvatar = createInspector(selfIdentity, { reflectionOnly: true, nameplate: false });
  let doubleAvatar = createInspector(selfIdentity, { nameplate: false });
  scene.add(selfAvatar.root, reflectionAvatar.root, doubleAvatar.root);
  reflectionAvatar.root.visible = false; doubleAvatar.root.visible = false;
  const poseHistory: { time: number; pose: ScenePose; speed: number; heading: number; phase: number; talking: boolean }[] = [];
  let selfPhase = 0;
  const raycaster = new THREE.Raycaster();
  raycaster.params.Line.threshold = .025;
  const center = new THREE.Vector2(0, 0);
  const vector = new THREE.Vector3();
  const peerGroup = new THREE.Group();
  peerGroup.name = 'Connected inspectors';
  scene.add(peerGroup);
  const peers = new Map<string, { group: THREE.Group; model: InspectorModel; target: ScenePose; name: string; talking: boolean; slot: number; outfit: number }>();

  // Textures are procedural and deterministic: a reference passage never changes by accident.
  function seeded(seed = 8941) {
    return () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  }
  function texture(draw: (ctx: CanvasRenderingContext2D, size: number) => void, size = 512) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d')!;
    draw(ctx, size);
    const result = new THREE.CanvasTexture(c);
    result.colorSpace = THREE.SRGBColorSpace;
    result.anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 8);
    textures.push(result);
    return result;
  }
  function labelTexture(text: string, color = '#e8d6ac', background = '#153031', size = 256) {
    return texture((ctx, s) => {
      ctx.fillStyle = background; ctx.fillRect(0, 0, s, s);
      ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `500 ${Math.floor(s * (text.length > 10 ? .084 : text.length > 5 ? .13 : .28))}px sans-serif`;
      const lines = text.split('\n');
      lines.forEach((line, i) => ctx.fillText(line, s / 2, s / 2 + (i - (lines.length - 1) / 2) * s * .18));
    }, size);
  }
  function relayTexture(code: string) {
    return texture((ctx, s) => {
      ctx.fillStyle = '#102520'; ctx.fillRect(0, 0, s, s);
      ctx.strokeStyle = '#41695a'; ctx.lineWidth = 2; ctx.strokeRect(s * .05, s * .08, s * .90, s * .84);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#8cae9d';
      ctx.font = `500 ${s * .085}px monospace`; ctx.fillText('RELAIS', s / 2, s * .28);
      ctx.fillStyle = '#d4f6d9'; ctx.font = `500 ${s * .29}px monospace`; ctx.fillText(code, s / 2, s * .61);
    }, 512);
  }
  const woodMap = texture((ctx, s) => {
    ctx.fillStyle = '#413026'; ctx.fillRect(0, 0, s, s);
    const rand = seeded(42);
    for (let i = 0; i < 1200; i++) {
      const x = rand() * s;
      ctx.strokeStyle = `rgba(${rand() > .5 ? '138,105,72' : '13,9,7'},${.02 + rand() * .12})`;
      ctx.lineWidth = .5 + rand() * 2.5;
      ctx.beginPath(); ctx.moveTo(x, 0);
      for (let y = 0; y <= s; y += 8) ctx.lineTo(x + Math.sin(y * .017 + x) * 4, y);
      ctx.stroke();
    }
  });
  woodMap.wrapS = woodMap.wrapT = THREE.RepeatWrapping;
  const stoneMap = texture((ctx, s) => {
    const rand = seeded(99);
    ctx.fillStyle = '#938b76'; ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 12000; i++) {
      const value = Math.floor(60 + rand() * 130);
      ctx.fillStyle = `rgba(${value},${value},${value},.045)`;
      ctx.fillRect(rand() * s, rand() * s, 1 + rand() * 3, 1 + rand() * 3);
    }
    for (let i = 0; i < 22; i++) {
      ctx.strokeStyle = 'rgba(32,40,37,.04)'; ctx.lineWidth = rand() * 4 + 1;
      ctx.beginPath(); let x = rand() * s; ctx.moveTo(x, 0);
      for (let y = 0; y < s; y += 15) { x += rand() * 35 - 17.5; ctx.lineTo(x, y); }
      ctx.stroke();
    }
  });
  stoneMap.wrapS = stoneMap.wrapT = THREE.RepeatWrapping;
  stoneMap.repeat.set(2, 2);
  const floorMap = texture((ctx, s) => {
    const rand = seeded(23);
    ctx.fillStyle = '#192628'; ctx.fillRect(0, 0, s, s);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const q = 35 + rand() * 17;
      ctx.fillStyle = `rgb(${q},${q + 11},${q + 9})`;
      ctx.fillRect(x * s / 4 + 1, y * s / 4 + 1, s / 4 - 2, s / 4 - 2);
      ctx.strokeStyle = 'rgba(218,200,165,.12)';
      ctx.strokeRect(x * s / 4 + 1, y * s / 4 + 1, s / 4 - 2, s / 4 - 2);
    }
    for (let i = 0; i < 6000; i++) {
      ctx.fillStyle = `rgba(210,210,190,${rand() * .045})`;
      ctx.fillRect(rand() * s, rand() * s, 2, 1);
    }
  });
  floorMap.wrapS = floorMap.wrapT = THREE.RepeatWrapping; floorMap.repeat.set(2, 7);
  const rugMap = texture((ctx, s) => {
    const rand = seeded(31);
    ctx.fillStyle = '#343f37'; ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#8b8060'; ctx.fillRect(8, 0, 15, s); ctx.fillRect(s - 23, 0, 15, s);
    ctx.fillStyle = '#171f1c'; ctx.fillRect(28, 0, 4, s); ctx.fillRect(s - 32, 0, 4, s);
    ctx.strokeStyle = 'rgba(163,149,100,.24)'; ctx.lineWidth = 1.5;
    for (let y = -40; y < s + 40; y += 64) for (let x = 64; x < s - 40; x += 64) {
      ctx.beginPath(); ctx.moveTo(x, y - 24); ctx.lineTo(x + 16, y); ctx.lineTo(x, y + 24); ctx.lineTo(x - 16, y); ctx.closePath(); ctx.stroke();
    }
    for (let i = 0; i < 11000; i++) { ctx.fillStyle = `rgba(${rand() > .5 ? '210,210,190' : '0,0,0'},.075)`; ctx.fillRect(rand() * s, rand() * s, 1, 3); }
  });
  rugMap.wrapT = THREE.RepeatWrapping; rugMap.repeat.set(1, 8);
  const mats = {
    wall: new THREE.MeshStandardMaterial({ color: 0xc9be9e, map: stoneMap, roughness: .94 }),
    stone: new THREE.MeshStandardMaterial({ color: 0xa6a390, map: stoneMap, roughness: .66 }),
    floor: new THREE.MeshStandardMaterial({ color: 0xffffff, map: floorMap, roughness: .25, metalness: .12 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x9e7955, map: woodMap, roughness: .42 }),
    woodDark: new THREE.MeshStandardMaterial({ color: 0x4b3328, map: woodMap, roughness: .48 }),
    brass: new THREE.MeshStandardMaterial({ color: 0xb99b5f, roughness: .28, metalness: .84 }),
    black: new THREE.MeshStandardMaterial({ color: 0x070e0e, roughness: .57 }),
    darkMetal: new THREE.MeshStandardMaterial({ color: 0x1c2927, metalness: .85, roughness: .33 }),
    fabric: new THREE.MeshStandardMaterial({ color: 0x665a37, roughness: .98 }),
    redFabric: new THREE.MeshStandardMaterial({ color: 0x523b2d, roughness: .94 }),
    cream: new THREE.MeshStandardMaterial({ color: 0xc2b89a, roughness: .8 }),
    porcelain: new THREE.MeshStandardMaterial({ color: 0xa0b7ae, roughness: .23 }),
    glow: new THREE.MeshStandardMaterial({ color: 0xffe3a8, emissive: 0xffc878, emissiveIntensity: 2 }),
    tealGlow: new THREE.MeshStandardMaterial({ color: 0x8ab5ae, emissive: 0x4d9ca2, emissiveIntensity: .9 }),
  };
  function mesh(geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], parent: THREE.Object3D = world) {
    const m = new THREE.Mesh(geometry, material); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
  }
  function box(w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material = mats.wood, parent: THREE.Object3D = world, bevel = 0) {
    const g = bevel > 0 ? new RoundedBoxGeometry(w, h, d, 3, Math.min(bevel, w / 3, h / 3, d / 3)) : new THREE.BoxGeometry(w, h, d);
    const m = mesh(g, mat, parent); m.position.set(x, y, z); return m;
  }
  function cylinder(radius: number, height: number, x: number, y: number, z: number, mat: THREE.Material, parent: THREE.Object3D = world, top = radius, segments = 48) {
    const m = mesh(new THREE.CylinderGeometry(top, radius, height, segments, 2), mat, parent); m.position.set(x, y, z); return m;
  }
  function sphere(r: number, x: number, y: number, z: number, mat: THREE.Material, parent: THREE.Object3D = world, segments = 32) {
    const m = mesh(new THREE.SphereGeometry(r, segments, Math.max(12, segments / 2)), mat, parent); m.position.set(x, y, z); return m;
  }
  function tag(object: THREE.Object3D, id: string, label: string, inspector?: InspectorTarget) {
    object.userData.inspect = { id, label, ...(inspector ? { inspector } : {}) }; targets.push(object); return object;
  }
  function panel(w: number, h: number, x: number, y: number, z: number, map: THREE.Texture, parent: THREE.Object3D = world, emissive = 0) {
    const mat = new THREE.MeshStandardMaterial({ map, roughness: .68, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: emissive });
    const m = mesh(new THREE.PlaneGeometry(w, h), mat, parent); m.position.set(x, y, z); return m;
  }
  function anomaly(key: string, object: THREE.Object3D) { object.visible = false; anomalyRoots.set(key, object); return object; }
  function wallGroup(side: number, z: number, y = 0) {
    const group = new THREE.Group(); group.position.set(side * 3.62, y, z); group.rotation.y = -side * Math.PI / 2; world.add(group); return group;
  }
  function pointLight(x: number, y: number, z: number, intensity: number, color = 0xffd69b, distance = 10) {
    const light = new THREE.PointLight(color, intensity, distance, 2); light.position.set(x, y, z); hotelLights.add(light);
    lightSources.push({ light, base: intensity, color: light.color.clone() }); return light;
  }
  function obstacle(x: number, z: number, rx: number, rz: number) { occluders.push({ x, z, rx, rz }); }
  function torus(radius: number, tube: number, x: number, y: number, z: number, mat: THREE.Material, parent: THREE.Object3D = world) {
    const m = mesh(new THREE.TorusGeometry(radius, tube, 16, 64), mat, parent); m.position.set(x, y, z); return m;
  }
  function batchGroup(group: THREE.Group) {
    const batches = new Map<THREE.Material, THREE.Mesh[]>();
    for (const child of [...group.children]) {
      const item = child as THREE.Mesh;
      if (!item.isMesh || item.userData.inspect || Array.isArray(item.material)) continue;
      const batch = batches.get(item.material) || []; batch.push(item); batches.set(item.material, batch);
    }
    for (const [material, items] of batches) {
      if (items.length < 3) continue;
      const geometries = items.map(item => {
        item.updateMatrix(); let geometry = item.geometry.clone();
        if (geometry.index) { const expanded = geometry.toNonIndexed(); geometry.dispose(); geometry = expanded; }
        return geometry.applyMatrix4(item.matrix);
      });
      const geometry = mergeGeometries(geometries, false); geometries.forEach(g => g.dispose());
      if (geometry) { const result = mesh(geometry, material, group); result.name = 'Batched prop'; items.forEach(item => group.remove(item)); }
    }
  }

  // Architectural shell and long, repeated sightlines.
  box(7.6, .18, 28.4, 0, -.09, -2, mats.floor);
  const runner = mesh(new THREE.PlaneGeometry(2.6, 25.7), new THREE.MeshStandardMaterial({ map: rugMap, roughness: .99 }));
  runner.rotation.x = -Math.PI / 2; runner.position.set(0, .006, -1.2);
  tag(runner, 'floor', 'Le tapis et le sol');
  // A local woven insert: one section crosses the otherwise regular runner's
  // diamond repeat at an impossible angle. The anomaly never changes collision.
  const falseWeaveMap = texture((ctx, s) => {
    const rand = seeded(731);
    ctx.fillStyle = '#343f37'; ctx.fillRect(0, 0, s, s);
    ctx.strokeStyle = 'rgba(163,149,100,.24)'; ctx.lineWidth = 2.2;
    for (let y = -40; y < s + 40; y += 64) for (let x = 32; x < s + 40; x += 64) {
      ctx.beginPath(); ctx.moveTo(x, y - 24); ctx.lineTo(x + 16, y);
      ctx.lineTo(x, y + 24); ctx.lineTo(x - 16, y); ctx.closePath(); ctx.stroke();
    }
    // A visibly torn diagonal branch joins diamond centres in the wrong axis.
    ctx.strokeStyle = '#b3a175'; ctx.lineWidth = 8; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-20, s * .78); ctx.lineTo(s * .27, s * .50);
    ctx.lineTo(s * .73, s * .30); ctx.lineTo(s + 20, s * .07); ctx.stroke();
    ctx.strokeStyle = '#272d26'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(-20, s * .81); ctx.lineTo(s * .27, s * .53);
    ctx.lineTo(s * .73, s * .33); ctx.lineTo(s + 20, s * .10); ctx.stroke();
    for (let i = 0; i < 8000; i++) {
      ctx.fillStyle = rand() > .5 ? 'rgba(210,210,190,.075)' : 'rgba(0,0,0,.075)';
      ctx.fillRect(rand() * s, rand() * s, 1, 3);
    }
  });
  const falseWeave = new THREE.Group();
  falseWeave.name = 'Saint-Clair — trame impossible';
  world.add(falseWeave); anomaly('carpet_wrong_weave', falseWeave);
  const falseWeavePatch = mesh(new THREE.PlaneGeometry(1.24, 1.24),
    new THREE.MeshStandardMaterial({ map: falseWeaveMap, roughness: .99 }), falseWeave);
  falseWeavePatch.rotation.x = -Math.PI / 2;
  falseWeavePatch.position.set(0, .011, -5.25);
  falseWeavePatch.castShadow = false;
  box(.22, 3.6, 28.4, -3.85, 1.8, -2, mats.wall);
  box(.22, 3.6, 28.4, 3.85, 1.8, -2, mats.wall);
  box(7.8, .16, 28.4, 0, 3.6, -2, mats.stone);
  // Permanent rear-left lift recess. Opening x[-3.55,-1.35], below y=2.80;
  // the corridor clamp stays z>=-15.10, so the inspection can never trap a player.
  box(.25, 3.6, .25, -3.675, 1.8, -16, mats.wall);
  box(5.15, 3.6, .25, 1.225, 1.8, -16, mats.wall);
  box(2.20, .80, .25, -2.45, 3.20, -16, mats.wall);
  box(7.6, 3.6, .25, 0, 1.8, 12.1, mats.wall);
  for (const side of [-1, 1]) {
    box(.06, 1.04, 28, side * 3.707, .55, -2, mats.woodDark);
    for (const y of [.11, .96, 1.09, 3.35]) box(.09, .045, 28, side * 3.65, y, -2, mats.brass);
    box(.12, .12, 28, side * 3.66, 3.43, -2, mats.wood);
    for (let z = -15.5; z < 12; z += 1.4) {
      box(.035, .81, .035, side * 3.64, .53, z, mats.brass).userData.post = true;
      box(.055, 2.19, .11, side * 3.65, 2.23, z, mats.stone).userData.post = true;
    }
  }
  for (let z = -14.3; z <= 10; z += 4.1) {
    box(7.35, .12, .13, 0, 3.46, z, mats.woodDark);
    for (const side of [-1, 1]) box(.10, 3.36, .18, side * 3.61, 1.69, z, mats.woodDark);
    const fixture = box(1.6, .035, .32, 0, 3.45, z - 1.5, mats.glow);
    fixture.castShadow = false; lightPanels.push(fixture);
    box(1.82, .06, .48, 0, 3.50, z - 1.5, mats.darkMetal);
    pointLight(0, 3.12, z - 1.5, 17, 0xffdca1, 8.5);
  }
  // Recessed perimeter lighting and brass grilles.
  for (const side of [-1, 1]) {
    box(.025, .025, 27.6, side * 3.47, 3.34, -2, mats.glow).castShadow = false;
    for (let z = -11; z < 10; z += 7) {
      const g = wallGroup(side, z); box(.54, .18, .02, 0, 3.02, .06, mats.darkMetal, g);
      for (let j = 0; j < 7; j++) box(.46, .008, .03, 0, 2.96 + j * .02, .08, mats.brass, g);
    }
  }
  const hemi = new THREE.HemisphereLight(0xa6c7d0, 0x4f3b27, .68); scene.add(hemi);
  const moon = new THREE.DirectionalLight(0x89c1d0, 1.9); moon.position.set(-6, 6, -14); moon.target.position.set(0, 0, -7);
  moon.castShadow = true; moon.shadow.mapSize.set(2048, 2048);
  Object.assign(moon.shadow.camera, { left: -10, right: 10, top: 18, bottom: -18, near: .5, far: 45 });
  moon.shadow.bias = -.0005; moon.shadow.normalBias = .03; scene.add(moon, moon.target);
  moon.shadow.camera.layers.enable(1);


  // Two new real, inspectable baseline props for the night-service hotel.
  // Their dimensions, wall anchors and lighting remain identical for both
  // observers. Only the private material/pose changes during an anomaly.
  const coatRack = wallGroup(-1, -2.15);
  box(.69, .12, .13, 0, 2.12, .10, mats.woodDark, coatRack);
  for (const x of [-.24, 0, .24]) sphere(.039, x, 2.08, .22, mats.brass, coatRack, 16);
  const coatShell = new THREE.Group(); coatRack.add(coatShell);
  coatShell.name = 'Saint-Clair — manteau de service';
  const coatFabric = new THREE.MeshStandardMaterial({ color: 0x4b6060, roughness: .94, side: THREE.DoubleSide });
  cylinder(.27, .88, 0, -.02, 0, coatFabric, coatShell, .20, 28);
  for (const side of [-1, 1]) {
    const sleeve = box(.19, .65, .26, side * .27, -.02, .03, coatFabric, coatShell, .035);
    sleeve.rotation.z = side * .16;
    box(.22, .035, .23, side * .27, -.34, .03, mats.woodDark, coatShell);
  }
  const coatCollar = torus(.15, .025, 0, .46, 0, mats.darkMetal, coatShell);
  coatCollar.rotation.x = Math.PI / 2;
  box(.075, .11, .17, 0, .49, -.09, mats.cream, coatShell);
  tag(coatRack, 'coat', 'Manteau suspendu au vestiaire');
  coatShell.position.set(0, 1.49, .27);

  const safetyRack = wallGroup(1, 7.30);
  safetyRack.name = 'Saint-Clair — extincteur de sécurité';
  box(.43, 1.03, .06, 0, 1.35, .075, mats.darkMetal, safetyRack);
  box(.40, .08, .15, 0, .84, .11, mats.brass, safetyRack);
  const fireRed = new THREE.MeshStandardMaterial({ color: 0xb33222, roughness: .31, metalness: .49 });
  const fireClear = new THREE.MeshPhysicalMaterial({ color: 0xe0c9b1, roughness: .12, metalness: .12,
    transparent: true, opacity: .23, depthWrite: false, side: THREE.DoubleSide });
  const fireBody = cylinder(.12, .62, 0, 1.30, .28, fireRed, safetyRack, .105, 36);
  fireBody.name = 'Saint-Clair — corps de l’extincteur';
  cylinder(.044, .11, 0, 1.67, .28, mats.darkMetal, safetyRack, .044, 24);
  box(.24, .055, .095, .055, 1.72, .28, mats.darkMetal, safetyRack, .018);
  const fireHose = torus(.14, .019, -.16, 1.57, .29, mats.darkMetal, safetyRack);
  fireHose.rotation.y = Math.PI / 2;
  const fireMist = new THREE.Group(); fireMist.position.set(0, 1.30, .28);
  safetyRack.add(fireMist); anomaly('fire_extinguisher_full', fireMist);
  fireMist.name = 'Saint-Clair — brume captive';
  const mistMat = new THREE.MeshStandardMaterial({ color: 0xcadad2, emissive: 0x57746b, emissiveIntensity: .20,
    transparent: true, opacity: .27, depthWrite: false });
  for (let i = 0; i < 7; i++) {
    const t = i * 2.399, radius = .025 + .018 * (i % 2);
    const vapour = sphere(radius, Math.cos(t) * .048, -.25 + i * .069, Math.sin(t) * .04, mistMat, fireMist, 16);
    vapour.scale.set(1.2, 1.6, .9);
  }
  tag(safetyRack, 'extinguisher', 'Extincteur de sécurité du service');

  // Four fully modelled inspection doors.
  const doorLeaves: THREE.Group[] = [];
  const doorNumberMaterials: THREE.MeshStandardMaterial[] = [];
  const doorNumberMaps: THREE.Texture[] = [];
  const wrongNumberMap = labelTexture('909', '#ddc797', '#282e25');
  const doorZ = [0, -9.4];
  for (let i = 0; i < 4; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const group = wallGroup(side, doorZ[Math.floor(i / 2)]);
    box(1.62, 2.77, .15, 0, 1.385, 0, mats.woodDark, group);
    box(1.41, 2.55, .04, 0, 1.30, .09, mats.black, group);
    for (const x of [-.745, .745]) box(.08, 2.71, .18, x, 1.38, .13, mats.brass, group, .015);
    box(1.57, .08, .18, 0, 2.70, .13, mats.brass, group);
    const pivot = new THREE.Group(); pivot.position.set(-.69, 0, .17); group.add(pivot); doorLeaves.push(pivot);
    box(1.36, 2.54, .10, .68, 1.30, 0, mats.wood, pivot, .02);
    box(1.13, 1.48, .025, .68, 1.46, .065, mats.woodDark, pivot, .01);
    for (const x of [.10, 1.26]) box(.018, 2.35, .02, x, 1.30, .07, mats.brass, pivot);
    box(.07, .30, .04, 1.20, 1.14, .10, mats.brass, pivot, .01);
    box(.18, .045, .07, 1.13, 1.20, .145, mats.brass, pivot, .015);
    cylinder(.022, .09, 1.20, 1.06, .145, mats.black, pivot, .022, 24).rotation.x = Math.PI / 2;
    const nmap = labelTexture(String(901 + i), '#ddc797', '#282e25'); doorNumberMaps.push(nmap);
    const num = panel(.36, .24, .68, 2.31, .074, nmap, pivot, .13); doorNumberMaterials.push(num.material as THREE.MeshStandardMaterial);
    tag(group, 'door', `Porte ${901 + i}`);
    const sconce = new THREE.Group(); sconce.position.set(1.18, 2.13, .1); group.add(sconce);
    box(.12, .52, .05, 0, 0, 0, mats.brass, sconce, .015);
    cylinder(.075, .36, 0, 0, .13, mats.glow, sconce, .075, 32);
    box(.19, .035, .20, 0, -.20, .11, mats.brass, sconce);
    box(.19, .035, .20, 0, .20, .11, mats.brass, sconce);
    pointLight(side * 3.12, 2.13, doorZ[Math.floor(i / 2)] + side * 1.18, 4.5, 0xffca85, 4);
  }

  // A tiled threshold and teal exit door terminate the procession.
  box(1.94, 2.95, .2, 0, 1.475, -15.78, mats.brass);
  box(1.77, 2.82, .23, 0, 1.41, -15.61, new THREE.MeshStandardMaterial({ color: 0x1e4a48, metalness: .22, roughness: .35 }), world, .035);
  box(.035, 2.65, .025, 0, 1.4, -15.47, mats.brass);
  for (const x of [-.47, .47]) {
    box(.65, 1.02, .035, x, 1.84, -15.47, mats.tealGlow, world, .02);
    box(.05, .48, .11, x * .35, 1.05, -15.42, mats.brass, world, .02);
  }
  const exitMap = labelTexture('SORTIE\n↑ 09', '#dcffe7', '#164c3d');
  const falseExitMap = labelTexture('NE SORTEZ\nPAS', '#ffd9c9', '#511c1b');
  box(1.34, .37, .12, 0, 3.1, -15.78, mats.black, world, .03);
  const exitSign = panel(1.24, .31, 0, 3.1, -15.70, exitMap, world, 1.9);
  tag(exitSign, 'exit', 'Signalisation du sas');
  const endLamp = pointLight(0, 2.6, -14.1, 21, 0x89cfca, 8);
  const endDoor = new THREE.Group(); world.add(endDoor); endDoor.position.set(0, 1.3, -15.35);
  const exitCollider = box(1.9, 2.8, .08, 0, 0, 0, new THREE.MeshBasicMaterial({ visible: false }), endDoor);
  tag(exitCollider, 'exit', 'Le sas de diagnostic');
  const terminal = new THREE.Group(); world.add(terminal); terminal.position.set(0, 0, -12.9);
  box(.64, .10, .52, 0, .05, 0, mats.darkMetal, terminal, .04);
  box(.14, .93, .14, 0, .53, 0, mats.brass, terminal, .02);
  const terminalHead = new THREE.Group(); terminalHead.position.set(0, 1.07, .04); terminalHead.rotation.x = -.40; terminal.add(terminalHead);
  box(.72, .46, .055, 0, 0, 0, mats.darkMetal, terminalHead, .025);
  panel(.64, .37, 0, 0, .029, labelTexture('PROTOCOL 09\nDIAGNOSTIC', '#a6d9c2', '#112922'), terminalHead, .8);
  tag(terminal, 'exit', 'Terminal de diagnostic'); obstacle(0, -12.9, .42, .32);

  // Reception counter with fluted walnut, paperwork and a proper handset.
  const desk = new THREE.Group(); desk.position.set(2.52, 0, 7.72); world.add(desk);
  box(1.84, 1.02, .74, 0, .54, 0, mats.woodDark, desk, .06);
  for (let x = -.84; x <= .85; x += .085) cylinder(.025, .83, x, .54, .385, mats.wood, desk, .025, 12);
  box(1.98, .085, .91, 0, 1.075, 0, mats.stone, desk, .035);
  box(1.78, .045, .04, 0, .15, .42, mats.brass, desk);
  panel(.52, .16, 0, .66, .41, labelTexture('RÉCEPTION', '#c4b584', '#352f24'), desk, .1);
  box(.34, .014, .25, -.50, 1.13, -.03, mats.cream, desk).rotation.y = -.21;
  box(.31, .006, .23, -.48, 1.14, -.02, mats.cream, desk).rotation.y = -.16;
  cylinder(.052, .14, .60, 1.19, -.10, mats.brass, desk, .052, 32);
  for (let i = 0; i < 3; i++) cylinder(.006, .23, .59 + i * .015, 1.30, -.10, mats.darkMetal, desk, .006, 8).rotation.z = -.16 + i * .13;
  obstacle(2.52, 7.72, 1.10, .55);
  const phone = new THREE.Group(); phone.position.set(2.56, 1.14, 7.65); world.add(phone);
  box(.35, .09, .25, 0, .02, 0, mats.black, phone, .035);
  const phoneReceiver = new THREE.Group(); phoneReceiver.position.y = .11; phone.add(phoneReceiver);
  box(.31, .04, .06, 0, .025, .015, mats.darkMetal, phoneReceiver, .015);
  for (const side of [-1, 1]) {
    const earpiece = sphere(.056, side * .135, 0, .015, mats.black, phoneReceiver, 32); earpiece.scale.set(1, .55, 1.3);
  }
  for (let x = 0; x < 3; x++) for (let y = 0; y < 4; y++) box(.022, .004, .018, -.027 + x * .027, .070, -.04 + y * .022, mats.cream, phone, .002);
  const cordPath: THREE.Vector3[] = [];
  for (let i = 0; i < 120; i++) cordPath.push(new THREE.Vector3(-.20 + Math.cos(i * .9) * .012, .07 - i * .0015, -.03 + Math.sin(i * .9) * .012 + i * .001));
  mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(cordPath), 160, .003, 6, false), mats.black, phone);
  tag(phone, 'phone', 'Téléphone de la réception');
  const relay = new THREE.Group(); relay.position.set(3.11, 1.32, 7.76); relay.rotation.x = -.18; world.add(relay);
  box(.57, .36, .045, 0, 0, 0, mats.darkMetal, relay, .025);
  const relayDisplay = panel(.52, .31, 0, 0, .026, relayTexture('0909'), relay, .75);
  tag(relay, 'radio', 'Relais de calibration — comparez le code');

  // Upholstered lounge seating: rounded cushions, piping, buttons and wood supports.
  function makeChair(x: number, z: number, angle: number, duplicate = false) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = angle; world.add(g);
    for (const xx of [-.38, .38]) for (const zz of [-.35, .35]) cylinder(.035, .26, xx, .15, zz, mats.woodDark, g, .028, 24);
    box(.89, .17, .82, 0, .32, 0, mats.woodDark, g, .055);
    box(.77, .21, .73, 0, .46, .03, mats.fabric, g, .085);
    const back = box(.84, .80, .20, 0, .81, -.33, mats.fabric, g, .085); back.rotation.x = -.10;
    for (const xx of [-.49, .49]) {
      box(.17, .32, .82, xx, .61, 0, mats.fabric, g, .06);
      box(.18, .055, .70, xx, .79, .025, mats.wood, g, .025);
    }
    for (const xx of [-.24, 0, .24]) for (const yy of [.69, .91]) sphere(.015, xx, yy, -.218, mats.woodDark, g, 16);
    const piping = new THREE.Group(); g.add(piping);
    for (const xx of [-.37, .37]) box(.008, .008, .63, xx, .545, .03, mats.brass, piping);
    box(.74, .008, .008, 0, .545, .343, mats.brass, piping);
    if (!duplicate) { tag(g, 'chair', 'Fauteuil du salon'); obstacle(x, z, .60, .61); }
    return g;
  }
  const floatingChair = makeChair(-2.53, 2.65, Math.PI * .18);
  makeChair(2.59, -7.10, -Math.PI * .37);
  const duplicateChair = makeChair(-.85, -5.5, Math.PI * .15, true); anomaly('duplicate_chair', duplicateChair); tag(duplicateChair, 'chair', 'Fauteuil au milieu du couloir');
  const sideTable = new THREE.Group(); world.add(sideTable); sideTable.position.set(-2.72, 0, 4.3);
  cylinder(.37, .045, 0, .68, 0, mats.stone, sideTable, .37, 64);
  cylinder(.035, .63, 0, .35, 0, mats.brass, sideTable, .035, 32);
  cylinder(.26, .035, 0, .04, 0, mats.darkMetal, sideTable, .26, 48);
  const radio = new THREE.Group(); sideTable.add(radio); radio.position.set(0, .73, 0);
  box(.39, .23, .16, 0, .08, 0, mats.wood, radio, .025);
  box(.22, .15, .008, -.05, .08, .09, mats.darkMetal, radio, .01);
  for (let i = 0; i < 10; i++) box(.21, .004, .008, -.05, .02 + i * .013, .098, mats.brass, radio);
  for (let y = 0; y < 2; y++) cylinder(.029, .024, .13, .025 + y * .105, .102, mats.brass, radio, .029, 32).rotation.x = Math.PI / 2;
  cylinder(.004, .36, .13, .36, -.03, mats.brass, radio, .004, 12).rotation.z = -.18;
  tag(radio, 'radio', 'Radio — fréquence 09'); obstacle(-2.72, 4.3, .45, .45);

  // Service music box: physical lid, pinned cylinder, comb and winding handle.
  // Wall mounted; the common corridor and existing observation props stay clear.
  const musicBox = wallGroup(-1, -10.10);
  musicBox.name = 'Saint-Clair — boîte à musique';
  box(.60, .045, .39, 0, 1.03, .24, mats.woodDark, musicBox);
  for (const x of [-.23, .23]) box(.035, .18, .26, x, .94, .17, mats.brass, musicBox);
  box(.46, .10, .29, 0, 1.105, .24, mats.wood, musicBox, .018);
  box(.42, .018, .25, 0, 1.163, .24, mats.darkMetal, musicBox);
  const musicLid = new THREE.Group(); musicLid.position.set(0, 1.16, .105); musicBox.add(musicLid);
  box(.46, .028, .29, 0, .01, .14, mats.woodDark, musicLid, .01);
  const musicRoller = cylinder(.044, .28, 0, 1.21, .23, mats.brass, musicBox, .044, 24);
  musicRoller.rotation.z = Math.PI / 2; musicRoller.name = 'Boîte — cylindre épinglé';
  for (let i = 0; i < 12; i++) {
    box(.012, .01, .11, -.14 + i * .025, 1.18, .32, mats.brass, musicBox);
    const pin = sphere(.007, 0, -.13 + i * .023, .047, mats.darkMetal, musicRoller, 8); pin.castShadow = false;
  }
  cylinder(.015, .09, .275, 1.16, .24, mats.brass, musicBox, .015, 12).rotation.z = Math.PI / 2;
  panel(.43, .075, 0, 1.07, .445, labelTexture('BOÎTE · ÉCOUTER'), musicBox);
  tag(musicBox, 'music-box', 'Boîte à musique du salon — remonter');
  obstacle(-3.38, -10.10, .22, .34);

  // Plant geometry uses bent leaves, lathed planters, stems, soil and stone grains.
  const plantLeafMat = new THREE.MeshStandardMaterial({ color: 0x2c5635, roughness: .73, side: THREE.DoubleSide });
  const deadLeafMat = new THREE.MeshStandardMaterial({ color: 0x493325, roughness: .99, side: THREE.DoubleSide });
  function leafGeometry(length: number, width: number) {
    const geo = new THREE.PlaneGeometry(width, length, 8, 20);
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i); const t = THREE.MathUtils.clamp((y + length / 2) / length, 0, 1);
      const curve = Math.max(0, Math.sin(t * Math.PI));
      p.setXYZ(i, p.getX(i) * curve ** .7, y + length / 2, curve * length * .22 + Math.abs(p.getX(i)) * .22);
    }
    geo.computeVertexNormals(); return geo;
  }
  const leafGeo = leafGeometry(.66, .23);
  const plants: { group: THREE.Group; foliage: THREE.Group; leaves: THREE.Mesh[] }[] = [];
  function plant(x: number, z: number, seed: number) {
    const rand = seeded(seed); const g = new THREE.Group(); g.position.set(x, 0, z); world.add(g);
    const potProfile = [[.22, 0], [.24, .02], [.25, .06], [.32, .48], [.34, .50], [.34, .54], [.30, .54], [.29, .49]].map(([a, b]) => new THREE.Vector2(a, b));
    mesh(new THREE.LatheGeometry(potProfile, 64), new THREE.MeshStandardMaterial({ color: 0x77644c, roughness: .73 }), g);
    cylinder(.295, .018, 0, .49, 0, mats.woodDark, g, .295, 48);
    for (let i = 0; i < 22; i++) { const a = rand() * Math.PI * 2, r = rand() * .27; sphere(.018, Math.cos(a) * r, .503, Math.sin(a) * r, mats.stone, g, 8); }
    const foliage = new THREE.Group(); foliage.position.y = .52; g.add(foliage);
    const leaves: THREE.Mesh[] = [];
    for (let i = 0; i < 28; i++) {
      const a = i * 2.39996; const len = .65 + rand() * .70; const radius = .15 + rand() * .25;
      const end = new THREE.Vector3(Math.cos(a) * radius, len, Math.sin(a) * radius);
      const stem = mesh(new THREE.CylinderGeometry(.005, .009, end.length(), 8), plantLeafMat, foliage);
      stem.position.copy(end).multiplyScalar(.5); stem.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), end.clone().normalize());
      for (let j = 0; j < 3; j++) {
        const leaf = mesh(leafGeo, plantLeafMat, foliage);
        leaf.position.copy(end).multiplyScalar(.48 + j * .18);
        leaf.rotation.set(.40 + rand() * .7, a + j * .8, .3 + rand() * .4);
        leaf.scale.setScalar(.48 + rand() * .52); leaves.push(leaf);
      }
    }
    batchGroup(foliage);
    const renderedFoliage = foliage.children.filter(child => (child as THREE.Mesh).isMesh) as THREE.Mesh[];
    plants.push({ group: g, foliage, leaves: renderedFoliage }); tag(g, 'plant', 'Plante du couloir'); obstacle(x, z, .40, .40); return g;
  }
  plant(-2.92, 7.70, 51); plant(2.92, -11.62, 71);

  // Brass luggage trolley, leather case, stitching and folded linens.
  const trolley = new THREE.Group(); trolley.position.set(2.66, 0, -3.76); trolley.rotation.y = -.12; world.add(trolley);
  box(.95, .08, .57, 0, .20, 0, mats.wood, trolley, .045);
  for (const x of [-.42, .42]) for (const z of [-.23, .23]) {
    cylinder(.10, .065, x, .10, z, mats.black, trolley, .10, 32).rotation.z = Math.PI / 2;
    cylinder(.018, 1.35, x, .89, z, mats.brass, trolley, .018, 24);
  }
  for (const z of [-.23, .23]) {
    cylinder(.018, .83, 0, 1.56, z, mats.brass, trolley, .018, 24).rotation.z = Math.PI / 2;
    box(.89, .035, .04, 0, .83, z, mats.brass, trolley, .01);
  }
  for (const x of [-.42, .42]) cylinder(.018, .46, x, 1.56, 0, mats.brass, trolley, .018, 24).rotation.x = Math.PI / 2;
  const luggage = box(.63, .45, .30, -.06, .47, -.04, mats.redFabric, trolley, .065);
  for (const x of [-.25, .13]) box(.025, .44, .32, x, .47, -.04, mats.brass, trolley, .006);
  const suitcaseHandle = torus(.065, .012, -.06, .72, -.04, mats.darkMetal, trolley); suitcaseHandle.scale.set(1.2, .55, 1);
  for (let i = 0; i < 3; i++) box(.48 - i * .02, .055, .28, .12, .75 + i * .055, .03, mats.cream, trolley, .02);
  tag(trolley, 'trolley', 'Chariot à bagages'); obstacle(2.66, -3.76, .59, .40);
  // A missing object still has an inspectable reference location for cooperative pings.
  const trolleyAnchor = box(1.12, 1.62, .70, 2.66, .81, -3.76, new THREE.MeshBasicMaterial({ visible: false }));
  tag(trolleyAnchor, 'trolley', 'Emplacement du chariot à bagages');

  // Original canvas artwork, painted on texture and mounted under a glassless frame.
  const portraitNormal = texture((ctx, s) => {
    const gradient = ctx.createLinearGradient(0, 0, 0, s); gradient.addColorStop(0, '#3a5558'); gradient.addColorStop(.65, '#8d9077'); gradient.addColorStop(1, '#2b4647');
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, s, s);
    ctx.fillStyle = '#c3b78e'; ctx.beginPath(); ctx.arc(s * .62, s * .27, s * .12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1e3738'; ctx.beginPath(); ctx.moveTo(0, s * .83); ctx.bezierCurveTo(s * .25, s * .40, s * .35, s * .80, s * .55, s * .58); ctx.bezierCurveTo(s * .75, s * .25, s * .85, s * .65, s, s * .45); ctx.lineTo(s, s); ctx.lineTo(0, s); ctx.fill();
    const rand = seeded(55); for (let i = 0; i < 8000; i++) { ctx.fillStyle = `rgba(${rand() > .5 ? '235,217,158' : '8,18,19'},.035)`; ctx.fillRect(rand() * s, rand() * s, 1 + rand() * 4, 1 + rand() * 11); }
    ctx.strokeStyle = '#a8996c'; ctx.lineWidth = s * .004; ctx.beginPath(); ctx.moveTo(s * .06, s * .92); ctx.lineTo(s * .18, s * .90); ctx.stroke();
  });
  const portraitEmpty = texture((ctx, s) => { ctx.fillStyle = '#bbb59b'; ctx.fillRect(0, 0, s, s); ctx.strokeStyle = '#aaa38c'; ctx.strokeRect(s * .04, s * .04, s * .92, s * .92); });
  const painting = wallGroup(-1, 5.15);
  box(1.40, 1.72, .08, 0, 2.06, .06, mats.woodDark, painting, .02);
  box(1.30, 1.62, .045, 0, 2.06, .12, mats.brass, painting, .01);
  box(1.20, 1.52, .025, 0, 2.06, .15, mats.cream, painting);
  const paintingCanvas = panel(1.01, 1.31, 0, 2.06, .171, portraitNormal, painting);
  tag(painting, 'portrait', 'Tableau « Le dernier rivage »');
  panel(.38, .11, .40, 1.12, .13, labelTexture('LE DERNIER RIVAGE', '#b8aa81', '#272d25'), painting);
  const paintingEyes = new THREE.Group(); painting.add(paintingEyes); paintingEyes.position.set(0, 2.09, .19); anomaly('portrait_eyes', paintingEyes);
  for (const x of [-.22, .22]) {
    const eye = sphere(.12, x, 0, 0, new THREE.MeshStandardMaterial({ color: 0xe5d8ad, emissive: 0xad9a69, emissiveIntensity: .3 }), paintingEyes, 32); eye.scale.set(1.25, .52, .16);
    const pupil = sphere(.035, x, 0, .027, mats.black, paintingEyes, 24); pupil.scale.z = .1;
  }
  const smallArt = wallGroup(-1, -5.10);
  box(.88, 1.12, .07, 0, 2.15, .03, mats.brass, smallArt, .02);
  panel(.74, .98, 0, 2.15, .071, portraitNormal, smallArt);

  // The clock is always 03:09 at calibration; its second hand gives a readable direction cue.
  const clock = wallGroup(1, -5.65); clock.position.y = 2.43;
  box(.88, .88, .035, 0, 0, .035, new THREE.MeshBasicMaterial({ visible: false }), clock);
  const clockBody = new THREE.Group(); clock.add(clockBody);
  const dial = cylinder(.37, .055, 0, 0, .07, mats.cream, clockBody, .37, 96); dial.rotation.x = Math.PI / 2;
  torus(.37, .027, 0, 0, .08, mats.brass, clockBody);
  for (let i = 0; i < 60; i++) {
    const a = i / 60 * Math.PI * 2; const r = i % 5 === 0 ? .292 : .31;
    const tick = box(i % 5 === 0 ? .017 : .007, i % 5 === 0 ? .065 : .025, .006, Math.sin(a) * r, Math.cos(a) * r, .105, mats.darkMetal, clockBody);
    tick.rotation.z = -a;
  }
  const hourHand = new THREE.Group(); clockBody.add(hourHand); hourHand.position.z = .12;
  box(.025, .19, .012, 0, .06, 0, mats.darkMetal, hourHand, .004); hourHand.rotation.z = -(3.15 / 12) * Math.PI * 2;
  const minuteHand = new THREE.Group(); clockBody.add(minuteHand); minuteHand.position.z = .13;
  box(.015, .29, .009, 0, .11, 0, mats.darkMetal, minuteHand, .003); minuteHand.rotation.z = -9 / 60 * Math.PI * 2;
  const secondHand = new THREE.Group(); clockBody.add(secondHand); secondHand.position.z = .14;
  secondHand.name = 'Saint-Clair — trotteuse';
  // Per-observer view state only: pause the hand while the camera faces the
  // clock; do not feed camera gaze or effect information into shared room state.
  let clockMotionTime = 0;
  let clockGazeSeconds = 0;
  const clockWorldPoint = new THREE.Vector3();
  const clockLookDirection = new THREE.Vector3();
  box(.006, .34, .008, 0, .10, 0, new THREE.MeshStandardMaterial({ color: 0x6f3026 }), secondHand);
  sphere(.027, 0, 0, .155, mats.brass, clockBody, 24);
  tag(clock, 'clock', 'Horloge — 03 h 09');

  // Real planar reflection, with a separate matte cover for the no-reflection event.
  const mirrorGroup = wallGroup(1, 3.75);
  box(1.38, 2.75, .09, 0, 1.65, .04, mats.woodDark, mirrorGroup, .06);
  box(1.26, 2.63, .035, 0, 1.65, .103, mats.brass, mirrorGroup, .03);
  const mirror = new Reflector(new THREE.PlaneGeometry(1.14, 2.50), { color: 0x91a59c, textureWidth: 512, textureHeight: 768, clipBias: .004 });
  mirror.position.set(0, 1.65, .13); mirrorGroup.add(mirror);
  const mirrorCover = panel(1.14, 2.50, 0, 1.65, .139, labelTexture('', '#121c1c', '#121c1c'), mirrorGroup);
  mirrorCover.visible = false;
  tag(mirrorGroup, 'mirror', 'Miroir du vestibule');

  function makeStranger(parent: THREE.Object3D, scale = 1) {
    const g = new THREE.Group(); g.scale.setScalar(scale); parent.add(g);
    const material = new THREE.MeshStandardMaterial({ color: 0x050b0b, roughness: .96 });
    const bodyPoints = [[.10, 0], [.22, .12], [.25, .65], [.19, 1.14], [.29, 1.30], [.23, 1.48], [.10, 1.53]].map(([x, y]) => new THREE.Vector2(x, y));
    mesh(new THREE.LatheGeometry(bodyPoints, 48), material, g);
    const head = sphere(.16, 0, 1.70, 0, material, g, 48); head.scale.set(.78, 1.38, .9);
    for (const side of [-1, 1]) {
      const arm = cylinder(.045, .94, side * .27, .98, .025, material, g, .07, 32); arm.rotation.z = side * .13;
      const leg = cylinder(.055, .57, side * .11, .23, 0, material, g, .09, 32); leg.rotation.z = side * -.03;
      const eye = sphere(.011, side * .044, 1.75, .139, mats.cream, g, 16); eye.scale.y = .55;
    }
    return g;
  }
  const mirrorStranger = makeStranger(mirrorGroup, .67); mirrorStranger.position.set(.14, 1.18, .155); mirrorStranger.scale.z = .018; anomaly('mirror_stranger', mirrorStranger);
  const shadowFigure = makeStranger(world, 1.18); shadowFigure.position.set(-1.70, .02, -11.78); anomaly('shadow_figure', shadowFigure); tag(shadowFigure, 'door', 'Une présence dans le couloir');

  // Rain on the window. The outside is intentionally unreadable beyond a cold courtyard.
  const windowGroup = wallGroup(-1, -12.25);
  box(1.58, 2.05, .13, 0, 1.99, .04, mats.darkMetal, windowGroup, .02);
  const hotelWeather = createWeatherKit();
  const courtyard = hotelWeather.courtyard(1.43, 1.90); courtyard.position.set(0, 1.99, .12); windowGroup.add(courtyard);
  const hotelWindowGlass = reflectiveGlass(1.43, 1.90, 0x879fa3, .32);
  hotelWindowGlass.position.set(0, 1.99, .17); windowGroup.add(hotelWindowGlass);
  const windowWatcher = makeStranger(windowGroup, .79); windowWatcher.position.set(-.10, 1.10, .13); windowWatcher.scale.z = .08; anomaly('window_watcher', windowWatcher);
  for (const x of [-.70, 0, .70]) box(.045, 1.93, .075, x, 1.99, .20, mats.darkMetal, windowGroup);
  box(1.43, .045, .075, 0, 1.99, .20, mats.darkMetal, windowGroup);
  box(1.76, .10, .37, 0, .99, .18, mats.stone, windowGroup, .02);
  tag(windowGroup, 'window', 'Fenêtre sur la cour');
  pointLight(-2.95, 2.50, -12.25, 16, 0x6caabb, 7);

  // Every anomaly has its own recoverable scene object or material mutation.
  const ceilingEyes = new THREE.Group(); world.add(ceilingEyes); anomaly('ceiling_eyes', ceilingEyes);
  for (let i = 0; i < 7; i++) {
    const cx = Math.sin(i * 2.399) * 2.3; const z = 5 - i * 2.3;
    for (const side of [-1, 1]) {
      const eye = sphere(.14, cx + side * .19, 3.43, z, mats.cream, ceilingEyes, 32); eye.scale.set(1.4, .13, .65);
      const pupil = sphere(.04, cx + side * .19, 3.398, z, mats.black, ceilingEyes, 24); pupil.scale.y = .2;
    }
  }
  tag(ceilingEyes, 'ceiling', 'Le plafond');
  const floorTrail = new THREE.Group(); world.add(floorTrail); anomaly('floor_trail', floorTrail);
  const stainMat = new THREE.MeshStandardMaterial({ color: 0x081211, roughness: .12, metalness: .05, transparent: true, opacity: .94 });
  for (let i = 0; i < 19; i++) {
    const xx = Math.sin(i * .3) * .5 + (i % 2 ? .15 : -.15); const z = 5.8 - i * .63;
    const foot = mesh(new THREE.CircleGeometry(.095, 32), stainMat, floorTrail); foot.rotation.x = -Math.PI / 2; foot.rotation.z = -.12; foot.scale.y = 1.9; foot.position.set(xx, .013, z);
    for (let t = 0; t < 4; t++) { const toe = mesh(new THREE.CircleGeometry(.018, 16), stainMat, floorTrail); toe.rotation.x = -Math.PI / 2; toe.position.set(xx - .05 + t * .032, .014, z - .19); }
  }
  tag(floorTrail, 'floor', 'Des traces humides sur le tapis');
  const messageGroup = wallGroup(-1, -2.9); anomaly('wall_message', messageGroup);
  const messageMap = texture((ctx, s) => {
    ctx.clearRect(0, 0, s, s); ctx.fillStyle = '#2b211b'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.font = `700 ${s * .065}px monospace`;
    ['VOUS ÊTES', 'DÉJÀ SORTIS.', '', 'QUI EST RESTÉ ?'].forEach((line, i) => ctx.fillText(line, s / 2, s * (.30 + i * .13)));
  });
  const messageMat = new THREE.MeshStandardMaterial({ map: messageMap, transparent: true, roughness: 1, depthWrite: false });
  const messageMesh = mesh(new THREE.PlaneGeometry(1.6, 1.6), messageMat, messageGroup); messageMesh.position.set(0, 2.15, .10); tag(messageGroup, 'portrait', 'Écriture sur le mur');
  const handGroup = wallGroup(1, 5.75); anomaly('blood_handprint', handGroup);
  const handMap = texture((ctx, s) => {
    ctx.clearRect(0, 0, s, s); ctx.fillStyle = '#5c2e23'; ctx.globalAlpha = .84;
    ctx.beginPath(); ctx.ellipse(s * .5, s * .60, s * .15, s * .20, -.13, 0, Math.PI * 2); ctx.fill();
    ctx.lineCap = 'round'; ctx.strokeStyle = '#5c2e23'; ctx.lineWidth = s * .052;
    const fingers = [[.36, .49, .27, .30], [.43, .43, .39, .15], [.51, .42, .51, .10], [.59, .43, .64, .17], [.62, .56, .75, .45]];
    for (const [x, y, ex, ey] of fingers) { ctx.beginPath(); ctx.moveTo(x * s, y * s); ctx.lineTo(ex * s, ey * s); ctx.stroke(); }
    ctx.lineWidth = s * .015; ctx.globalAlpha = .5; ctx.beginPath(); ctx.moveTo(s * .52, s * .70); ctx.lineTo(s * .54, s * .92); ctx.stroke();
  });
  const handMesh = mesh(new THREE.PlaneGeometry(.64, .80), new THREE.MeshStandardMaterial({ map: handMap, transparent: true, roughness: .74, depthWrite: false }), handGroup);
  handMesh.position.set(0, 2.10, .10); tag(handGroup, 'portrait', 'Empreinte couleur rouille');

  // Small environmental details keep the reference room legible and lived in.
  for (const side of [-1, 1]) {
    const fire = wallGroup(side, 10.2);
    box(.30, .45, .02, 0, 1.5, .10, mats.darkMetal, fire);
    panel(.25, .39, 0, 1.5, .12, labelTexture('09\nPROTOCOL\nOBSERVEZ.', '#c5c7ad', '#12312c'), fire, .1);
  }
  const introDoor = new THREE.Group(); introDoor.position.set(0, 0, 11.94); introDoor.rotation.y = Math.PI; world.add(introDoor);
  box(2.32, 2.84, .13, 0, 1.42, .02, mats.woodDark, introDoor);
  for (const x of [-.58, .58]) { box(1.10, 2.67, .06, x, 1.35, .12, mats.wood, introDoor); box(.05, .45, .10, x * .23, 1.1, .18, mats.brass, introDoor, .02); }
  panel(1.35, .25, 0, 3.07, .02, labelTexture('SECTEUR 09', '#c6b88f', '#213632'), introDoor, .3);
  const ceilingTarget = box(6.8, .05, 27, 0, 3.45, -2, new THREE.MeshBasicMaterial({ visible: false })); tag(ceilingTarget, 'ceiling', 'Le plafond');
  commonWorld.add(shadowFigure, ceilingEyes, floorTrail);
  const lowerCeiling = box(7.45, .13, 27.8, 0, 2.62, -2, mats.stone, commonWorld);
  anomaly('ceiling_lower', lowerCeiling); tag(lowerCeiling, 'ceiling', 'Plafond abaissé');
  const pulseWallGeometry = new THREE.PlaneGeometry(3.1, 2.22, 48, 36);
  const pulseWallMaterial = new THREE.MeshStandardMaterial({ color: 0xc9be9e, roughness: .88, side: THREE.DoubleSide });
  const pulseWall = mesh(pulseWallGeometry, pulseWallMaterial, commonWorld); pulseWall.rotation.y = -Math.PI / 2; pulseWall.position.set(3.69, 1.99, -1.8);
  anomaly('wall_pulse', pulseWall); tag(pulseWall, 'portrait', 'Paroi du secteur');
  const independentShadow = makeStranger(commonWorld, 1);
  independentShadow.rotation.x = -Math.PI / 2; independentShadow.scale.z = .008; independentShadow.position.set(.5, .025, -1.0);
  const shadowMaterial = new THREE.MeshBasicMaterial({ color: 0x010707, transparent: true, opacity: .79, depthWrite: false });
  independentShadow.traverse(object => { const m = object as THREE.Mesh; if (m.isMesh) { m.material = shadowMaterial; m.castShadow = false; } });
  anomaly('avatar_shadow', independentShadow); tag(independentShadow, 'player', 'Ombre sans inspecteur');
  const convergence = wallGroup(-1, 10.85); commonWorld.add(convergence);
  box(1.20, .80, .07, 0, 2.06, .08, mats.darkMetal, convergence, .025);
  function convergenceTexture(direction: 'left' | 'right', time: string) {
    return texture((ctx, size) => {
      ctx.fillStyle = '#142e2b'; ctx.fillRect(0, 0, size, size);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#b9ccae';
      ctx.font = `${size * .072}px monospace`; ctx.fillText('CONSIGNE DE CONVERGENCE', size / 2, size * .17);
      ctx.font = `${size * .36}px sans-serif`; ctx.fillText(direction === 'left' ? '←' : '→', size / 2, size * .45);
      ctx.font = `${size * .10}px monospace`; ctx.fillText(`SYNCHRO ${time}`, size / 2, size * .80);
    });
  }
  const convergenceDisplay = panel(1.10, .70, 0, 2.06, .121, convergenceTexture('right', '03:09'), convergence, .45);
  tag(convergence, 'radio', 'Flèche et horodatage de convergence');
  const reflectionSeat = new THREE.Group(); reflectionSeat.position.set(2.05, 0, 4.40); commonWorld.add(reflectionSeat);
  box(.48, .075, .48, 0, .465, 0, mats.darkMetal, reflectionSeat, .045);
  for (const x of [-.18, .18]) for (const z of [-.18, .18]) cylinder(.018, .43, x, .22, z, mats.brass, reflectionSeat);
  tag(reflectionSeat, 'chair', 'Siège vide du contrôle des reflets');
  const inspectionProps = createInspectionProps(); world.add(inspectionProps.root); targets.push(...inspectionProps.targets); occluders.push(...inspectionProps.colliders);
  const observationWorld = createObservationWorld(); world.add(observationWorld.root); targets.push(...observationWorld.targets); occluders.push(...observationWorld.colliders);
  const temporalWorld = createTemporalWorld(); world.add(temporalWorld.root); targets.push(...temporalWorld.targets); occluders.push(...temporalWorld.colliders);
  const shadowWorld=createShadowWorld();world.add(shadowWorld.root);targets.push(...shadowWorld.targets);
  const spokenWorld=createSpokenWorld();world.add(spokenWorld.root);targets.push(...spokenWorld.targets);

  // These reference stands have identical collision bounds for every observer.
  // When nobody else is present, numbered mannequins make the reflection count
  // observable in solo too. Only their reflected bodies can disappear.
  const witnessCenters = [{ x: .95, z: 3.05 }, { x: .95, z: 4.45 }];
  const witnessBodies: THREE.Group[] = [];
  const witnessMaterial = new THREE.MeshStandardMaterial({ color: 0xb8a887, roughness: .74 });
  const witnessJoints = new THREE.MeshStandardMaterial({ color: 0x3b5050, roughness: .5, metalness: .4 });
  for (const [index, center] of witnessCenters.entries()) {
    const stand = new THREE.Group(); stand.name = `Reflection witness stand ${index + 1}`; stand.position.set(center.x, 0, center.z); commonWorld.add(stand);
    cylinder(.16, .07, 0, .04, 0, mats.darkMetal, stand, .16, 24);
    cylinder(.022, .78, 0, .45, 0, mats.brass, stand, .022, 16);
    const body = new THREE.Group(); body.name = `Reflection witness body ${index + 1}`; body.userData.reflectionWitness = true; body.position.y = .1; body.rotation.y = Math.PI / 2; stand.add(body); witnessBodies.push(body);
    const torso = sphere(.19, 0, .84, 0, witnessMaterial, body, 20); torso.scale.set(1, 1.55, .52);
    sphere(.065, 0, 1.14, 0, witnessJoints, body, 16);
    const head = sphere(.12, 0, 1.29, 0, witnessMaterial, body, 24); head.scale.set(.82, 1.22, .86);
    for (const side of [-1, 1]) {
      sphere(.045, side * .22, 1.0, 0, witnessJoints, body, 16);
      const arm = cylinder(.039, .47, side * .235, .76, 0, witnessMaterial, body, .039, 16); arm.rotation.z = side * .07;
      sphere(.04, side * .252, .52, 0, witnessJoints, body, 16);
      cylinder(.048, .50, side * .085, .33, 0, witnessMaterial, body, .048, 16);
      box(.10, .065, .20, side * .085, .065, .025, witnessJoints, body, .025);
    }
    panel(.18, .13, 0, .91, .105, labelTexture(`T${index + 1}`, '#e1e9d6', '#253d3a'), body, .14);
  }
  function updateWitnessVisibility() {
    const alone = ![...peers.values()].some(peer => peer.group.visible);
    witnessBodies.forEach(body => { body.visible = active && alone; });
  }
  function updateInspectionRoster() {
    inspectionProps.setRoster(inspectionRoster ?? [selfIdentity, ...[...peers.entries()].filter(([, peer]) => peer.group.visible).map(([id, peer]) => ({ id, name: peer.name, slot: peer.slot }))]);
  }

  // Additional doors use actual frame, leaf, handle and number geometry.
  // No collision is introduced by a private visual perception.
  function additionalDoor(side: number, z: number, number: string, name: string) {
    const group = wallGroup(side, z); group.name = name;
    box(1.55, 2.76, .10, 0, 1.38, .08, mats.woodDark, group, .025);
    box(1.35, 2.54, .10, 0, 1.30, .15, mats.wood, group, .02);
    box(1.10, 1.40, .025, 0, 1.42, .215, mats.woodDark, group, .01);
    for (const x of [-.73, .73]) box(.065, 2.74, .055, x, 1.37, .185, mats.brass, group);
    box(1.52, .065, .055, 0, 2.73, .185, mats.brass, group);
    panel(.36, .24, 0, 2.30, .216, labelTexture(number, '#ddc797', '#282e25'), group, .16);
    box(.055, .27, .035, .52, 1.1, .22, mats.brass, group, .01);
    box(.18, .045, .065, .46, 1.16, .26, mats.brass, group, .012);
    return group;
  }
  const extraDoor = additionalDoor(1, -12.2, '905', 'Additional fifth chamber'); anomaly('extra_door', extraDoor); tag(extraDoor, 'door', 'Porte 905');
  const reflectedDoor = additionalDoor(-1, 3.75, '909', 'Reflection-only chamber'); reflectedDoor.visible = false;
  reflectedDoor.traverse(object => { const m = object as THREE.Mesh; if (m.isMesh) m.castShadow = false; });

  const rootGrowth = new THREE.Group(); rootGrowth.name = 'Roots below chamber 901'; rootGrowth.position.set(-3.43, .035, 0); world.add(rootGrowth);
  anomaly('root_under_door', rootGrowth); tag(rootGrowth, 'door', 'Seuil de la chambre 901');
  const rootMaterial = new THREE.MeshStandardMaterial({ color: 0x9b8e58, roughness: .91 });
  for (let branch = 0; branch < 5; branch++) {
    const z = (branch - 2) * .22;
    const path = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, z), new THREE.Vector3(.30, .035, z - .05),
      new THREE.Vector3(.66, .018, z + Math.sin(branch) * .13), new THREE.Vector3(1.16 - branch * .065, .008, z + Math.cos(branch) * .19),
    ]);
    mesh(new THREE.TubeGeometry(path, 36, .023 + (4 - branch) * .003, 7, false), rootMaterial, rootGrowth);
    const fork = new THREE.CatmullRomCurve3([path.getPoint(.40), path.getPoint(.63).add(new THREE.Vector3(.04, 0, .14)), path.getPoint(.81).add(new THREE.Vector3(-.04, -.008, .30))]);
    mesh(new THREE.TubeGeometry(fork, 20, .013, 6, false), rootMaterial, rootGrowth);
  }
  const water = new THREE.Group(); water.name = 'Upward wall droplets'; water.position.set(3.50, 0, -2.25); water.rotation.y = -Math.PI / 2; world.add(water);
  anomaly('water_up_wall', water); tag(water, 'portrait', 'Panneau du couloir');
  const waterMaterial = new THREE.MeshStandardMaterial({ color: 0x548e99, roughness: .23, metalness: .24, emissive: 0x0d282d, emissiveIntensity: .3 });
  const waterTrailMaterial = new THREE.MeshStandardMaterial({ color: 0x457985, roughness: .25, transparent: true, opacity: .64, depthWrite: false });
  const wallDrops: THREE.Mesh[] = [], wallTrails: THREE.Mesh[] = [];
  for (let index = 0; index < 8; index++) {
    const drop = sphere(.031, (index - 3.5) * .14, .30, .015, waterMaterial, water, 16); drop.scale.set(.72, 1.65, .55); drop.name = `Ascending wall drop ${index + 1}`; wallDrops.push(drop);
    const trail = mesh(new THREE.PlaneGeometry(.033, .46), waterTrailMaterial, water); trail.position.set(drop.position.x, .07, .001); wallTrails.push(trail);
  }
  // A fixed gasket is part of the reference. The anomaly opens its dark gap
  // along the frame without moving the door, terminal, player or collision.
  const gasket = new THREE.Group(); gasket.name = 'Diagnostic exit gasket'; world.add(gasket);
  const gasketMaterial = new THREE.MeshStandardMaterial({ color: 0x06100e, roughness: .98 });
  const gasketParts = [
    box(.025, 2.68, .016, -.8425, 1.41, -15.32, gasketMaterial, gasket),
    box(.025, 2.68, .016, .8425, 1.41, -15.32, gasketMaterial, gasket),
    box(1.71, .025, .016, 0, .07, -15.32, gasketMaterial, gasket),
    box(1.71, .025, .016, 0, 2.75, -15.32, gasketMaterial, gasket),
  ];
  tag(gasket, 'exit', 'Joint du sas de diagnostic');
  function updateEnvironment(time: number) {
    rootGrowth.scale.x = effects.has('root_under_door') ? Math.min(1, .18 + time * .24) : 1;
    rootGrowth.userData.growth = rootGrowth.scale.x;
    wallDrops.forEach((drop, index) => {
      const progress = effects.has('water_up_wall') ? (index / wallDrops.length + time * .12) % 1 : index / wallDrops.length;
      drop.userData.progress = progress; drop.position.y = .32 + progress * 2.35;
      wallTrails[index].position.y = drop.position.y - .25;
    });
    const breath = effects.has('exit_breath') ? .5 + .5 * Math.sin(time * 1.1 - Math.PI / 2) : 0;
    gasket.userData.opening = breath;
    gasketParts.forEach((part, index) => { part.scale.set(index < 2 ? 1 + breath * 5 : 1, index < 2 ? 1 : 1 + breath * 5, 1); });
  }

  [desk, trolley, floatingChair, duplicateChair, sideTable, radio, phone, phoneReceiver, ...doorLeaves].forEach(batchGroup);

  // Batch static shell meshes by material. Inspection roots and moving props remain separate.
  world.updateMatrixWorld(true);
  const mergeBatches = new Map<THREE.Material, THREE.Mesh[]>();
  for (const child of [...world.children]) {
    const candidate = child as THREE.Mesh;
    if (!candidate.isMesh || candidate.userData.inspect || Array.isArray(candidate.material)) continue;
    const batch = mergeBatches.get(candidate.material) || []; batch.push(candidate); mergeBatches.set(candidate.material, batch);
  }
  for (const [material, batch] of mergeBatches) {
    if (batch.length < 3) continue;
    const copies = batch.map(m => {
      let geo = m.geometry.clone();
      if (geo.index) { const nonIndexed = geo.toNonIndexed(); geo.dispose(); geo = nonIndexed; }
      return geo.applyMatrix4(m.matrixWorld);
    });
    let start = 0; const parts = copies.map((geo, i): ShellPart => { const count = geo.attributes.position.count, part = { start, count, post: batch[i].userData.post === true }; start += count; return part; });
    const merged = mergeGeometries(copies, false);
    copies.forEach(geo => geo.dispose());
    if (!merged) continue;
    const combined = mesh(merged, material); combined.name = 'Batched architecture'; combined.userData.parts = parts;
    batch.forEach(m => { world.remove(m); m.geometry.dispose(); });
  }

  // Subtle motes: atmospheric particles, not noise covering the observation landmarks.
  const random = seeded(678);
  const particlePositions = new Float32Array(240 * 3);
  for (let i = 0; i < 240; i++) { particlePositions[i * 3] = random() * 7 - 3.5; particlePositions[i * 3 + 1] = random() * 3.1 + .2; particlePositions[i * 3 + 2] = random() * 27 - 15.5; }
  const particleGeometry = new THREE.BufferGeometry(); particleGeometry.setAttribute('position', new THREE.BufferAttribute(particlePositions, 3));
  const particles = new THREE.Points(particleGeometry, new THREE.PointsMaterial({ color: 0xb9c5ad, size: .014, transparent: true, opacity: .30, depthWrite: false, sizeAttenuation: true })); scene.add(particles);
  const flashlight = new THREE.SpotLight(0xf1e8d2, 0, 19, .37, .45, 1.4); flashlight.position.copy(camera.position); scene.add(flashlight, flashlight.target);
  // Keep the hotel entry ready; optional worlds are built only at first visit.
  // Returning reuses their objects, preserving geometry and avoiding duplicate targets.
  const reflectors: Reflector[] = [];
  let reflectionDepth = 0;
  function configureReflector(reflector: Reflector) {
    reflectors.push(reflector);
    resizeReflector(reflector);
    reflector.getReflectionCamera(camera).layers.enable(1);
    const capture = reflector.onBeforeRender;
    reflector.userData.reflectiveSurface = true;
    reflector.onBeforeRender = function (gl, renderingScene, renderingCamera, geometry, material, group) {
      if (reflectionDepth > 0 || (quality === 'low' && frame % 3 !== 0) || (quality === 'medium' && frame % 2 !== 0)) return;
      reflectionDepth++;
      const surfaceVisibility = reflectors.map(surface => surface.visible);
      const localVisible = selfAvatar.root.visible;
      const delayedVisible = reflectionAvatar.root.visible;
      const reflectedDoorVisible = reflectedDoor.visible;
      const peerVisibility = [...peers.values()].map(peer => ({ group: peer.group, visible: peer.group.visible }));
      const witnessVisibility = witnessBodies.map(body => body.visible);
      for (const surface of reflectors) if (surface !== reflector) surface.visible = false;
      reflector.getReflectionCamera(renderingCamera).layers.enable(1);
      if (effects.has('reflection_absent')) selfAvatar.root.visible = false;
      else if (['reflection_delay', 'reflection_independent', 'reflection_seated', 'reflection_badge_code'].some(effect => effects.has(effect))) { selfAvatar.root.visible = false; reflectionAvatar.root.visible = active; }
      reflectedDoor.visible = active && levelId === 'hotel' && reflector === mirror && effects.has('mirror_extra_door');
      if (effects.has('reflection_no_team')) {
        peerVisibility.forEach(({ group }) => { group.visible = false; });
        witnessBodies.forEach(body => { body.visible = false; });
      }
      const capturedModels = [selfAvatar, reflectionAvatar, doubleAvatar, ...[...peers.values()].map(peer => peer.model)];
      capturedModels.forEach(model => model.setReflectionPass(true));
      const restoreProjectedShadows=shadowWorld.reflectionMask();
      try { capture.call(reflector, gl, renderingScene, renderingCamera, geometry, material, group); }
      finally {
        restoreProjectedShadows();
        capturedModels.forEach(model => model.setReflectionPass(false));
        reflectors.forEach((surface, index) => { surface.visible = surfaceVisibility[index]; });
        reflectedDoor.visible = reflectedDoorVisible;
        peerVisibility.forEach(({ group, visible }) => { group.visible = visible; });
        witnessBodies.forEach((body, index) => { body.visible = witnessVisibility[index]; });
        selfAvatar.root.visible = localVisible; reflectionAvatar.root.visible = delayedVisible; reflectionDepth--;
      }
    };
  }
  configureReflector(mirror); configureReflector(hotelWindowGlass);
  // Public correspondence: one physical clipboard, reused across locations.
  // Its backing reaches the existing end wall; its face stays outside the
  // walkable bound z=11.3. No new obstacle, light or hidden-case dependency.
  const missionDocument = new THREE.Group();
  missionDocument.name = 'Consigne de relève — support physique';
  missionDocument.position.set(-1.8, 1.62, 11.98);
  missionDocument.rotation.y = Math.PI;
  commonWorld.add(missionDocument);
  box(.56, .76, .12, 0, 0, 0, mats.wood, missionDocument);
  const documentMaterial = new THREE.MeshStandardMaterial({ roughness: .93, metalness: 0,
    emissive: 0xffffff, emissiveIntensity: .08 });
  const documentPage = mesh(new THREE.PlaneGeometry(.44, .61), documentMaterial, missionDocument);
  documentPage.name = 'Feuillet public — copie à conserver';
  documentPage.position.set(0, -.025, .067);
  box(.16, .045, .018, 0, .297, .078, mats.brass, missionDocument);
  for(const x of [-.21,.21])box(.024, .024, .018, x, .32, .071, mats.brass, missionDocument);
  tag(missionDocument, 'mission-note', 'Consigne de relève · lire et conserver une copie');
  const documentMaps = new Map<string, THREE.Texture>();
  let documentId = '';
  function updateMissionDocument() {
    const note = missionNote(levelId);
    if(!note || note.id === documentId)return;
    documentId = note.id;
    let map = documentMaps.get(note.id);
    if(!map){
      map = texture((ctx,s)=>{
        ctx.fillStyle='#d7c9a7';ctx.fillRect(0,0,s,s);
        ctx.strokeStyle='#75664f';ctx.lineWidth=3;ctx.strokeRect(22,22,s-44,s-44);
        ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillStyle='#243b3b';
        ctx.font=`bold ${s*.058}px monospace`;ctx.fillText('PROTOCOLE 09',s/2,s*.13);
        ctx.font=`bold ${s*.12}px monospace`;ctx.fillText(note.id,s/2,s*.28);
        ctx.font=`${s*.046}px sans-serif`;ctx.fillText('CONSIGNE DE RELÈVE',s/2,s*.43);
        ctx.strokeStyle='#8e8067';ctx.lineWidth=2;
        for(let line=0;line<5;line++){ctx.beginPath();ctx.moveTo(s*.16,s*(.54+line*.042));ctx.lineTo(s*(line===4?.64:.84),s*(.54+line*.042));ctx.stroke();}
        ctx.font=`${s*.038}px sans-serif`;ctx.fillText('LIRE · CONSERVER UNE COPIE',s/2,s*.87);
      },512);
      documentMaps.set(note.id,map);
    }
    documentMaterial.map=map;documentMaterial.emissiveMap=map;documentMaterial.needsUpdate=true;
    missionDocument.userData.inspect.label=`Consigne ${note.id} · lire et conserver une copie`;
    missionDocument.userData.noteId=note.id;
  }
  function ensureLocation(id: Exclude<LevelId, 'hotel'>): LocationWorld {
    const existing = extraWorlds[id];
    if (existing) return existing;
    const location = createLocation(id);
    extraWorlds[id] = location;
    location.root.visible = false;
    scene.add(location.root); relief.apply(location.root); trimShadows(location.root); targets.push(...location.targets);
    for (const reflector of location.reflectors) configureReflector(reflector);
    if ('setQuality' in location) location.setQuality(quality);
    return location;
  }
  const presence = createPresenceModel(); scene.add(presence.root);
  const corridor = createCorridorStretch([world, hotelLights]);
  /** Under 3.5 cm an object is smaller than about two shadow texels: it only costs a draw. */
  function trimShadows(root: THREE.Object3D) {
    root.traverse(object => {
      const m = object as THREE.Mesh; if (!m.isMesh || !m.castShadow || !m.geometry) return;
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      if ((m.geometry.boundingSphere?.radius ?? 1) < .035) m.castShadow = false;
    });
  }
  for (const root of [world, commonWorld]) { relief.apply(root); trimShadows(root); }
  function resizeReflector(surface: Reflector) {
    surface.getRenderTarget().setSize(quality === 'high' ? 512 : quality === 'medium' ? 256 : 128,
      quality === 'high' ? 768 : quality === 'medium' ? 384 : 192);
  }
  tag(selfAvatar.root, 'player', 'Votre tenue d’inspection', { kind: 'self', id: selfIdentity.id });
  tag(selfAvatar.radio, 'radio', 'Votre talkie-walkie');
  tag(doubleAvatar.root, 'player', 'Un inspecteur en trop', { kind: 'double', id: selfIdentity.id });

  function look(dx: number, dy: number) {
    if (!alive || !graphicsAvailable) return;
    if(!Number.isFinite(dx)||!Number.isFinite(dy))return;
    if(cameraInvertY)dy=-dy;
    if (!active) return;
    pose.yaw -= dx * .0022; pose.pitch = THREE.MathUtils.clamp(pose.pitch - dy * .0022, -1.35, 1.35);
  }
  function fits(x: number, z: number) {
    if (x < -3.32 || x > 3.32 || z < -15.10 || z > 11.3) return false;
    if (Math.abs(x - 2.05) < .43 && Math.abs(z - 4.40) < .43) return false;
    if (witnessCenters.some(center => Math.abs(x - center.x) < .35 && Math.abs(z - center.z) < .35)) return false;
    const currentObstacles = levelId === 'hotel' ? occluders : ensureLocation(levelId).colliders;
    for (const c of currentObstacles) {
      if (effects.has('trolley_missing') && c.x === 2.66 && c.z === -3.76) continue;
      if (effects.has('chair_float') && c.x === -2.53 && c.z === 2.65) continue;
      if (Math.abs(x - c.x) < c.rx + .19 && Math.abs(z - c.z) < c.rz + .19) return false;
    }
    return true;
  }
  /** Public state: identical for every inspector of the passage and independent of `effects`. */
  function applyWeather() {
    if (levelId === 'hotel') { hotelWeather.setWeather(weather, cameraReduceMotion); return; }
    const location = ensureLocation(levelId);
    if ('setWeather' in location) location.setWeather(weather, cameraReduceMotion);
  }
  function applyView(view: PersonalView) {
    if (disposed) return;
    const contextChanged = (view.contextKey??'') !== motionContextKey;
    if (contextChanged) {
      motionContextKey=view.contextKey??'';lastMotionServerTime=-1;motionSnapshotAge=0;lastMotionReceipt=performance.now();
      target=null;poseHistory.length=0;environmentKey='';
    }
    const nextPhase = view.phase || phase, nextLoop = view.loop || 0;
    if (nextPhase !== phase || nextLoop !== loop) { target = null; presence.set(null); }
    phase = nextPhase; loop = nextLoop;
    effects = new Set((phase === 'reference' ? [] : view.effects || []).filter(e => (SCENE_EFFECTS as readonly string[]).includes(e)));
    const nextLevel = isLevelId(view.levelId) ? view.levelId : levelId;
    if (nextLevel !== levelId) { levelId = nextLevel; pose.x = 0; pose.z = 9; pose.yaw = 0; pose.pitch = 0; poseHistory.length = 0; target = null; }
    const nextEnvironmentKey = `${levelId}:${phase}:${loop}:${[...effects].sort().join(',')}`;
    if (nextEnvironmentKey !== environmentKey) {
      environmentKey = nextEnvironmentKey; environmentStarted = elapsed;
      // Every reference / inspect passage begins with a fresh clock baseline.
      clockMotionTime = elapsed;
      clockGazeSeconds = 0;
    }
    updateMissionDocument();
    weather = weatherFor(levelId, view.contextKey, loop); applyWeather();
    world.visible = levelId === 'hotel'; hotelLights.visible = levelId === 'hotel';
    inspectionProps.setView({ ...view, effects: [...effects], levelId });
    observationWorld.setView({ ...view, phase, loop, effects: [...effects], levelId });
    acoustics.setView({ ...view, phase, loop, effects: [...effects], levelId });
    footsteps.setView({ ...view, phase, loop, effects: [...effects], levelId });
    temporalWorld.setView({ ...view, phase, loop, effects: [...effects], levelId });
    spokenWorld.setView({ ...view, phase, loop, effects: [...effects], levelId });
    shadowWorld.setView({ ...view, phase, loop, effects: [...effects], levelId });
    const currentLocation = levelId === 'hotel' ? null : ensureLocation(levelId);
    for (const location of Object.values(extraWorlds)) location.root.visible = location === currentLocation;
    // Do not regenerate hidden worlds' relay textures or touch their clues.
    // Every visit reapplies the complete current view before the first render.
    if (currentLocation) {
      currentLocation.setView(effects, view.relayCode || '0909', { phase, variant: view.variant });
      if ('setOpening' in currentLocation) currentLocation.setOpening(temporalWorld.snapshot().shutterOpening);
    }
    for (const [key, object] of anomalyRoots) object.visible = effects.has(key);
    reflectedDoor.visible = false;
    const longer = levelId === 'hotel' && effects.has('hall_stretch');
    if (longer !== corridor.isActive()) { corridor.set(longer); poseHistory.length = 0; for (const peer of peers.values()) peer.group.position.z = corridor.z(peer.target.z); }
    updateEnvironment(elapsed - environmentStarted);
    updateWitnessVisibility();
    clockBody.visible = !effects.has('clock_missing');
    // Rest pose must be restored even when the previous turn ended mid-effect.
    coatShell.position.set(0, effects.has('coat_without_body') ? .68 : 1.49,
      effects.has('coat_without_body') ? .81 : .27);
    coatShell.rotation.y = 0; coatShell.rotation.z = 0;
    fireBody.material = effects.has('fire_extinguisher_full') ? fireClear : fireRed;
    if (!effects.has('fire_extinguisher_full')) fireMist.rotation.y = 0;
    (paintingCanvas.material as THREE.MeshStandardMaterial).map = effects.has('portrait_empty') ? portraitEmpty : portraitNormal;
    doorNumberMaterials.forEach((material, i) => { material.map = i === 0 && effects.has('door_number') ? wrongNumberMap : doorNumberMaps[i]; material.emissiveMap = material.map; });
    doorLeaves.forEach((leaf, i) => { leaf.rotation.y = i === 0 && effects.has('door_open') ? -1.12 : 0; });
    plants.forEach((p, i) => {
      const dead = i === 0 && effects.has('plant_dead');
      p.foliage.scale.set(1, i === 0 && effects.has('plant_tall') ? 1.85 : dead ? .68 : 1, 1);
      p.leaves.forEach(leaf => { leaf.material = dead ? deadLeafMat : plantLeafMat; });
    });
    trolley.visible = !effects.has('trolley_missing');
    mirror.visible = !effects.has('missing_reflection'); mirrorCover.visible = effects.has('missing_reflection');
    (exitSign.material as THREE.MeshStandardMaterial).map = effects.has('exit_false') ? falseExitMap : exitMap;
    (exitSign.material as THREE.MeshStandardMaterial).emissiveMap = effects.has('exit_false') ? falseExitMap : exitMap;
    (scene.fog as THREE.FogExp2).density = effects.has('corridor_fog') ? .115 : .013;
    (scene.fog as THREE.FogExp2).color.set(effects.has('corridor_fog') ? 0x364543 : 0x142326);
    hemi.intensity = effects.has('blackout') ? .13 : .68;
    moon.intensity = effects.has('blackout') ? .38 : 1.9;
    lightSources.forEach(({ light, base, color }) => {
      light.intensity = effects.has('blackout') ? base * .015 : base;
      light.color.copy(color);
      if (effects.has('red_light')) light.color.set(0xe92c1e);
    });
    (mats.glow as THREE.MeshStandardMaterial).emissive.set(effects.has('red_light') ? 0xff2010 : 0xffc878);
    (mats.glow as THREE.MeshStandardMaterial).emissiveIntensity = effects.has('blackout') ? .015 : 2;
    floatingChair.position.y = effects.has('chair_float') ? .72 : 0;
    floatingChair.rotation.z = 0;
    luggage.scale.set(1, 1, 1);
    phoneReceiver.position.y = effects.has('phone_float') ? .62 : .11;
    phoneReceiver.rotation.z = 0;
    endLamp.color.set(effects.has('exit_false') ? 0xe45d37 : effects.has('red_light') ? 0xe92c1e : 0x89cfca);
    const nextRelayCode = typeof view.relayCode === 'string' && /^\d{4}$/.test(view.relayCode) ? view.relayCode : '0909';
    if (nextRelayCode !== relayCode) {
      relayCode = nextRelayCode;
      const material = relayDisplay.material as THREE.MeshStandardMaterial;
      const oldMap = material.map;
      material.map = relayTexture(relayCode);
      material.emissiveMap = material.map;
      if (oldMap) { const index = textures.indexOf(oldMap); if (index >= 0) textures.splice(index, 1); oldMap.dispose(); }
    }
    const nextDirection = view.arrowDirection === 'left' ? 'left' : 'right';
    const nextTime = typeof view.syncTime === 'string' && /^\d{2}:\d{2}$/.test(view.syncTime) ? view.syncTime : '03:09';
    if (nextDirection !== arrowDirection || nextTime !== syncTime) {
      arrowDirection = nextDirection; syncTime = nextTime;
      const mat = convergenceDisplay.material as THREE.MeshStandardMaterial; const old = mat.map;
      mat.map = convergenceTexture(arrowDirection, syncTime); mat.emissiveMap = mat.map;
      if (old) { const index = textures.indexOf(old); if (index >= 0) textures.splice(index, 1); old.dispose(); }
    }
    pulseWallMaterial.color.set(levelId === 'hotel' ? 0xc9be9e : levelId === 'metro' ? 0x9ca9a1 : levelId === 'cabin' ? 0x846348 : levelId === 'archives' ? 0x7c8079 : 0xd1d9d2);
    selfAvatar.root.visible = active; reflectionAvatar.root.visible = false;
    doubleAvatar.root.visible = active && effects.has('avatar_double');
    reflectionAvatar.animate({ time: elapsed, speed: 0, independent: effects.has('reflection_independent'), seated: effects.has('reflection_seated'), badgeCode: effects.has('reflection_badge_code') ? String((Math.abs(selfIdentity.slot) + 1) % 4 + 1).padStart(2, '0') : undefined });
    refreshAvatarAppearance(0);
  }
  function setQuality(q: 'low' | 'medium' | 'high') {
    quality = q; postFx.set({ quality: q }); relief.setStrength(q === 'low' ? 0 : 1); renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q === 'high' ? 1.5 : q === 'medium' ? 1.25 : 1));
    renderer.shadowMap.enabled = q !== 'low';
    moon.shadow.mapSize.set(q === 'high' ? 2048 : 1024, q === 'high' ? 2048 : 1024);
    if (moon.shadow.map) { moon.shadow.map.dispose(); moon.shadow.map = null; }
    for (const surface of reflectors) resizeReflector(surface);
    hotelWeather.setQuality(q);
    for (const location of Object.values(extraWorlds)) if ('setQuality' in location) location.setQuality(q);
    particles.visible = q !== 'low'; currentWidth = 0;
  }
  function createPeer(id: string, name: string, slot: number, color?: number, outfit = 0) {
    const model = createInspector({ id, name, slot, color, outfit }); const group = model.root; peerGroup.add(group);
    tag(group, 'player', name, { kind: 'peer', id });
    tag(model.radio, 'radio', `Talkie-walkie de ${name}`);
    const result = { group, model, target: { x: 0, y: 1.67, z: 9, yaw: 0, pitch: 0 }, name, talking: false, slot, outfit };
    peers.set(id, result); return result;
  }
  function removePeer(id: string) {
    const peer = peers.get(id); if (!peer) return;
    shadowWorld.release(id);peerGroup.remove(peer.group); peers.delete(id);
    removeInspectionTargets(peer.group); peer.model.dispose();
  }
  function setPeers(items: any[]) {
    motionPeers = items.filter(item=>String(item.id)!==selfIdentity.id).slice(0,4).map(item=>({
      id:String(item.id??''),pose:{x:item.pose?.x,z:item.pose?.z,yaw:item.pose?.yaw},connected:item.connected!==false}));
    const ids = new Set<string>();
    items.forEach((item, index) => {
      const id = String(item.id || item.playerId || String(item.slot ?? index));
      if (id === selfIdentity.id) return;
      ids.add(id);
      const outfit = Number.isInteger(item.outfit) ? item.outfit : 0;
      if (peers.has(id) && peers.get(id)!.outfit !== outfit) removePeer(id);
      const peer = peers.get(id) || createPeer(id, String(item.name || item.label || `Inspecteur ${index + 1}`), Number.isInteger(item.slot) ? item.slot : index, typeof item.color === 'number' ? item.color : undefined, outfit);
      const p = item.pose || item;
      if (Number.isFinite(p.x) && Number.isFinite(p.z)) {
        peer.target = { x: THREE.MathUtils.clamp(p.x, -3.4, 3.4), y: 1.67, z: THREE.MathUtils.clamp(p.z, -15, 11.2), yaw: Number(p.yaw) || 0, pitch: Number(p.pitch) || 0 };
        if (!peer.group.userData.placed) { peer.group.position.set(peer.target.x, 0, corridor.z(peer.target.z)); peer.group.userData.placed = true; }
      }
      peer.group.visible = item.connected !== false;
      peer.talking = item.talking === true;
    });
    for (const id of [...peers.keys()]) if (!ids.has(id)) removePeer(id);
    updateWitnessVisibility(); updateInspectionRoster();
  }
  function refreshAvatarAppearance(speed: number) {
    const visiblePeers = [...peers.values()].filter(peer => peer.group.visible).sort((a, b) => a.slot - b.slot);
    selfAvatar.animate({ time: elapsed, speed, phase: selfPhase, talking, pitch: pose.pitch, ...avatarAnomalies(visiblePeers.length === 0, true), radioSignal: effects.has('radio_signal') });
    for (const peer of visiblePeers) peer.model.animate({ time: elapsed, speed: 0, talking: peer.talking, pitch: peer.target.pitch, ...avatarAnomalies(peer === visiblePeers[0]) });
  }
  function avatarAnomalies(selected: boolean, local = false): Partial<InspectorAnimation> {
    const reflectingPlaneX = Math.abs(pose.z + 12.25) < Math.abs(pose.z - 3.75) ? -3.5 : 3.5;
    return {
      mannequin: selected && effects.has('avatar_mannequin'), badgeMissing: selected && effects.has('avatar_badge_missing'),
      heightOffset: selected && effects.has('avatar_height_offset'), handsSwap: selected && effects.has('avatar_hands_swap'),
      noContact: selected && effects.has('avatar_no_contact'),
      visorTarget: selected && effects.has('avatar_visor_watch') ? new THREE.Vector3(local ? 2 * reflectingPlaneX - pose.x : pose.x, pose.y, corridor.z(pose.z)) : undefined,
    };
  }
  function setIdentity(identity: InspectorIdentity) {
    const next = { id: String(identity.id || 'local'), name: String(identity.name || 'Inspecteur').slice(0, 24), slot: Number.isInteger(identity.slot) ? identity.slot : 0, color: identity.color, outfit: identity.outfit ?? 0 };
    if (next.id === selfIdentity.id && next.name === selfIdentity.name && next.slot === selfIdentity.slot && next.color === selfIdentity.color && next.outfit === (selfIdentity.outfit ?? 0)) return;
    shadowWorld.release(selfIdentity.id);shadowWorld.interrupt();
    for (const model of [selfAvatar, reflectionAvatar, doubleAvatar]) { scene.remove(model.root); removeInspectionTargets(model.root); model.dispose(); }
    selfIdentity = next;
    selfAvatar = createInspector(next, { local: true }); reflectionAvatar = createInspector(next, { reflectionOnly: true, nameplate: false }); doubleAvatar = createInspector(next, { nameplate: false });
    scene.add(selfAvatar.root, reflectionAvatar.root, doubleAvatar.root);
    tag(selfAvatar.root, 'player', 'Votre tenue d’inspection', { kind: 'self', id: selfIdentity.id });
    tag(doubleAvatar.root, 'player', 'Un inspecteur en trop', { kind: 'double', id: selfIdentity.id });
    tag(selfAvatar.radio, 'radio', 'Votre talkie-walkie');
    selfAvatar.root.visible = active; reflectionAvatar.root.visible = false; doubleAvatar.root.visible = active && effects.has('avatar_double');
    poseHistory.length = 0; refreshAvatarAppearance(0); updateInspectionRoster();
  }
  function removeInspectionTargets(root: THREE.Object3D) {
    root.traverse(object => { const index = targets.indexOf(object); if (index >= 0) targets.splice(index, 1); });
  }
  function update(dt: number) {
    if (!alive || !graphicsAvailable) return;
    dt = THREE.MathUtils.clamp(Number.isFinite(dt) ? dt : .016, 0, .05); elapsed += dt; frame++;
    const oldX = pose.x, oldZ = pose.z;
    const width = Math.max(1, canvas.clientWidth || canvas.width || window.innerWidth);
    const height = Math.max(1, canvas.clientHeight || canvas.height || window.innerHeight);
    if (width !== currentWidth || height !== currentHeight) {
      currentWidth = width; currentHeight = height; renderer.setSize(width, height, false); camera.aspect = width / height; camera.updateProjectionMatrix();
    }
    if (active) {
      if (input.lookX || input.lookY) look((input.lookX || 0) * dt * 500, (input.lookY || 0) * dt * 500);
      const rawX = input.strafe || 0; const rawZ = input.forward || 0;
      const mag = Math.max(1, Math.hypot(rawX, rawZ));
      const speed = (input.sprint ? 3.65 : 2.30) * dt;
      const dx = (Math.cos(pose.yaw) * rawX - Math.sin(pose.yaw) * rawZ) / mag * speed;
      const dz = (-Math.sin(pose.yaw) * rawX - Math.cos(pose.yaw) * rawZ) / mag * speed;
      if (fits(pose.x + dx, pose.z)) pose.x += dx;
      if (fits(pose.x, pose.z + dz)) pose.z += dz;
      // No involuntary head bob: landmarks remain stable and camera sickness is reduced.
      camera.position.set(pose.x, pose.y, corridor.z(pose.z)); camera.rotation.set(pose.pitch, pose.yaw, 0, 'YXZ');
    } else {
      camera.position.set(-1.64 + (cameraReduceMotion ? 0 : Math.sin(elapsed * .055) * .12), 1.67, 9.55);
      camera.lookAt(.30 + (cameraReduceMotion ? 0 : Math.sin(elapsed * .05) * .16), 1.70, -7.2);
    }
    clockBody.getWorldPosition(clockWorldPoint);
    const clockDistance = clockWorldPoint.sub(camera.position);
    camera.getWorldDirection(clockLookDirection);
    const gazeOnClock = active && levelId === 'hotel'
      && clockDistance.lengthSq() < 100
      && clockLookDirection.dot(clockDistance.normalize()) > .985;
    // Retain the physical clock baseline for glances shorter than two seconds.
    if (effects.has('clock_stop_gaze') && gazeOnClock) clockGazeSeconds += dt;
    else clockGazeSeconds = 0;
    const clockFrozen = effects.has('clock_stop_gaze') && gazeOnClock && clockGazeSeconds >= 2;
    if (!clockFrozen) clockMotionTime += dt;
    secondHand.rotation.z = (effects.has('clock_reverse') ? 1 : -1) * (clockMotionTime % 60) / 60 * Math.PI * 2;
    if (effects.has('coat_without_body')) coatShell.rotation.y = Math.sin(elapsed * .55) * .035;
    if (effects.has('fire_extinguisher_full')) fireMist.rotation.y = elapsed * .32;
    if (effects.has('chair_float')) { floatingChair.position.y = .70 + Math.sin(elapsed * 1.65) * .07; floatingChair.rotation.z = Math.sin(elapsed * .73) * .025; }
    if (effects.has('phone_float')) { phoneReceiver.position.y = .60 + Math.sin(elapsed * 2) * .035; phoneReceiver.rotation.z = Math.sin(elapsed) * .12; }
    if (effects.has('luggage_breath')) { const breath = Math.sin(elapsed * 1.3); luggage.scale.set(1 + breath * .075, 1 + breath * .11, 1 + breath * .075); }
    if (effects.has('wall_pulse')) {
      const positions = pulseWallGeometry.attributes.position;
      for (let i = 0; i < positions.count; i++) {
        const x = positions.getX(i) / 1.55, y = positions.getY(i) / 1.11;
        positions.setZ(i, Math.max(0, (1 - x * x) * (1 - y * y)) * (.14 + Math.sin(elapsed * 1.4) * .11));
      }
      positions.needsUpdate = true; pulseWallGeometry.computeVertexNormals();
    }
    if (effects.has('avatar_shadow')) { independentShadow.rotation.z = Math.sin(elapsed * .7) * .85; independentShadow.position.x = .5 + Math.sin(elapsed * .35) * .28; }
    if (effects.has('shadow_figure')) { shadowFigure.lookAt(camera.position.x, shadowFigure.position.y, camera.position.z); }
    if (effects.has('red_light')) {
      const flicker = .92 + Math.sin(elapsed * 2.2) * .05; lightSources.forEach(({ light, base }) => light.intensity = base * flicker);
    }
    flashlight.intensity = flashlightOn && active ? 17 : 0;
    flashlight.position.copy(camera.position); flashlight.position.y -= .12;
    camera.getWorldDirection(vector); flashlight.target.position.copy(camera.position).addScaledVector(vector, 8);
    particles.rotation.y = Math.sin(elapsed * .02) * .01;
    if (levelId !== 'hotel') ensureLocation(levelId).update(elapsed);
    if (levelId === 'hotel') { inspectionProps.update(elapsed); hotelWeather.update(elapsed); }
    observationWorld.update(dt, pose, active && observationActive);
    acoustics.update(dt, pose, active && observationActive);
    motionSnapshotAge = Math.max(motionSnapshotAge+(Number.isFinite(dt)?Math.max(0,dt):0),(performance.now()-lastMotionReceipt)/1000);
    footsteps.update(dt,[{id:sharedMotion?selfIdentity.id:'training',x:pose.x,z:pose.z},...motionPeers.map(p=>({id:p.id,x:p.pose.x,z:p.pose.z,connected:p.connected}))],
      active && observationActive, !sharedMotion || motionSnapshotAge < 1.75);
    temporalWorld.update(dt, active && observationActive);
    const observatory=extraWorlds.observatory;
    if(levelId === 'observatory' && observatory && 'setOpening' in observatory)observatory.setOpening(temporalWorld.snapshot().shutterOpening);
    spokenWorld.update(dt,pose,active&&observationActive,temporalWorld.snapshot());
    const acousticFrame = acoustics.snapshot();
    musicLid.rotation.x = acousticFrame.musicPlaying ? -1.12 : 0;
    musicRoller.rotation.y = acousticFrame.musicAngle;
    if (!effects.has('phone_float')) {
      phoneReceiver.position.y = acousticFrame.phoneLifted ? .30 : .11;
      phoneReceiver.rotation.z = acousticFrame.phoneLifted ? -.20 : 0;
    }
    updateEnvironment(elapsed - environmentStarted);
    updateWitnessVisibility();
    const selfSpeed = active && dt > 0 ? Math.hypot(pose.x - oldX, corridor.z(pose.z) - corridor.z(oldZ)) / dt : 0, selfHeading = headingOf(pose.x - oldX, pose.z - oldZ, pose.yaw);
    selfAvatar.root.position.set(pose.x, 0, corridor.z(pose.z)); selfAvatar.root.rotation.y = pose.yaw; selfAvatar.root.visible = active;
    const connectedPeers = [...peers.values()].filter(peer => peer.group.visible).sort((a, b) => a.slot - b.slot);
    selfPhase += pathOf(selfHeading).way * strideRate(selfSpeed) * dt;
    selfAvatar.animate({ time: elapsed, speed: selfSpeed, heading: selfHeading, phase: selfPhase, talking, pitch: pose.pitch, ...avatarAnomalies(connectedPeers.length === 0, true), radioSignal: effects.has('radio_signal') });
    // Keep a full second of history without making its duration depend on refresh rate.
    if (active && dt > 0 && (!poseHistory.length || elapsed - poseHistory[poseHistory.length - 1].time >= 1 / 120)) {
      poseHistory.push({ time: elapsed, pose: { ...pose }, speed: selfSpeed, heading: selfHeading, phase: selfPhase, talking });
      while (poseHistory.length > 2 && poseHistory[1].time < elapsed - 1.15) poseHistory.shift();
      while (poseHistory.length > 180) poseHistory.shift();
    }
    let remembered = { time: elapsed, pose: { ...pose }, speed: selfSpeed, heading: selfHeading, phase: selfPhase, talking };
    if (effects.has('reflection_delay') && poseHistory.length) {
      remembered = poseHistory[0];
      for (const sample of poseHistory) { if (sample.time <= elapsed - 1) remembered = sample; else break; }
    }
    reflectionAvatar.root.position.set(remembered.pose.x, 0, corridor.z(remembered.pose.z)); reflectionAvatar.root.rotation.y = remembered.pose.yaw;
    if (effects.has('reflection_seated')) { reflectionAvatar.root.position.set(2.05, 0, 4.40); reflectionAvatar.root.rotation.y = -Math.PI / 2; }
    reflectionAvatar.animate({ time: effects.has('reflection_delay') ? remembered.time : elapsed, speed: remembered.speed, heading: remembered.heading, phase: remembered.phase, talking: remembered.talking, pitch: remembered.pose.pitch, independent: effects.has('reflection_independent'), seated: effects.has('reflection_seated'), badgeCode: effects.has('reflection_badge_code') ? String((Math.abs(selfIdentity.slot) + 1) % 4 + 1).padStart(2, '0') : undefined });
    reflectionAvatar.root.visible = false;
    doubleAvatar.root.position.set(-1.15, 0, -4.8); doubleAvatar.root.rotation.y = Math.atan2(-(pose.x + 1.15), -(pose.z + 4.8));
    doubleAvatar.root.visible = active && effects.has('avatar_double'); doubleAvatar.animate({ time: elapsed, speed: 0 });
    for (const peer of peers.values()) {
      const before = peer.group.position.clone();
      peer.group.position.lerp(new THREE.Vector3(peer.target.x, peer.group.position.y, corridor.z(peer.target.z)), 1 - Math.exp(-dt * 12));
      const delta = Math.atan2(Math.sin(peer.target.yaw - peer.group.rotation.y), Math.cos(peer.target.yaw - peer.group.rotation.y));
      peer.group.rotation.y += delta * (1 - Math.exp(-dt * 12));
      const heading = headingOf(peer.group.position.x - before.x, peer.group.position.z - before.z, peer.group.rotation.y);
      const speed = dt > 0 ? before.distanceTo(peer.group.position) / dt : 0;
      // Hysteresis: a colleague standing at the limit never alternates between two meshes.
      const away = Math.hypot(peer.group.position.x - camera.position.x, peer.group.position.z - camera.position.z);
      peer.model.setFarDetail(away > (peer.model.isFarDetail() ? 8 : 9.5));
      peer.model.animate({ time: elapsed, speed, heading, talking: peer.talking, pitch: peer.target.pitch, ...avatarAnomalies(peer === connectedPeers[0]) });
    }
    shadowWorld.update(dt,selfIdentity.id,[{id:selfIdentity.id,x:pose.x,z:pose.z,yaw:pose.yaw,talking},...motionPeers.map(p=>({id:p.id,x:p.pose.x,z:p.pose.z,yaw:p.pose.yaw,connected:p.connected,talking:peers.get(p.id)?.talking}))],
      [selfAvatar,...[...peers.values()].map(p=>p.model)],active&&observationActive,sharedMotion,!sharedMotion||motionSnapshotAge<1.75);
    if (frame % 4 === 0 && active) {
      raycaster.setFromCamera(center, camera); raycaster.far = 5.8;
      const hits = raycaster.intersectObjects(targets, true);
      target = null;
      for (const hit of hits) {
        let object: THREE.Object3D | null = hit.object;
        let visible = true; let found = null;
        while (object) { if (!object.visible) visible = false; if (object.userData.inspect && !found) found = object.userData.inspect; object = object.parent; }
        if (visible && found) { target = found; break; }
      }
    } else if (!active) target = null;
    presence.update(dt, elapsed, pose, cameraReduceMotion);
    renderer.info.reset?.();
    drawFrame();
    if (!shaderCompiled) { shaderCompiled = true; opts.onReady?.(); }
  }
  function drawFrame() {
    // Crossing a colleague must not show the inside of a helmet. Layer 1 keeps that body in every mirror.
    const hidden: [THREE.Object3D, number][] = [];
    for (const p of peers.values()) if (p.group.visible && Math.hypot(p.group.position.x - camera.position.x, p.group.position.z - camera.position.z) < .38)
      p.group.traverse(o => { hidden.push([o, o.layers.mask]); o.layers.set(1); });
    try { if (postFx.active) postFx.render(scene, camera); else renderer.render(scene, camera); }
    finally { for (const [o, mask] of hidden) o.layers.mask = mask; }
  }
  /** C15 — a small copy of this player's own frame. Nothing leaves the device from here. */
  function capturePhoto(limit = 11_800): { data: string; landmark: string } | null {
    if (!alive || !graphicsAvailable || !active || phase !== 'inspect') return null;
    drawFrame(); // The drawing buffer is only readable in the task that filled it.
    const width = 320, height = Math.max(120, Math.min(320, Math.round(width * canvas.height / Math.max(1, canvas.width))));
    const copy = document.createElement('canvas'); copy.width = width; copy.height = height;
    const ctx = copy.getContext('2d'); if (!ctx) return null; ctx.drawImage(canvas, 0, 0, width, height);
    for (const q of [.72, .55, .4, .28, .18]) { const data = copy.toDataURL('image/jpeg', q); if (data.length <= limit) return { data, landmark: target?.label ?? 'Vue d’ensemble' }; }
    return null;
  }
  function getStats() {
    let triangles = 0, meshes = 0;
    scene.traverse(obj => {
      const m = obj as THREE.Mesh;
      if (m.isMesh && m.geometry) { meshes++; triangles += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position?.count || 0) / 3; }
    });
    function count(group: THREE.Object3D) { let total = 0; group.traverse(object => { const m = object as THREE.Mesh; if (m.isMesh) total += (m.geometry.index?.count || m.geometry.attributes.position?.count || 0) / 3; }); return Math.round(total); }
    const common = count(commonWorld);
    // null means not constructed, never a claimed zero-cost world.
    const levelTriangles: Record<LevelId, number | null> = { hotel: count(world) + common, metro: null, clinic: null, cabin: null, observatory: null, archives: null };
    for (const location of Object.values(extraWorlds)) levelTriangles[location.id] = count(location.root) + common;
    const loadedLevels: LevelId[] = ['hotel', ...Object.keys(extraWorlds) as Exclude<LevelId, 'hotel'>[]];
    return { sceneTriangles: Math.round(triangles), meshes, levelId, loadedLevels, levelTriangles, activeLevelTriangles: levelTriangles[levelId], inspectorTriangles: count(selfAvatar.root), reflectiveSurfaces: reflectors.length, activeReflectiveSurfaces: 2, drawCalls: renderer.info.render.calls, renderedTriangles: renderer.info.render.triangles, quality, supportedEffects: [...SCENE_EFFECTS] };
  }
  function getInspection() {
    const observed = target;
    if (observed?.id === 'player' || observed?.id === 'mirror') {
      let model: InspectorModel | undefined;
      if (observed.id === 'mirror' && !effects.has('reflection_absent') && !effects.has('missing_reflection')) model = ['reflection_delay', 'reflection_independent', 'reflection_seated', 'reflection_badge_code'].some(effect => effects.has(effect)) ? reflectionAvatar : selfAvatar;
      if (observed.id === 'player' && observed.inspector) {
        // Display names are not unique and may equal labels used by authored anomalies.
        const identity = observed.inspector;
        if (identity.kind === 'peer') model = peers.get(identity.id)?.model;
        else if (identity.id === selfIdentity.id) model = identity.kind === 'self' ? selfAvatar : doubleAvatar;
      }
      if (model) return { title: observed.id === 'mirror' ? 'Badge dans le miroir' : 'Badge physique', location: observed.label, lines: model.badge.userData.code ? [`INSPECTEUR ${model.badge.userData.code}`, 'PARALLAXE'] : ['PLAQUE VIERGE'] };
    }
    return levelId === 'hotel' ? shadowWorld.getReading(observed?.id) ?? observationWorld.getReading(observed?.id) ?? inspectionProps.getReading(observed?.id) : ensureLocation(levelId).getReading(observed);
  }
  function dispose() {
    if (disposed) return; disposed = true; alive = false; graphicsAvailable = false;
    corridor.dispose();
    scene.remove(presence.root); presence.dispose();
    canvas.removeEventListener?.('webglcontextlost', onContextLost);
    canvas.removeEventListener?.('webglcontextrestored', onContextRestored);
    world.remove(shadowWorld.root);shadowWorld.dispose();
    world.remove(inspectionProps.root); inspectionProps.dispose();
    world.remove(observationWorld.root); observationWorld.dispose();
    world.remove(temporalWorld.root); temporalWorld.dispose();
    world.remove(spokenWorld.root);spokenWorld.dispose();
    for (const model of [selfAvatar, reflectionAvatar, doubleAvatar, ...[...peers.values()].map(peer => peer.model)]) { scene.remove(model.root); peerGroup.remove(model.root); model.dispose(); }
    for (const location of Object.values(extraWorlds)) { scene.remove(location.root); location.dispose(); }
    const geometries = new Set<THREE.BufferGeometry>(); const materials = new Set<THREE.Material>();
    scene.traverse(obj => { const m = obj as THREE.Mesh; if (m.geometry) geometries.add(m.geometry); if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach(mat => materials.add(mat)); });
    // Both interchangeable shell materials belong to the scene lifecycle,
    // including the one not currently attached to the cylinder.
    materials.add(fireRed); materials.add(fireClear);
    geometries.forEach(g => g.dispose()); materials.forEach(m => m.dispose()); textures.forEach(t => t.dispose());
    hotelWeather.dispose(); mirror.getRenderTarget().dispose(); hotelWindowGlass.getRenderTarget().dispose(); environmentTarget.dispose(); relief.dispose(); postFx.dispose(); renderer.dispose();
  }
  function onContextLost(event: Event) {
    event.preventDefault(); // Opt in to the browser's restoration protocol.
    if (disposed || !graphicsAvailable) return;
    graphicsAvailable = false;
    input = { forward: 0, strafe: 0 }; observationActive = false; talking = false;
    target = null; poseHistory.length = 0; shadowWorld.interrupt();
    opts.onGraphicsState?.('lost');
  }
  function onContextRestored() {
    if (disposed || graphicsAvailable) return;
    try {
      // Three restores buffers; generated render-target contents need a fresh bake.
      const fresh = bakeEnvironment();
      environmentTarget.dispose(); environmentTarget = fresh; scene.environment = fresh.texture;
      renderer.info.autoReset = false;
      postFx.release();
      for (const surface of reflectors) surface.getRenderTarget().dispose();
      setQuality(quality);
      input = { forward: 0, strafe: 0 }; observationActive = false; talking = false;
      target = null; poseHistory.length = 0; shadowWorld.interrupt();
      graphicsAvailable = true;
    } catch {
      // Keep the failure local and generic: no driver or private scene details.
      graphicsAvailable = false; opts.onGraphicsState?.('failed'); return;
    }
    opts.onGraphicsState?.('restored');
  }
  canvas.addEventListener?.('webglcontextlost', onContextLost);
  canvas.addEventListener?.('webglcontextrestored', onContextRestored);
  setQuality(window.innerWidth < 750 ? 'medium' : 'high');
  applyView({ effects: [], phase: 'menu', loop: 0 });
  return {
    update,
    isGraphicsAvailable: () => !disposed && graphicsAvailable,
    setInput(next: SceneInput) { if (alive && graphicsAvailable) input = { ...next }; },
    look,
    setView: applyView,
    getPose: () => ({ ...pose }),
    setPose(next: Partial<ScenePose>) {
      if (Number.isFinite(next.x)) pose.x = THREE.MathUtils.clamp(next.x!, -3.32, 3.32);
      if (Number.isFinite(next.z)) pose.z = THREE.MathUtils.clamp(next.z!, -15.10, 11.3);
      if (Number.isFinite(next.yaw)) pose.yaw = next.yaw!;
      if (Number.isFinite(next.pitch)) pose.pitch = THREE.MathUtils.clamp(next.pitch!, -1.35, 1.35);
    },
    setPeers,
    setIdentity,
    setSpokenIdentity:spokenWorld.setIdentity,
    getSpokenFrame:spokenWorld.snapshot,
    setInspectionRoster(members: InspectionMember[] | null) { inspectionRoster = members?.map(member => ({ ...member })) ?? null; updateInspectionRoster(); },
    setTalking(next: boolean) { talking = !!next; },
    capturePhoto,
    setPresence(next: PublicPresence | null) { presence.set(phase === 'inspect' && next ? { ...next, z: corridor.z(next.z) } : null); },
    setQuality,
    /** 0 = direct rendering. Comfort setting only: every clue is authored to be readable without it. */
    setPostEffects(intensity: number) { postFx.set({ intensity }); },
    setCameraPreferences(next: {fov?:number;invertY?:boolean;reduceMotion?:boolean}) {
      if(Number.isFinite(next.fov)) {
        const fov=THREE.MathUtils.clamp(next.fov!,50,95);
        if(camera.fov!==fov){camera.fov=fov;camera.updateProjectionMatrix();}
      }
      if(typeof next.invertY==='boolean')cameraInvertY=next.invertY;
      if(typeof next.reduceMotion==='boolean'){cameraReduceMotion=next.reduceMotion;applyWeather();}
    },
    setFlashlight(on: boolean) { flashlightOn = on; },
    setActive(next: boolean) { if(!next)shadowWorld.interrupt();active = next; input = { forward: 0, strafe: 0 }; selfAvatar.root.visible = active; reflectionAvatar.root.visible = false; doubleAvatar.root.visible = active && effects.has('avatar_double'); updateWitnessVisibility(); },
    setObservationActive(next: boolean) { observationActive = next === true;if(!observationActive)shadowWorld.interrupt(); },
    getShadowFrame: shadowWorld.snapshot,
    getTarget: () => target,
    getWeather: () => weather,
    getMissionDocument: () => !disposed && graphicsAvailable && active && observationActive
      && (phase==='reference'||phase==='inspect') && target?.id==='mission-note'
      ? {id:documentId,levelId} : null,
    getInspection,
    getAcousticFrame: () => {
      if(isPropTarget(target?.id))temporalWorld.focus(target!.id as import('./temporal-state').PropTarget);
      const a=acoustics.snapshot(),t=temporalWorld.snapshot(),anchor=t.focus?PROP_ANCHORS[t.focus]:null;
      const nearby=anchor&&Math.hypot(pose.x-anchor[0],pose.z-anchor[2])<=3.6;
      const f=footsteps.snapshot(),s=spokenWorld.snapshot();
      const ownStepPrefix=`step-${sharedMotion?selfIdentity.id:'training'}-`;
      return {...a,active:a.active||f.active,key:`${a.key}:${f.key}`,voices:[...a.voices,...t.voices,...s.voices,...f.voices.filter(v=>!v.id.startsWith(ownStepPrefix))],caption:s.caption|| (nearby&&t.caption?t.caption:f.caption&&a.focus==='rain'?f.caption:a.caption)};
    },
    setSharedInteractions: (events:readonly PropEvent[]|null,serverTime?:number) => {
      sharedMotion=events!==null;
      if(events===null){lastMotionServerTime=-1;motionSnapshotAge=0;lastMotionReceipt=performance.now();}
      else if(Number.isSafeInteger(serverTime)&&serverTime!>lastMotionServerTime){lastMotionServerTime=serverTime!;motionSnapshotAge=0;lastMotionReceipt=performance.now();}
      temporalWorld.sync(events,serverTime);
    },
    getFootstepFrame: footsteps.snapshot,
    getTemporalFrame: temporalWorld.snapshot,
    getPropTarget: () => active&&observationActive&&isPropTarget(target?.id)&&((target?.id==='observatory-shutters')===(levelId==='observatory'))&&['hotel','observatory'].includes(levelId)?target!.id as import('./temporal-state').PropTarget:null,
    activateProp() { if(!active||!observationActive||!['hotel','observatory'].includes(levelId)||!isPropTarget(target?.id)||(target?.id==='observatory-shutters')!==(levelId==='observatory'))return false;if(target!.id!=='service-radio')spokenWorld.stop();return temporalWorld.activate(target!.id as import('./temporal-state').PropTarget,pose); },
    listen() {
      if (!active || !observationActive || levelId !== 'hotel') return false;
      const t = target;
      if(t&&['phone','music-box','door','window','stars'].includes(t.id)){temporalWorld.clearFocus();spokenWorld.stop();}
      if (t?.id === 'phone' && !effects.has('phone_float')) return acoustics.activate('phone');
      if (t?.id === 'music-box') return acoustics.activate('music-box');
      if (t?.id === 'door' && t.label.includes('903')) return acoustics.activate('door');
      if (t?.id === 'window' || t?.id === 'stars') return acoustics.activate('rain');
      return false;
    },
    stopListening() { acoustics.stop(); temporalWorld.clearFocus(); spokenWorld.stop(); },
    dispose,
    canMeasureReference: () => phase==='reference'&&effects.size===0,
    getFrameStats: () => ({drawCalls:renderer.info.render.calls,triangles:renderer.info.render.triangles,
      geometries:renderer.info.memory?.geometries??0,textures:renderer.info.memory?.textures??0,
      width:canvas.width||canvas.clientWidth,height:canvas.height||canvas.clientHeight,quality}),
    getStats,
  };
}
