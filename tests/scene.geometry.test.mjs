/**
 * CPU-only scene verification. Uses the real Three.js geometry, transforms,
 * raycaster and materials. The WebGL renderer, canvas drawing and PMREM capture
 * are explicitly stubbed because CI may have no graphics context.
 *
 * This does NOT certify pixels, lighting appearance, shaders, FPS or GPU support.
 * Run from the repository root: node tests/scene.geometry.test.mjs
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import ts from 'typescript';
import * as THREE from 'three';

const require = createRequire(import.meta.url);
const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'parallaxe-scene-geometry-'));
const originalWindow = globalThis.window;
const originalDocument = globalThis.document;
const originalCapture = globalThis.__parallaxeGeometryRenderer;
const passed = [];
let game;
let finalStats;
let entryStats;

function check(name, callback) {
  callback();
  passed.push(name);
}

function canvasStub() {
  const canvas = { width: 0, height: 0, __text: [] };
  const drawing = new Proxy({}, {
    get(object, key) {
      if (key === 'createLinearGradient') return () => ({ addColorStop() {} });
      if (key === 'fillText') return text => canvas.__text.push(text);
      return object[key] || (() => {});
    },
    set(object, key, value) { object[key] = value; return true; },
  });
  canvas.getContext = () => drawing;
  return canvas;
}

try {
  const threeModule = pathToFileURL(path.join(path.dirname(require.resolve('three')), 'three.module.js')).href;
  let source = ts.transpileModule(fs.readFileSync(path.join(project, 'src/game/scene.ts'), 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
  }).outputText;
  source = source.replace("import * as THREE from 'three';", `
    import * as THREE_REAL from ${JSON.stringify(threeModule)};
    const THREE = {
      ...THREE_REAL,
      WebGLRenderer: class {
        constructor() {
          this.shadowMap = {};
          this.capabilities = { getMaxAnisotropy: () => 8 };
          this.info = { render: { calls: 0, triangles: 0 }, memory:{geometries:14,textures:7}, reset:()=>{this.info.render.calls=0;this.info.render.triangles=0;this.resets=(this.resets||0)+1;} };
          this.xr = { enabled: false }; this.autoClear = true; this.renderTarget = null;
          this.state = { buffers: { depth: { setMask() {} } }, viewport() {} };
          this.captures = [];
          globalThis.__parallaxeGeometryRenderer = this;
        }
        setClearColor() {}
        setPixelRatio(value) { this.pixelRatio = value; }
        setSize() {}
        getRenderTarget() { return this.renderTarget; }
        setRenderTarget(value) { this.renderTarget = value; }
        render(scene, camera) {
          this.info.render.calls+=3;this.info.render.triangles+=60;
          this.scene = scene; this.camera = camera;
          scene.updateMatrixWorld(true); camera.updateMatrixWorld(true);
          if (this.renderTarget) this.captures.push({
            localVisible: scene.children.find(object => object.userData.localInspector)?.visible,
            reflectedBodyVisible: scene.children.find(object => object.userData.reflectionOnly)?.visible,
            cameraLayers: camera.layers.mask,
            reflectedDoorVisible: scene.getObjectByName('Reflection-only chamber')?.visible,
            witnesses: [1, 2].map(index => scene.getObjectByName('Reflection witness body ' + index)?.visible),
            peers: Object.fromEntries(scene.getObjectByName('Connected inspectors').children.map(object => [object.userData.inspector.id, object.visible])),
          });
        }
        dispose() { this.disposed = true; }
      },
      PMREMGenerator: class {
        fromScene() {
          const renderer=globalThis.__parallaxeGeometryRenderer;
          if(renderer.failEnvironment)throw new Error('GPU allocation failed');
          const result={texture:new THREE_REAL.Texture(),disposeCount:0,dispose(){this.disposeCount++;}};
          (renderer.environmentTargets??=[]).push(result);return result;
        }
        dispose() {}
      },
    };
  `);
  source = source.replace(/from '(three\/addons\/[^']+)'/g, (_, specifier) => `from ${JSON.stringify(pathToFileURL(require.resolve(specifier)).href)}`);
  for (const name of ['levels', 'mission-records', 'inspector-anatomy','corridor-stretch','avatar', 'material-relief', 'post-fx', 'presence-model', 'weather', 'weather-world', 'inspection-data', 'observatory', 'archives', 'cabin', 'location-clues', 'locations', 'inspection-props', 'observation-state', 'observation-world', 'acoustic-state','spoken-timing','spoken-state','spoken-world', 'shadow-state','body-shadow','shadow-world','footstep-state', 'temporal-state', 'lift-world', 'temporal-world']) {
    let module = ts.transpileModule(fs.readFileSync(path.join(project, `src/game/${name}.ts`), 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
    module = module.replace("from 'three'", `from ${JSON.stringify(threeModule)}`);
    module = module.replace(/from '(three\/addons\/[^']+)'/g, (_, specifier) => `from ${JSON.stringify(pathToFileURL(require.resolve(specifier)).href)}`);
    module = module.replace(/from '(\.\/(?:levels|mission-records|inspector-anatomy|corridor-stretch|avatar|material-relief|post-fx|presence-model|presence|weather|weather-world|archives|observatory|cabin|location-clues|locations|inspection-data|inspection-props|observation-state|observation-world|acoustic-state|spoken-timing|spoken-state|spoken-world|shadow-state|body-shadow|shadow-world|footstep-state|temporal-state|lift-world|temporal-world))'/g, (_, specifier) => `from ${JSON.stringify(pathToFileURL(path.join(directory, specifier + '.mjs')).href)}`);
    const compiledModule = path.join(directory, `${name}.mjs`); fs.writeFileSync(compiledModule, module);
    source = source.replace(`from './${name}'`, `from ${JSON.stringify(pathToFileURL(compiledModule).href)}`);
  }
  const compiled = path.join(directory, 'scene.mjs');
  fs.writeFileSync(compiled, source);
  globalThis.document = { createElement: () => canvasStub() };
  globalThis.window = { innerWidth: 1440, innerHeight: 900, devicePixelRatio: 2 };
  const { createScene, SCENE_EFFECTS } = await import(pathToFileURL(compiled).href);
  const { createInspector } = await import(pathToFileURL(path.join(directory, 'avatar.mjs')).href);
  let onReadyCount = 0;
  game = createScene({ clientWidth: 1440, clientHeight: 900 }, { onReady() { onReadyCount++; } });
  game.update(0);
  const renderer = globalThis.__parallaxeGeometryRenderer;
  const scene = renderer.scene;
  check('entry constructs only Saint-Clair; other worlds remain unallocated until visited', () => {
    const stats=game.getStats();entryStats=stats;
    assert.deepEqual(stats.loadedLevels,['hotel']);
    assert.equal(stats.reflectiveSurfaces,2);
    for(const id of ['metro','clinic','cabin','observatory','archives'])assert.equal(stats.levelTriangles[id],null);
  });
  check('first visit builds only that location, retains quality and reuses its resources on return', () => {
    const expected=['hotel'];
    game.setQuality('low');
    for(const id of ['metro','clinic','cabin','observatory','archives']){
      const before=game.getStats();
      game.setView({phase:'reference',levelId:id,effects:[],contextKey:'lazy-'+id});game.update(0);
      expected.push(id);
      const stats=game.getStats();
      assert.deepEqual(stats.loadedLevels,expected);
      assert.equal(stats.reflectiveSurfaces,expected.length*2);
      assert.ok(stats.levelTriangles[id]>0);assert.ok(stats.sceneTriangles>before.sceneTriangles);
      const surfaces=[];scene.traverse(o=>{if(o.userData.reflectiveSurface)surfaces.push(o);});
      for(const mirror of surfaces){assert.equal(mirror.getRenderTarget().width,128);assert.equal(mirror.getRenderTarget().height,192);}
      game.setView({phase:'reference',levelId:'hotel',effects:[]});
      game.setView({phase:'reference',levelId:id,effects:[]});game.update(0);
      assert.equal(game.getStats().meshes,stats.meshes,'Returning must not reconstruct the world');
      assert.equal(game.getStats().sceneTriangles,stats.sceneTriangles);
    }
    game.setQuality('high');game.setView({phase:'reference',levelId:'hotel',effects:[]});game.update(0);
  });
  const allObjects = [];
  scene.traverse(object => allObjects.push(object));
  check('inactive location relay textures are untouched and refreshed once on revisit',()=>{
    game.setView({phase:'reference',levelId:'metro',relayCode:'1234'});game.update(0);
    const root=scene.getObjectByName('Terminus 09 — métro désaffecté');let panel;
    root.traverse(o=>{if(o.material?.map?.image?.__text?.includes('RELAIS'))panel=o;});
    assert.ok(panel);const prior=panel.material.map;let disposed=0;prior.addEventListener('dispose',()=>disposed++);
    game.setView({phase:'reference',levelId:'hotel',relayCode:'5678'});game.update(0);
    game.setView({phase:'inspect',levelId:'hotel',relayCode:'6789',effects:['clock_reverse']});game.update(.02);
    assert.equal(panel.material.map,prior);assert.equal(disposed,0);
    game.setView({phase:'reference',levelId:'metro',relayCode:'9999'});game.update(0);
    assert.notEqual(panel.material.map,prior);assert.equal(disposed,1);
    assert.deepEqual(panel.material.map.image.__text,['RELAIS','9999']);
    game.setView({phase:'reference',levelId:'hotel',relayCode:'0909',effects:[]});game.update(0);
  });
  for(const [id,name,effect] of [
    ['metro','Terminus 09 — métro désaffecté','metro_tracks'],
    ['clinic','Aile blanche — clinique de nuit','clinic_bed'],
    ['cabin','Chalet de service — module témoin','cabine_table_size'],
    ['observatory','Observatoire 09 — galerie terrestre','observatory_earth'],
    ['archives','Dépôt d’archives — puits de pluie','paired_stamp'],
  ])check('cached '+id+' restores its original reference after an affected visit and another location',()=>{
    game.setView({phase:'reference',levelId:id,effects:[],relayCode:'0909',contextKey:'base-'+id});game.update(0);
    const root=scene.getObjectByName(name);assert.ok(root);
    const signature=()=>{const result=[];root.traverse(o=>{
      const mats=o.material?(Array.isArray(o.material)?o.material:[o.material]):[];
      // Ambient particles keep moving normally; only inspectable support transforms must reset.
      const transform=o.userData.inspect?[...o.position.toArray(),...o.quaternion.toArray(),...o.scale.toArray()]:[];
      result.push([o.uuid,o.visible,...transform,
        ...mats.map(m=>[m.color?.getHex(),m.emissive?.getHex(),m.emissiveIntensity,m.map?.image?.__text?.join('|')??m.map?.uuid])]);
    });return result;};
    const normal=signature();game.setView({phase:'inspect',levelId:id,effects:[effect],relayCode:'0909',contextKey:'affected-'+id});game.update(.2);
    game.setView({phase:'reference',levelId:'hotel',effects:[],contextKey:'elsewhere'});game.update(.1);
    game.setView({phase:'reference',levelId:id,effects:[effect],relayCode:'0909',contextKey:'returned-'+id});game.update(0);
    assert.deepEqual(signature(),normal,'Reference sanitizes the effect and restores the cached world');
    game.setView({phase:'reference',levelId:'hotel',effects:[]});game.update(0);
  });
  const roots = id => allObjects.filter(object => object.userData.inspect?.id === id);
  const rootByLabel = label => allObjects.find(object => object.userData.inspect?.label === label);
  check('reference-only profiler resets per displayed frame and exposes no object or player identifiers',()=>{
    assert.equal(renderer.info.autoReset,false);
    game.setView({phase:'reference',effects:[],levelId:'hotel'});assert.equal(game.canMeasureReference(),true);
    const before=renderer.resets;game.update(.016);assert.equal(renderer.resets,before+1);
    assert.equal(game.getFrameStats().drawCalls,3);assert.equal(game.getFrameStats().triangles,60);
    // Nested render calls accumulate until the next outer-frame reset.
    renderer.render(scene,renderer.camera);assert.equal(game.getFrameStats().drawCalls,6);
    game.update(.016);assert.equal(game.getFrameStats().drawCalls,3);
    assert.deepEqual(Object.keys(game.getFrameStats()).sort(),['drawCalls','geometries','height','quality','textures','triangles','width']);
    game.setView({phase:'inspect',effects:[],levelId:'hotel'});assert.equal(game.canMeasureReference(),false);
    game.setView({phase:'reference',effects:['clock_reverse'],levelId:'hotel'});assert.equal(game.canMeasureReference(),true,'Reference sanitizes effects before becoming measurable');
    game.setView({phase:'reference',effects:[],levelId:'hotel'});
  });


  for (const [name, previous, current] of [
    ['talkie to idle', { time: 2, speed: 0, talking: true }, { time: 3, speed: 0 }],
    ['talkie to walking', { time: 2, speed: 0, talking: true }, { time: 3, speed: 2.3 }],
    ['radio anomaly to normal', { time: 2, speed: 0, radioSignal: true }, { time: 3, speed: 0 }],
    ['talkie to mannequin', { time: 2, speed: 0, talking: true }, { time: 3, speed: 0, mannequin: true }],
    ['independent reflection to normal', { time: 2, speed: 0, independent: true }, { time: 3, speed: 0 }],
  ]) {
    check(`inspector restores articulated pose: ${name}`, () => {
      const identity = { id: 'pose-regression', name: 'Pose', slot: 0 };
      const actual = createInspector(identity, { nameplate: false });
      const reference = createInspector(identity, { nameplate: false });
      const rotations = model => [model.head, model.root.getObjectByName('Torso'), ...model.shoulders, ...model.elbows, ...model.hands, ...model.hips, ...model.knees].map(joint => joint.rotation.toArray());
      try {
        actual.animate(previous);
        if (previous.talking || previous.radioSignal) {
          assert.equal(actual.radio.visible, true, 'The talkie pose must remain functional');
          const mouth = actual.head.localToWorld(new THREE.Vector3(0, .03, -.11)), talkie = actual.radio.getWorldPosition(new THREE.Vector3());
          assert.ok(talkie.distanceTo(mouth) < .13, 'The talkie is held in front of the mouth');
          assert.ok(new THREE.Vector3(0, 1, 0).transformDirection(actual.radio.matrixWorld).y > .8, 'Its antenna points up');
        } else {
          assert.equal(actual.shoulders[1].rotation.x, 2.25, 'The independent gesture must remain functional');
        }
        actual.animate(current);
        reference.animate(current);
        assert.deepEqual(rotations(actual), rotations(reference), 'A prior gesture must not contaminate the next pose');
        assert.equal(actual.radio.visible, reference.radio.visible);
      } finally {
        actual.dispose(); reference.dispose();
      }
    });
  }

  check('all geometry positions, normals and bounds are finite', () => {
    for (const object of allObjects) {
      if (!object.isMesh) continue;
      for (const attribute of [object.geometry.attributes.position, object.geometry.attributes.normal]) {
        if (!attribute) continue;
        for (const value of attribute.array) assert.ok(Number.isFinite(value), `Nonfinite vertex in ${object.name || object.type}`);
      }
      object.geometry.computeBoundingSphere();
      assert.ok(Number.isFinite(object.geometry.boundingSphere.radius), 'Nonfinite bounding sphere');
    }
    finalStats = game.getStats();
    assert.ok(finalStats.sceneTriangles > 100_000, 'Detailed scene geometry unexpectedly missing');
    assert.ok(finalStats.sceneTriangles < 1_500_000, 'Unexpected stored geometry growth');
    for (const count of Object.values(finalStats.levelTriangles)) assert.ok(count < 500_000, 'Unexpected per-location geometry growth');
    assert.ok(finalStats.meshes < 2_500, 'Unexpected mesh-count growth');
  });

  check('FOV changes the projection without changing pose, collisions or the scene', () => {
    game.setActive(true);game.setPose({x:0,z:8,yaw:0,pitch:0});game.setInput({forward:0,strafe:0});game.update(.02);
    const pose=game.getPose(),count=scene.children.length,matrix=renderer.camera.projectionMatrix.clone();
    game.setCameraPreferences({fov:95});game.update(.02);
    assert.equal(renderer.camera.fov,95);assert.notDeepEqual(renderer.camera.projectionMatrix.elements,matrix.elements);
    assert.deepEqual(game.getPose(),pose);assert.equal(scene.children.length,count);
    game.setCameraPreferences({fov:500});assert.equal(renderer.camera.fov,95);
    game.setCameraPreferences({fov:NaN});assert.equal(renderer.camera.fov,95);
    game.setCameraPreferences({fov:-1});assert.equal(renderer.camera.fov,50);
    game.setCameraPreferences({fov:65});game.setActive(false);
  });
  check('vertical inversion affects the common look path but never yaw or movement', () => {
    game.setActive(true);game.setPose({x:0,z:8,yaw:0,pitch:0});game.setCameraPreferences({invertY:false});game.look(20,30);
    const normal=game.getPose();game.setPose({yaw:0,pitch:0});game.setCameraPreferences({invertY:true});game.look(20,30);
    const inverted=game.getPose();assert.equal(inverted.pitch,-normal.pitch);assert.equal(inverted.yaw,normal.yaw);assert.equal(inverted.x,normal.x);assert.equal(inverted.z,normal.z);
    game.look(NaN,Infinity);assert.deepEqual(game.getPose(),inverted);
    game.setCameraPreferences({invertY:false});game.setPose({x:0,z:9,yaw:0,pitch:0});game.setActive(false);
  });
  check('reduced motion freezes the attract camera without changing the reference scene', () => {
    game.setActive(false);game.setCameraPreferences({reduceMotion:true});game.update(.05);
    const position=renderer.camera.position.clone(),rotation=renderer.camera.quaternion.clone();
    for(let i=0;i<12;i++)game.update(.05);
    assert.ok(renderer.camera.position.equals(position));assert.ok(renderer.camera.quaternion.equals(rotation));
    game.setCameraPreferences({reduceMotion:false});game.update(.05);assert.ok(!renderer.camera.position.equals(position));
  });

  check('wall landmarks face inward; floor faces upward', () => {
    const landmarks = allObjects.filter(object => {
      const info = object.userData.inspect;
      return info && (['portrait', 'mirror', 'window', 'clock'].includes(info.id) || /^Porte 90/.test(info.label));
    });
    for (const landmark of landmarks) {
      const worldPosition = landmark.getWorldPosition(new THREE.Vector3());
      const forward = new THREE.Vector3(0, 0, 1).transformDirection(landmark.matrixWorld);
      assert.ok(forward.dot(new THREE.Vector3(-Math.sign(worldPosition.x), 0, 0)) > .99, `Outward-facing landmark: ${landmark.userData.inspect.label}`);
    }
    const rug = rootByLabel('Le tapis et le sol');
    assert.ok(new THREE.Vector3(0, 0, 1).transformDirection(rug.matrixWorld).y > .99);
  });

  check('wall lights align with their physical fixtures', () => {
    const sconces = allObjects.filter(object => object.isPointLight && object.intensity === 4.5);
    const fixtures = allObjects.filter(object => object.isMesh && object.geometry.type === 'CylinderGeometry' && object.material.emissive?.getHex() === 0xffc878);
    assert.equal(sconces.length, 4);
    for (const light of sconces) {
      const position = light.getWorldPosition(new THREE.Vector3());
      const closest = Math.min(...fixtures.map(fixture => position.distanceTo(fixture.getWorldPosition(new THREE.Vector3()))));
      assert.ok(closest < .4, `Light is ${closest.toFixed(2)} m from its nearest fixture`);
    }
  });

  function renderSignature() {
    return allObjects.map(object => {
      const materials = object.material ? (Array.isArray(object.material) ? object.material : [object.material]) : [];
      return [object.uuid, object.visible, ...materials.map(material => {
        const relayText = material.map?.image?.__text;
        const texture = relayText?.includes('RELAIS') ? relayText.join('|') : material.map?.uuid;
        return [texture, material.color?.getHex(), material.emissive?.getHex(), material.emissiveIntensity, material.visible];
      })];
    });
  }

  check('all registered visual effects apply and restore baseline visibility/materials', () => {
    assert.equal(new Set(SCENE_EFFECTS).size, SCENE_EFFECTS.length, 'Visual effect handlers must be unique');
    game.setView({ effects: [], phase: 'inspect', relayCode: '0909' });
    const before = renderSignature();
    for (const effect of SCENE_EFFECTS) {
      game.setView({ effects: [effect], relayCode: effect === 'relay_mismatch' ? '4271' : '0909' });
      game.update(0);
      game.setView({ effects: [], relayCode: '0909' });
      assert.deepEqual(renderSignature(), before, `Unrestored material or visibility after ${effect}`);
    }
  });

  check('new carpet proof stays local, has no collision and restores normal appearance', () => {
    const patch = scene.getObjectByName('Saint-Clair — trame impossible');
    assert.ok(patch, 'One unique carpet patch must be present in the scene');
    game.setView({ effects: [], phase: 'inspect', levelId: 'hotel' });
    assert.equal(patch.visible, false);
    game.setView({ effects: ['carpet_wrong_weave'], phase: 'inspect', levelId: 'hotel' });
    assert.equal(patch.visible, true);
    game.setActive(true);
    game.setPose({ x: 0, z: -5.25, yaw: 0, pitch: 0 });
    game.setInput({ forward: 1, strafe: 0 });
    const z = game.getPose().z; game.update(.05);
    assert.notEqual(game.getPose().z, z, 'The woven visual change must not add a collision');
    game.setInput({ forward: 0, strafe: 0 });
    game.setView({ effects: [], phase: 'inspect', levelId: 'hotel' });
    assert.equal(patch.visible, false, 'The next player and round get the correct rug');
  });

  check('clock stops only during the private witness gaze and resumes after turning away', () => {
    const hand = scene.getObjectByName('Saint-Clair — trotteuse');
    assert.ok(hand, 'Second hand of normal clock is modelled');
    game.setView({ effects: ['clock_stop_gaze'], phase: 'inspect', levelId: 'hotel', loop: 29 });
    game.setActive(true);
    game.setPose({ x: 1.8, z: -5.65, yaw: -Math.PI / 2, pitch: Math.atan2(2.43 - 1.67, 3.62 - 1.8) });
    game.setInput({ forward: 0, strafe: 0 });
    game.update(.05);
    const beforeGaze = hand.rotation.z;
    for (let i = 0; i < 10; i++) game.update(.05);
    assert.notEqual(hand.rotation.z, beforeGaze, 'A short glance should not freeze the clock');
    for (let i = 0; i < 35; i++) game.update(.05);
    const frozen = hand.rotation.z;
    game.update(.05);
    assert.equal(hand.rotation.z, frozen, 'Clock freezes only after two seconds of direct observation');
    game.setPose({ yaw: 0, pitch: 0 });
    game.update(.05);
    assert.notEqual(hand.rotation.z, frozen, 'Turning away releases the clock');
    game.setView({ effects: [], phase: 'reference', levelId: 'hotel', loop: 29 });
    const before = hand.rotation.z;
    game.update(.05);
    assert.notEqual(hand.rotation.z, before, 'Clock must not stay frozen after the reference reset');
    game.setActive(false);
  });

  check('coat shifts from a real hook to an unoccupied standing garment only in affected view', () => {
    const coat = scene.getObjectByName('Saint-Clair — manteau de service');
    assert.ok(coat);
    game.setView({ effects: [], levelId: 'hotel', phase: 'reference' });
    const suspendedHeight = coat.position.y;
    assert.ok(suspendedHeight > 1.4);
    game.setView({ effects: ['coat_without_body'], levelId: 'hotel', phase: 'inspect' });
    assert.ok(coat.position.y < suspendedHeight - .6);
    assert.ok(coat.position.z > .7);
    game.setView({ effects: [], levelId: 'hotel', phase: 'inspect' });
    assert.equal(coat.position.y, suspendedHeight);
    assert.equal(coat.position.z, .27);
  });

  check('fire-extinguisher shell remains in place and restores its opaque material after a round', () => {
    const body = scene.getObjectByName('Saint-Clair — corps de l’extincteur');
    const mist = scene.getObjectByName('Saint-Clair — brume captive');
    assert.ok(body && mist);
    game.setView({ effects: [], levelId: 'hotel', phase: 'reference' });
    const opaque = body.material;
    assert.equal(body.material.transparent, false);
    assert.equal(mist.visible, false);
    game.setView({ effects: ['fire_extinguisher_full'], levelId: 'hotel', phase: 'inspect' });
    assert.equal(body.material.transparent, true);
    assert.equal(mist.visible, true);
    game.setView({ effects: [], levelId: 'hotel', phase: 'inspect' });
    assert.equal(body.material, opaque);
    assert.equal(mist.visible, false);
  });

  check('new observation props are installed in the actual scene and reset between passages', () => {
    const photo = scene.getObjectByName('P9 — portrait du gardien');
    const figure = scene.getObjectByName('Plafond — marcheur inversé');
    assert.ok(photo && figure);
    game.setView({ levelId:'hotel', phase:'inspect', loop:71, effects:['photo_age','ceiling_walker'] });
    game.setActive(true);game.setInput({forward:0,strafe:0});game.setPose({x:-1.8,z:-14.2});
    for(let i=0;i<450;i++)game.update(.05);
    assert.ok(photo.userData.age>.99);assert.equal(figure.visible,true);
    game.setView({ levelId:'hotel', phase:'reference', loop:72, effects:[] });
    assert.equal(photo.userData.age,0);assert.equal(figure.visible,false);
    game.setActive(false);
  });

  check('extinguisher mist stays within its cylinder during rotation and resets without residue', () => {
    const body = scene.getObjectByName('Saint-Clair — corps de l’extincteur');
    const mist = scene.getObjectByName('Saint-Clair — brume captive');
    game.setView({effects:['fire_extinguisher_full'],levelId:'hotel',phase:'inspect'});
    for(let i=0;i<100;i++){
      game.update(.05);mist.updateMatrixWorld(true);body.updateMatrixWorld(true);
      for(const puff of mist.children){const local=body.worldToLocal(puff.getWorldPosition(new THREE.Vector3()));assert.ok(Math.hypot(local.x,local.z)<.08);assert.ok(Math.abs(local.y)<.31);}
    }
    game.setView({effects:[],levelId:'hotel',phase:'reference'});assert.equal(mist.visible,false);assert.equal(mist.rotation.y,0);
  });

  check('relay values are legible text inputs, stable on repeat, and previous textures disposed', () => {
    const display = allObjects.find(object => object.material?.map?.image?.__text?.includes('RELAIS'));
    assert.ok(display);
    const oldMap = display.material.map;
    let disposed = false;
    oldMap.addEventListener('dispose', () => { disposed = true; });
    game.setView({ effects: [], relayCode: '1234' });
    assert.deepEqual(display.material.map.image.__text, ['RELAIS', '1234']);
    assert.ok(disposed);
    const repeated = display.material.map;
    game.setView({ effects: [], relayCode: '1234' });
    assert.equal(display.material.map, repeated);
    game.setView({ effects: [], relayCode: 'invalid' });
    assert.deepEqual(display.material.map.image.__text, ['RELAIS', '0909']);
  });

  function inspectFrom(effect, eye, point, expected, levelId = 'hotel') {
    game.setView({ effects: [effect], phase: 'inspect', levelId, relayCode: effect === 'relay_mismatch' ? '4271' : '0909', arrowDirection: effect === 'paired_arrow' ? 'left' : 'right', syncTime: effect === 'paired_clock' ? '04:17' : '03:09' });
    game.setActive(true);
    game.setPose({ x: eye[0], z: eye[1], yaw: 0, pitch: 0 });
    game.setInput({ forward: 1, strafe: 0 });
    game.update(.001);
    assert.ok(Math.abs(game.getPose().z - eye[1]) > .001, `${effect}: inspection vantage is blocked by a collider`);
    game.setInput({ forward: 0, strafe: 0 });
    game.setPose({ x: eye[0], z: eye[1] });
    game.update(0);
    const targetPoint = typeof point === 'function' ? point() : new THREE.Vector3(...point);
    const position = new THREE.Vector3(eye[0], 1.67, eye[1]);
    const direction = targetPoint.clone().sub(position).normalize();
    game.setPose({ yaw: Math.atan2(-direction.x, -direction.z), pitch: Math.asin(direction.y) });
    for (let frame = 0; frame < 4; frame++) game.update(0);
    assert.equal(game.getTarget()?.id, expected, `${effect}: landmark ray missed (${JSON.stringify(game.getTarget())}); eye=${position.toArray()} point=${targetPoint.toArray()} pose=${JSON.stringify(game.getPose())}`);
  }
  function centerOf(object) { return new THREE.Box3().setFromObject(object).getCenter(new THREE.Vector3()); }

  check('four temporal props remain inspectable in the complete scene, never move collisions and preserve A/B', () => {
    const cases = [
      ['bell_after_departure', [1.05,8.75], [1.95,1.23,7.95], 'bell'],
      ['flower_afterimage', [-1.7,-4.1], [-3.30,1.15,-4.10], 'vase'],
      ['door_future_shadow', [1.65,11.10], [3.39,1.20,11.10], 'witness-door'],
      ['mannequin_turns', [1.6,-13.6], [3.20,1.5,-14.00], 'listening-mannequin'],
    ];
    for(const [effect,eye,point,target] of cases){
      inspectFrom(effect,eye,point,target);
      assert.equal(game.getPropTarget(),target);
      assert.equal(game.activateProp(),true);
      for(let i=0;i<30;i++)game.update(.05);
      const after=game.getTemporalFrame();assert.ok(after.events.some(e=>e.target===target));
      game.setView({effects:[],levelId:'hotel',phase:'reference',loop:0});
      assert.equal(game.getTemporalFrame().events.length,0);
    }
  });

  check('spoken props have unobstructed rays, a common lamp and private transcripts', () => {
    inspectFrom('radio_future',[-1.9,7.35],[-3.03,1.35,7.35],'service-radio');
    assert.equal(game.getPropTarget(),'service-radio');assert.equal(game.activateProp(),true);
    for(let i=0;i<40;i++)game.update(.05);
    assert.ok(game.getSpokenFrame().voices.some(v=>v.kind==='spoken:future'));
    const lamp=scene.getObjectByName('Poste R9 — voyant du relais');assert.ok(lamp.material.emissiveIntensity>0);
    for(let i=0;i<90;i++)game.update(.05);assert.equal(lamp.material.emissiveIntensity,0);
    game.setView({effects:[],phase:'inspect',levelId:'hotel',loop:0});game.update(0);
    assert.equal(lamp.material.emissiveIntensity,0,'Normal and affected view share the relay action');
    assert.ok(!game.getSpokenFrame().voices.some(v=>v.kind.startsWith('spoken:')));
    game.setView({effects:[],phase:'reference',levelId:'hotel',loop:1});game.update(0);assert.ok(lamp.material.emissiveIntensity>0);
    inspectFrom('vent_whisper',[1.75,-3.10],[3.35,2.55,-3.10],'vent');
    game.setSpokenIdentity('ECHO 09',true);for(let i=0;i<30;i++)game.update(.05);
    assert.match(game.getSpokenFrame().caption,/ECH/);assert.ok(!game.getSpokenFrame().caption.includes('09'));
    for(let i=0;i<70;i++)game.update(.05);assert.match(game.getSpokenFrame().caption,/ECHO \[espace\] 09/);
    game.setSpokenIdentity('',false);game.update(0);assert.ok(!game.getSpokenFrame().caption.includes('ECHO'));
  });

  check('all 25 clue locations are raycast-inspectable from walkable positions', () => {
    const ceiling = [[0, 5], [0, 3.45, 2], 'ceiling'];
    const cases = {
      clock_reverse: [[1.8, -5.65], [3.5, 2.43, -5.65], 'clock'],
      photo_age: [[-1.8, -14.2], [-3.45, 2.05, -14.2], 'aged-photo'],
      stair_wrong_shadow: [[1.6, -7.65], [3.50, 1.85, -7.65], 'landing'],
      paired_stars: [[-1.8, -12.25], [-3.475, 2.54, -12.25], 'stars'],
      clock_missing: [[1.8, -5.65], [3.5, 2.43, -5.65], 'clock'],
      clock_stop_gaze: [[1.8, -5.65], [3.5, 2.43, -5.65], 'clock'],
      coat_without_body: [[-2.1, -2.15], [-2.82, .75, -2.15], 'coat'],
      fire_extinguisher_full: [[1.0, 7.30], [3.35, 1.32, 7.30], 'extinguisher'],
      portrait_eyes: [[-1.8, 5.15], [-3.45, 2.06, 5.15], 'portrait'],
      portrait_empty: [[-1.8, 5.15], [-3.45, 2.06, 5.15], 'portrait'],
      door_number: [[-1.8, 0], [-3.45, 2.31, 0], 'door'],
      door_open: [[-1.8, 0], [-3.45, 1.35, 0], 'door'],
      plant_dead: [[-1.8, 7.7], [-2.92, .9, 7.7], 'plant'],
      plant_tall: [[-1.8, 7.7], [-2.92, 1.3, 7.7], 'plant'],
      trolley_missing: [[1.6, -3.76], [2.66, .85, -3.76], 'trolley'],
      red_light: ceiling,
      blackout: ceiling,
      shadow_figure: [[0, -9], [-1.7, 1.2, -11.78], 'door'],
      ceiling_eyes: [[0, 6], [0, 3.43, 5], 'ceiling'],
      floor_trail: [[0, 7], [-.15, .013, 5.8], 'floor'],
      exit_false: [[0, -10.4], [0, 3.1, -15.7], 'exit'],
      chair_float: [[-1, 2.65], () => centerOf(rootByLabel('Fauteuil du salon')), 'chair'],
      mirror_stranger: [[1.8, 3.75], [3.45, 2.05, 3.75], 'mirror'],
      phone_float: [[2.4, 8.65], () => centerOf(rootByLabel('Téléphone de la réception').children.find(object => object.isGroup)), 'phone'],
      window_watcher: [[-2, -12.25], [-3.45, 2, -12.25], 'window'],
      wall_message: [[-1.7, -2.9], [-3.5, 2.15, -2.9], 'portrait'],
      corridor_fog: ceiling,
      duplicate_chair: [[.6, -5.5], [-.85, .8, -5.5], 'chair'],
      blood_handprint: [[1.8, 5.75], [3.5, 2.1, 5.75], 'portrait'],
      missing_reflection: [[1.8, 3.75], [3.45, 2.05, 3.75], 'mirror'],
      relay_mismatch: [[2.8, 8.7], [3.11, 1.32, 7.76], 'radio'],
    };
    for (const [effect, values] of Object.entries(cases)) inspectFrom(effect, ...values);
  });

  check('the 23 new visual clues are raycast-inspectable in their actual location', () => {
    const mirror = [[1.8, 3.75], [3.45, 2.05, 3.75], 'mirror'];
    const convergence = [[-1.7, 10.85], [-3.49, 2.06, 10.85], 'radio'];
    const cases = {
      reflection_delay: [...mirror], reflection_absent: [...mirror], reflection_independent: [...mirror],
      avatar_mannequin: [[0, 6], [0, .80, 5.8], 'player'],
      avatar_double: [[.1, -2.6], [-1.15, 1.25, -4.8], 'player'],
      avatar_shadow: [[0, 1.5], () => centerOf(rootByLabel('Ombre sans inspecteur')), 'player'],
      radio_signal: [[0, 6], () => centerOf(rootByLabel('Votre talkie-walkie')), 'radio'],
      metro_train: [[-2.8, -3], [-4.9, 1.8, -3], 'train', 'metro'],
      metro_destination: [[0, -2.8], [0, 2.94, -6.065], 'train', 'metro'],
      metro_signal: [[1.8, -9.4], [3.38, 2.22, -9.4], 'signal', 'metro'],
      metro_tracks: [[-2.9, -2], () => roots('tracks')[0].localToWorld(new THREE.Vector3(-.72, .13, 0)), 'tracks', 'metro'],
      clinic_bed: [[-1, -3.3], () => centerOf(rootByLabel('Lit de consultation')), 'bed', 'clinic'],
      clinic_monitor: [[-1.3, -3.3], [-3.344, 1.95, -3.3], 'monitor', 'clinic'],
      clinic_curtain: [[1, -4.5], [2.68, 1.3, -6], 'curtain', 'clinic'],
      clinic_wheelchair: [[.8, 1.5], [2.48, .52, 1.5], 'wheelchair', 'clinic'],
      ceiling_lower: [[0, 5.5], [0, 2.55, 3], 'ceiling'],
      wall_pulse: [[1.8, -1.8], [3.5, 1.99, -1.8], 'portrait'],
      luggage_breath: [[1.6, -3.76], [2.66, .85, -3.76], 'trolley'],
      curtain_breath: [[1, -4.5], [2.68, 1.3, -6], 'curtain', 'clinic'],
      clinic_bed_count: [[.7, -8], [2.3, .8, -9.05], 'bed', 'clinic'],
      metro_shadow_train: [[1.8, -3], [3.69, 2.18, -3], 'train', 'metro'],
      paired_arrow: [...convergence], paired_clock: [...convergence],
    };
    assert.equal(Object.keys(cases).length, 23);
    for (const [effect, values] of Object.entries(cases)) inspectFrom(effect, ...values);
  });

  check('reflection passes select the full local body, absent body or delayed body without recursion', () => {
    game.setQuality('high');
    game.setActive(true);
    const surface = allObjects.find(object => object.isReflector);
    const allSurfaces = allObjects.filter(object => object.isReflector);
    for (const effect of [null, 'reflection_absent', 'reflection_delay', 'reflection_independent', 'reflection_seated', 'reflection_badge_code']) {
      game.setView({ effects: effect ? [effect] : [], levelId: 'hotel' });
      game.setPose({ x: 1.8, z: 3.75, yaw: -Math.PI / 2, pitch: 0 }); game.update(0);
      const mainCamera = renderer.camera;
      const before = allSurfaces.map(object => object.visible);
      const count = renderer.captures.length;
      surface.onBeforeRender(renderer, scene, mainCamera, surface.geometry, surface.material, null);
      assert.equal(renderer.captures.length, count + 1, 'Exactly one planar capture expected');
      const capture = renderer.captures.at(-1);
      assert.equal(capture.localVisible, effect === null);
      assert.equal(capture.reflectedBodyVisible, ['reflection_delay', 'reflection_independent', 'reflection_seated', 'reflection_badge_code'].includes(effect));
      assert.ok((capture.cameraLayers & 2) === 2, 'Reflection camera must see the layer containing the local head');
      assert.equal(mainCamera.layers.mask & 2, 0, 'Main camera must exclude the local head');
      assert.deepEqual(allSurfaces.map(object => object.visible), before, 'Reflective surfaces were not restored');
      assert.equal(scene.children.find(object => object.userData.localInspector).visible, true);
      assert.equal(scene.children.find(object => object.userData.reflectionOnly).visible, false);
    }
  });

  check('the delayed reflection follows one-second history and the independent reflection gestures alone', () => {
    game.setView({ effects: ['reflection_delay'], levelId: 'hotel' }); game.setActive(true);
    game.setPose({ x: 0, z: 7, yaw: 0, pitch: 0 }); game.setInput({ forward: 1, strafe: 0 });
    for (let frame = 0; frame < 35; frame++) game.update(.05);
    const local = scene.children.find(object => object.userData.localInspector);
    const reflected = scene.children.find(object => object.userData.reflectionOnly);
    const lag = reflected.position.z - local.position.z;
    assert.ok(lag > 2.1 && lag < 2.6, `Incorrect one-second lag: ${lag} m`);
    game.setInput({ forward: 0, strafe: 0 }); game.setView({ effects: ['reflection_independent'], levelId: 'hotel' }); game.update(.05);
    assert.ok(Math.abs(reflected.getObjectByName('Right shoulder').rotation.x - local.getObjectByName('Right shoulder').rotation.x) > 1.5);
  });

  check('the extra chamber exists only in the primary hotel mirror capture and is restored after a failed capture', () => {
    const surface = allObjects.find(object => object.isReflector);
    const doorway = scene.getObjectByName('Reflection-only chamber');
    game.setPeers([]); game.setActive(true); game.setQuality('high');
    game.setView({ effects: ['mirror_extra_door'], levelId: 'hotel', phase: 'inspect' });
    game.setPose({ x: 1.8, z: 3.75, yaw: -Math.PI / 2, pitch: 0 }); game.update(0);
    const mainCamera = renderer.camera;
    assert.equal(doorway.visible, false, 'Turning around must never reveal the reflected door in the real room');
    const planeX = surface.getWorldPosition(new THREE.Vector3()).x;
    const actual = new THREE.Vector3(0, 1.45, .20); doorway.localToWorld(actual); actual.x = 2 * planeX - actual.x;
    const eye = renderer.camera.position, crossing = eye.clone().lerp(actual, (planeX - eye.x) / (actual.x - eye.x));
    const aperture = surface.worldToLocal(crossing);
    assert.ok(Math.abs(aperture.x) < surface.geometry.parameters.width / 2 && Math.abs(aperture.y) < surface.geometry.parameters.height / 2, 'The extra door must project inside the physical mirror');
    surface.onBeforeRender(renderer, scene, mainCamera, surface.geometry, surface.material, null);
    assert.equal(renderer.captures.at(-1).reflectedDoorVisible, true);
    assert.equal(doorway.visible, false);
    const render = renderer.render;
    renderer.render = () => { throw new Error('capture interruption'); };
    assert.throws(() => surface.onBeforeRender(renderer, scene, mainCamera, surface.geometry, surface.material, null), /capture interruption/);
    renderer.render = render; renderer.setRenderTarget(null);
    assert.equal(doorway.visible, false, 'A renderer error must not expose a private mirror-only object in the room');
    assert.equal(scene.children.find(object => object.userData.localInspector).visible, true);
    game.setView({ effects: ['mirror_extra_door'], phase: 'reference' }); game.update(0);
    surface.onBeforeRender(renderer, scene, mainCamera, surface.geometry, surface.material, null);
    assert.equal(renderer.captures.at(-1).reflectedDoorVisible, false, 'Reference must clear stale anomalous effects');
    game.setView({ effects: [], phase: 'inspect' });
  });

  check('group absence affects only reflected peers and provides a persistent solo mannequin comparison in every location', () => {
    game.setQuality('high'); game.setActive(true);
    const peerInput = [
      { id: 'seen-peer', name: 'Visible', slot: 1, pose: { x: 1, z: 4.5, yaw: 0 } },
      { id: 'gone-peer', name: 'Absent', slot: 2, connected: false, pose: { x: 1, z: 3, yaw: 0 } },
    ];
    const visible = object => { for (let p = object; p; p = p.parent) if (!p.visible) return false; return true; };
    for (const levelId of ['hotel', 'metro', 'clinic', 'cabin']) {
      game.setView({ effects: [], levelId, phase: 'inspect' }); game.setPeers(peerInput);
      game.setPose({ x: 1.8, z: 3.75, yaw: -Math.PI / 2, pitch: 0 }); game.update(0);
      const mainCamera = renderer.camera;
      const surface = allObjects.find(object => object.isReflector && object.getWorldPosition(new THREE.Vector3()).x > 3 && visible(object));
      assert.ok(surface, `${levelId}: missing accessible right-side reflection surface`);
      const capture = () => { surface.onBeforeRender(renderer, scene, mainCamera, surface.geometry, surface.material, null); return renderer.captures.at(-1); };
      assert.deepEqual(capture().peers, { 'seen-peer': true, 'gone-peer': false });
      game.setView({ effects: ['reflection_no_team'], levelId, phase: 'inspect' }); game.update(0);
      const anomalous = capture();
      assert.equal(anomalous.localVisible, true, 'The observer must still see their own reflection');
      assert.deepEqual(anomalous.peers, { 'seen-peer': false, 'gone-peer': false });
      assert.equal(scene.getObjectByName('Inspecteur Visible').visible, true);
      assert.equal(scene.getObjectByName('Inspecteur Absent').visible, false, 'Capture must not reconnect or unhide an absent participant');
      game.setPeers([]); game.setView({ effects: [], levelId }); game.update(0);
      assert.deepEqual([1, 2].map(index => scene.getObjectByName(`Reflection witness body ${index}`).visible), [true, true]);
      assert.deepEqual(capture().witnesses, [true, true], 'Solo normal passage must reflect both numbered witnesses');
      game.setView({ effects: ['reflection_no_team'] }); game.update(0);
      assert.deepEqual(capture().witnesses, [false, false]);
      assert.deepEqual([1, 2].map(index => scene.getObjectByName(`Reflection witness body ${index}`).visible), [true, true], 'Physical witnesses must persist for a direct comparison');
      game.setView({ effects: [], levelId }); game.update(0);
      assert.deepEqual(capture().witnesses, [true, true]);
    }
    game.setView({ effects: [], levelId: 'hotel', phase: 'inspect' });
  });

  check('roots grow below the threshold, wall drops rise and the exit gasket opens without changing the inspection route', () => {
    const roots = scene.getObjectByName('Roots below chamber 901'), drops = scene.getObjectByName('Upward wall droplets');
    const drop = scene.getObjectByName('Ascending wall drop 1'), gasket = scene.getObjectByName('Diagnostic exit gasket');
    const fifthDoor = scene.getObjectByName('Additional fifth chamber');
    game.setView({ effects: ['root_under_door'], levelId: 'hotel', phase: 'inspect', loop: 20 }); game.update(0);
    const beginning = new THREE.Box3().setFromObject(roots).getSize(new THREE.Vector3()).x;
    for (let frame = 0; frame < 80; frame++) game.update(.05);
    const grown = new THREE.Box3().setFromObject(roots).getSize(new THREE.Vector3()).x;
    assert.ok(roots.visible && grown > beginning * 4 && roots.scale.x === 1);
    assert.ok(new THREE.Box3().setFromObject(roots).max.x < -2, 'Roots must stop before the common walking aisle');
    game.setView({ effects: ['water_up_wall'], loop: 21 }); game.update(0); const beforeDrop = drop.position.y;
    game.update(.05); assert.ok(drop.position.y > beforeDrop && drops.visible, 'Opaque drops must have an actual upward trajectory');
    assert.ok(!drop.material.transparent, 'A low graphics setting must retain solid drop silhouettes');
    game.setView({ effects: ['exit_breath'], loop: 22 }); game.update(0);
    for (let frame = 0; frame < 50; frame++) game.update(.05);
    assert.ok(gasket.userData.opening > .9 && gasket.children[0].scale.x > 5, 'The gap must have a visible slow opening cycle');
    game.setView({ effects: ['extra_door'], loop: 23 }); game.update(0);
    assert.ok(fifthDoor.visible && !roots.visible && !drops.visible);
    assert.equal(gasket.children[0].scale.x, 1, 'The prior exit gap must reset immediately');
    for (const effect of ['', 'root_under_door', 'water_up_wall', 'extra_door', 'exit_breath']) {
      game.setView({ effects: effect ? [effect] : [], levelId: 'hotel', phase: 'inspect' }); game.setActive(true);
      game.setPose({ x: 0, z: 9, yaw: 0, pitch: 0 }); game.setInput({ forward: 1, strafe: 0 });
      for (let frame = 0; frame < 400; frame++) game.update(.03);
      assert.ok(game.getPose().z > -12.42 && game.getPose().z < -12.3, `${effect}: a private visual effect changed the shared path`);
    }
    game.setInput({ forward: 0, strafe: 0 });
    game.setView({ effects: ['root_under_door', 'water_up_wall', 'extra_door', 'exit_breath'], phase: 'reference' }); game.update(0);
    assert.ok(!roots.visible && !drops.visible && !fifthDoor.visible);
    assert.equal(gasket.userData.opening, 0); assert.equal(roots.scale.x, 1);
    game.setView({ effects: [], phase: 'inspect', levelId: 'metro' }); game.update(0);
    assert.equal(gasket.parent.visible, false, 'Hotel geometry must stay within its location');
    game.setView({ effects: [], phase: 'inspect', levelId: 'hotel' });
  });

  check('the new environmental clues remain reachable through actual full-scene inspection rays', () => {
    const rootPoint = () => {
      const mesh = scene.getObjectByName('Roots below chamber 901').children[0], { radialSegments, tubularSegments } = mesh.geometry.parameters;
      const point = new THREE.Vector3(), index = Math.floor(tubularSegments / 2) * (radialSegments + 1);
      for (let ring = 0; ring < radialSegments; ring++) point.add(new THREE.Vector3().fromBufferAttribute(mesh.geometry.attributes.position, index + ring));
      return mesh.localToWorld(point.divideScalar(radialSegments));
    };
    inspectFrom('root_under_door', [-1.85, .6], rootPoint, 'door');
    inspectFrom('water_up_wall', [1.8, -2.25], () => scene.getObjectByName('Ascending wall drop 1').getWorldPosition(new THREE.Vector3()), 'portrait');
    inspectFrom('extra_door', [1.8, -12.2], [3.405, 2.30, -12.2], 'door');
    inspectFrom('exit_breath', [.9, -14.0], [.8425, 1.41, -15.32], 'exit');
    inspectFrom('mirror_extra_door', [1.8, 3.75], [3.45, 2.05, 3.75], 'mirror');
  });

  check('the 14 added character and location clues are visible to inspection rays from walkable positions', () => {
    const body = [[0, 7], () => centerOf(scene.getObjectByName('Inspecteur Clue witness').getObjectByName('Torso')), 'player'];
    const mirror = [[1.8, 3.75], [3.45, 2.05, 3.75], 'mirror'];
    const cases = {
      avatar_badge_missing: [...body], avatar_height_offset: [...body], avatar_hands_swap: [...body], avatar_no_contact: [...body],
      avatar_visor_watch: [[0, 7], [0, 1.65, 5], 'player'], reflection_seated: [...mirror], reflection_badge_code: [...mirror],
      metro_timetable_loop: [[1.8, -12.8], [3.48, 2.08, -12.8], 'train', 'metro'],
      metro_route_poster: [[1.8, -.9], [3.5, 2.1, -.9], 'portrait', 'metro'],
      metro_platform_count: [[-1.9, 10.55], [-3.25, 1.42, 10.55], 'signal', 'metro'],
      metro_tunnel_daylight: [[-2.75, -14.2], [-5.94, 1.25, -15.75], 'tracks', 'metro'],
      clinic_tag_echo: [[-1, -1.2], [-2.32, 1.01, -2.207], 'bed', 'clinic'],
      clinic_shadow_bed: [[-1.25, -2.25], [-3.675, 2.18, -2.215], 'bed', 'clinic'],
      clinic_iv_reverse: [[-1.15, -4.7], [-3.05, 1.55, -4.42], 'iv', 'clinic'],
    };
    assert.equal(Object.keys(cases).length, 14);
    for (const [effect, values] of Object.entries(cases)) {
      game.setPeers(effect.startsWith('avatar_') ? [{ id: 'clue-witness', name: 'Clue witness', slot: 1, pose: { x: 0, z: 5, yaw: Math.PI } }] : []);
      inspectFrom(effect, ...values);
    }
    game.setPeers([]);
  });

  check('avatar changes affect real joints and restore identity, handedness, eyes, scale and ground contact', () => {
    game.setPeers([]); game.setActive(true); game.setPose({ x: 0, z: 6, yaw: 0, pitch: 0 });
    const local = scene.children.find(object => object.userData.localInspector);
    const badge = local.getObjectByName('Identity badge'), radio = local.getObjectByName('Handheld radio');
    const eye = local.getObjectByName('Left eye'), shadow = local.getObjectByName('Foot contact shadow');
    game.setView({ effects: [], levelId: 'hotel' }); game.update(0);
    const map = badge.material.map;
    assert.equal(badge.userData.code, '01'); assert.equal(radio.parent.name, 'Right hand'); assert.ok(radio.visible);
    game.setView({ effects: ['avatar_badge_missing'] }); game.update(0); assert.equal(badge.userData.code, '');
    game.setView({ effects: ['avatar_hands_swap'] }); game.update(0); assert.equal(radio.parent.name, 'Left hand');
    game.setTalking(true); game.update(0); {
      const at=name=>local.worldToLocal(local.getObjectByName(name).getWorldPosition(new THREE.Vector3())),mouth=local.worldToLocal(local.getObjectByName('Head and helmet').localToWorld(new THREE.Vector3(0,.03,-.11)));
      assert.ok(at('Handheld radio').distanceTo(mouth) < .13,'The talkie is really raised to the mouth');
    }
    game.setTalking(false); game.setView({ effects: ['avatar_height_offset'] }); game.update(0);
    assert.equal(local.scale.y, 1.48); assert.equal(game.getPose().y, 1.67, 'Visual growth must not change camera/collision height');
    game.setView({ effects: ['avatar_no_contact'] }); game.update(0); assert.equal(local.position.y, .20);
    assert.ok(Math.abs(shadow.getWorldPosition(new THREE.Vector3()).y - .009) < .0001, 'Contact reference must stay on the floor');
    game.setView({ effects: ['avatar_visor_watch'] }); game.update(0); assert.ok(Math.abs(eye.rotation.y) > .3, 'The pupil must track independently inside the helmet');
    game.setView({ effects: [] }); game.update(0);
    assert.equal(badge.material.map, map); assert.equal(radio.parent.name, 'Right hand'); assert.equal(local.scale.y, 1); assert.equal(local.position.y, 0); assert.equal(eye.rotation.y, 0);
    game.setPeers([{ id: 'anomaly-peer', name: 'Beta', slot: 1, pose: { x: 1, z: 6, yaw: 0 } }]);
    game.setView({ effects: ['avatar_badge_missing'] }); game.update(0);
    const peer = scene.getObjectByName('Inspecteur Beta');
    assert.equal(peer.getObjectByName('Identity badge').userData.code, ''); assert.equal(badge.userData.code, '01');
    game.setPeers([]); game.update(0); assert.equal(badge.userData.code, '', 'Solo body must retain the clue after the last peer leaves');
    game.setView({ effects: [] }); game.update(0);
  });

  check('badge readings resolve raycast identities despite duplicate names and reserved-looking labels', () => {
    const witnesses = [
      { id: 'same-name-a', name: 'Inspecteur', slot: 1, pose: { x: -1.2, z: 5, yaw: Math.PI } },
      { id: 'same-name-b', name: 'Inspecteur', slot: 2, pose: { x: 0, z: 5, yaw: Math.PI } },
      { id: 'reserved-name', name: 'Un inspecteur en trop', slot: 3, pose: { x: 1.2, z: 5, yaw: Math.PI } },
    ];
    game.setPeers(witnesses);
    for (const witness of witnesses) {
      inspectFrom('', [witness.pose.x, 7], [witness.pose.x, 1.16, 5], 'player', 'hotel');
      assert.deepEqual(game.getTarget().inspector, { kind: 'peer', id: witness.id });
      assert.deepEqual(game.getInspection().lines, [`INSPECTEUR ${String(witness.slot + 1).padStart(2, '0')}`, 'PARALLAXE']);
    }
    inspectFrom('avatar_badge_missing', [0, 7], [0, 1.16, 5], 'player', 'hotel');
    assert.deepEqual(game.getInspection().lines, ['INSPECTEUR 03', 'PARALLAXE'], 'A different peer with the same name must retain their own badge');
    inspectFrom('avatar_badge_missing', [-1.2, 7], [-1.2, 1.16, 5], 'player', 'hotel');
    assert.deepEqual(game.getInspection().lines, ['PLAQUE VIERGE']);
    inspectFrom('avatar_double', [-1.15, -2.4], [-1.15, 1.16, -4.8], 'player', 'hotel');
    assert.deepEqual(game.getTarget().inspector, { kind: 'double', id: 'local' });
    assert.deepEqual(game.getInspection().lines, ['INSPECTEUR 01', 'PARALLAXE']);
    inspectFrom('avatar_double', [1.2, 7], [1.2, 1.16, 5], 'player', 'hotel');
    assert.deepEqual(game.getTarget().inspector, { kind: 'peer', id: 'reserved-name' });
    assert.deepEqual(game.getInspection().lines, ['INSPECTEUR 04', 'PARALLAXE']);
    game.setPeers([]);
    assert.equal(game.getInspection(), null, 'A departed peer must not resolve to a different body while the old target is still cached');
    game.setPeers([{ id: 'self-label-name', name: 'Votre tenue d’inspection', slot: 3, pose: { x: 0, z: 5, yaw: Math.PI } }]);
    inspectFrom('', [0, 7], [0, 1.16, 5], 'player', 'hotel');
    assert.deepEqual(game.getInspection().lines, ['INSPECTEUR 04', 'PARALLAXE']);
    game.setPeers([]); game.setView({ effects: [] }); game.update(0);
  });

  check('seated reflection has bent legs at the empty seat, and badge identity changes only in the reflection', () => {
    const local = scene.children.find(object => object.userData.localInspector), reflected = scene.children.find(object => object.userData.reflectionOnly);
    game.setView({ effects: ['reflection_seated'], levelId: 'hotel' }); game.setPose({ x: 1.8, z: 3.75, yaw: -Math.PI / 2, pitch: 0 }); game.update(0);
    assert.equal(reflected.position.x, 2.05); assert.equal(reflected.position.z, 4.40); assert.equal(reflected.position.y, -.39);
    assert.equal(reflected.getObjectByName('Left hip').rotation.x, Math.PI / 2);
    assert.equal(reflected.getObjectByName('Left hip').children.find(child => child.isGroup).rotation.x, -Math.PI / 2);
    assert.equal(local.position.y, 0);
    // Project the reflected head/hips through the actual mirror plane. Both must fit its aperture.
    const surface = allObjects.find(object => object.isReflector), planeX = surface.getWorldPosition(new THREE.Vector3()).x;
    for (const bone of ['Head and helmet', 'Left hip']) {
      const p = reflected.getObjectByName(bone).getWorldPosition(new THREE.Vector3()); p.x = 2 * planeX - p.x;
      const eye = renderer.camera.position, factor = (planeX - eye.x) / (p.x - eye.x);
      const intersection = eye.clone().lerp(p, factor); const within = surface.worldToLocal(intersection);
      assert.ok(Math.abs(within.x) < surface.geometry.parameters.width / 2 && Math.abs(within.y) < surface.geometry.parameters.height / 2, `${bone} outside mirror aperture`);
    }
    game.setView({ effects: ['reflection_badge_code'] }); game.update(0);
    assert.equal(local.getObjectByName('Identity badge').userData.code, '01'); assert.equal(reflected.getObjectByName('Identity badge').userData.code, '02');
    let observed = false; const render = renderer.render.bind(renderer);
    renderer.render = (world, camera) => { if (renderer.renderTarget) { observed = true; const badge = reflected.getObjectByName('Identity badge'); assert.equal(badge.scale.x, -1); assert.ok(badge.matrixWorld.determinant() < 0); } render(world, camera); };
    game.setQuality('high'); surface.onBeforeRender(renderer, scene, renderer.camera, surface.geometry, surface.material, null);
    renderer.render = render; assert.ok(observed); assert.equal(reflected.getObjectByName('Identity badge').scale.x, 1); assert.ok(reflected.getObjectByName('Identity badge').matrixWorld.determinant() > 0, 'The main render must not keep the reflection-only glyph transform');
    game.setView({ effects: [] }); game.update(0); assert.equal(reflected.getObjectByName('Identity badge').userData.code, '01'); assert.equal(reflected.position.y, 0);
  });

  check('metro readings, controlled count and gradual physical horizon reset without stale textures', () => {
    game.setView({ levelId: 'metro', effects: [] }); game.update(0);
    const board = rootByLabel('Tableau des départs archivés'); const display = board.children.find(object => object.material?.map);
    const normal = display.material.map;
    game.setView({ effects: ['metro_timetable_loop'] }); game.update(0);
    assert.ok(display.material.map.image.__text.some(line => line.includes('T09  ←')));
    game.setView({ effects: ['metro_route_poster'] }); game.update(0);
    const route = rootByLabel('Plan de la ligne').children.find(object => object.material?.map);
    assert.ok(route.material.map.image.__text.includes('NULLE PART'));
    game.setView({ effects: ['metro_platform_count'] }); game.update(0);
    const counter = allObjects.find(object => object.userData.counterValue !== undefined);
    const start = counter.userData.counterValue;
    for (let frame = 0; frame < 51; frame++) game.update(.05);
    assert.equal(counter.userData.counterValue, start + 1);
    let disposed = false; counter.material.map.addEventListener('dispose', () => { disposed = true; });
    game.setView({ effects: ['metro_tunnel_daylight'] }); game.update(0);
    assert.ok(disposed); assert.equal(counter.userData.counterValue, 0);
    const sky = scene.getObjectByName('Impossible daylight horizon'); assert.equal(sky.userData.strength, 0);
    for (let frame = 0; frame < 42; frame++) game.update(.05);
    assert.equal(sky.userData.strength, 1); assert.ok(sky.children.length >= 5);
    game.setView({ effects: [] }); game.update(0);
    assert.equal(display.material.map, normal); assert.equal(sky.visible, false); assert.ok(!route.material.map.image.__text.includes('NULLE PART'));
  });

  check('clinic has distinct bed labels, a separate flat occupant shadow and genuinely reversed drops', () => {
    game.setView({ levelId: 'clinic', effects: [] }); game.update(0);
    const secondBed = rootByLabel('Lit de la salle vitrée');
    let badge; secondBed.traverse(object => { if (object.material?.map) badge = object; });
    assert.deepEqual(badge.material.map.image.__text, ['LIT 10 · EXPOSITION']);
    game.setView({ effects: ['clinic_tag_echo'] }); game.update(0); assert.deepEqual(badge.material.map.image.__text, ['LIT 09 · EXPOSITION']);
    game.setView({ effects: ['clinic_shadow_bed'] }); game.update(0);
    const shadow = scene.getObjectByName('Seated occupant shadow'); assert.ok(shadow.visible);
    const bounds = new THREE.Box3().setFromObject(shadow).getSize(new THREE.Vector3()); assert.ok(bounds.x < .02 && bounds.y > 1.5, 'The occupant must remain a wall projection');
    const drop = scene.getObjectByName('Demonstration drop 1');
    game.setView({ effects: [] }); game.update(0); const normal = drop.userData.flowParameter; game.update(.05);
    assert.ok(Math.abs((drop.userData.flowParameter - normal + 1) % 1 - .011) < .0001);
    game.setView({ effects: ['clinic_iv_reverse'] }); game.update(0); const reverse = drop.userData.flowParameter; game.update(.05);
    assert.ok(Math.abs((reverse - drop.userData.flowParameter + 1) % 1 - .011) < .0001);
    game.setView({ effects: [] }); game.update(0); assert.equal(shadow.visible, false); assert.deepEqual(badge.material.map.image.__text, ['LIT 10 · EXPOSITION']);
  });

  check('the seven hotel exhibits remain inspectable in the complete scene and expose the exact current reading', () => {
    const cases = {
      paired_room: [[-1.7, 9.68], [-3.485, 1.92, 9.68], 'assignment', '205'],
      paired_stamp: [[-1.7, 8.82], [-3.485, 1.92, 8.82], 'document', 'REFUSÉ'],
      paired_newspaper: [[-1.7, 9.25], [-3.25, 1.08, 9.25], 'newspaper', '27 OCTOBRE 2026'],
      paired_luggage: [[1.8, 1.48], [2.973, .90, 1.48], 'luggage', 'rectangulaire : 18'],
      sand_upward: [[-1.7, -6.72], [-3.31, 1.36, -6.72], 'hourglass', 'vers le haut'],
      steam_downward: [[-1.7, -7.60], [-3.13, 1.16, -7.60], 'cup', 'descend'],
      same_key_twice: [[-1.7, -7.2], [-3.51, 1.93, -7.2], 'keys', '2 CLÉS'],
    };
    for (const [effect, [eye, point, expected, text]] of Object.entries(cases)) {
      inspectFrom(effect, eye, point, expected, 'hotel');
      const reading = game.getInspection(); assert.ok(reading?.lines.some(line => line.includes(text)), `${effect}: reading does not match the inspected prop`);
    }
    inspectFrom('metro_timetable_loop', [1.8, -12.8], [3.48, 2.08, -12.8], 'train', 'metro');
    assert.ok(game.getInspection().lines.includes('01:09 · T09 · ← BELVÉDÈRE'));
    inspectFrom('reflection_badge_code', [1.8, 3.75], [3.45, 2.05, 3.75], 'mirror', 'hotel');
    assert.deepEqual(game.getInspection().lines, ['INSPECTEUR 02', 'PARALLAXE']);
  });

  check('the seven added comparison exhibits are reachable in the complete hotel, without exposing another observer’s reading', () => {
    const records = [1.8, 9.2], gallery = [-1.8, 6.95];
    const cases = [
      ['paired_guestbook', records, 'Registre R9 — dernière arrivée', 'guestbook'],
      ['guest_tally', records, 'Afficheur R9 — occupants présents', 'occupancy'],
      ['rules_swap', records, 'Panneau du règlement de Saint-Clair', 'regulations'],
      ['paired_hand', [1.8, 1.9], 'Gant C9 — observer depuis le repère', 'glove'],
      ['paired_photo_weather', gallery, 'Photographie G9 — météo sur le quai', 'weather-photo'],
      ['wrong_team_photo', gallery, 'Photographie G9 — équipe du service de nuit', 'team-photo'],
      ['map_missing_room', gallery, 'Plan G9 — chambres du passage', 'floor-map'],
    ];
    for (const [effect, eye, label, id] of cases) {
      inspectFrom('', eye, () => centerOf(rootByLabel(label)), id); const ordinary = game.getInspection();
      inspectFrom(effect, eye, () => centerOf(rootByLabel(label)), id); const affected = game.getInspection();
      assert.ok(ordinary && affected && JSON.stringify(ordinary.lines) !== JSON.stringify(affected.lines), `${effect}: full-scene inspection lost its private change`);
      game.setView({ effects: [], phase: 'inspect' });
      assert.deepEqual(game.getInspection(), ordinary, `${effect}: old private reading persisted after reset`);
    }
  });

  check('solo perspective changes keep a stable inspection roster, and releasing it restores current connected identities', () => {
    game.setPeers([]); game.setInspectionRoster([{ id: 'training', name: 'Inspecteur', slot: 0 }]);
    const ledger = () => centerOf(rootByLabel('Registre R9 — dernière arrivée'));
    const tally = () => centerOf(rootByLabel('Afficheur R9 — occupants présents'));
    const photo = () => centerOf(rootByLabel('Photographie G9 — équipe du service de nuit'));
    game.setIdentity({ id: 'training', name: 'Inspecteur Alpha', slot: 0 });
    inspectFrom('', [1.8, 9.2], ledger, 'guestbook'); const alphaRegister = game.getInspection();
    game.setIdentity({ id: 'training', name: 'Inspecteur Bêta', slot: 1 });
    inspectFrom('', [1.8, 9.2], ledger, 'guestbook'); assert.deepEqual(game.getInspection(), alphaRegister);
    inspectFrom('paired_guestbook', [1.8, 9.2], ledger, 'guestbook'); assert.notDeepEqual(game.getInspection(), alphaRegister);
    inspectFrom('', [1.8, 9.2], tally, 'occupancy'); assert.equal(game.getInspection().lines[0], 'PRÉSENTS : 01');
    game.setInspectionRoster(null);
    game.setPeers([{ id: 'real-peer', name: 'Camille', slot: 0, pose: { x: -1, z: 5 } }]);
    inspectFrom('', [1.8, 9.2], tally, 'occupancy'); assert.equal(game.getInspection().lines[0], 'PRÉSENTS : 02');
    inspectFrom('wrong_team_photo', [-1.8, 6.95], photo, 'team-photo');
    assert.ok(game.getInspection().lines.some(line => line.includes('Camille')) && game.getInspection().lines.some(line => line.includes('Inspecteur Bêta')));
    game.setPeers([{ id: 'real-peer', name: 'Camille', slot: 0, connected: false }]);
    inspectFrom('', [1.8, 9.2], tally, 'occupancy'); assert.equal(game.getInspection().lines[0], 'PRÉSENTS : 01');
    game.setPeers([]); game.setIdentity({ id: 'local', name: 'Inspecteur', slot: 0 });
    game.setView({ effects: [], levelId: 'hotel', phase: 'inspect' });
  });

  check('delayed reflection preserves one second at multiple refresh rates', () => {
    const local = scene.children.find(object => object.userData.localInspector);
    const reflected = scene.children.find(object => object.userData.reflectionOnly);
    const patterns = [
      ['20 Hz', [1 / 20]], ['60 Hz', [1 / 60]], ['120 Hz', [1 / 120]],
      ['240 Hz', [1 / 240]], ['360 Hz', [1 / 360]],
      ['variable 30/360/60/240 Hz', [1 / 30, 1 / 360, 1 / 60, 1 / 240]],
    ];
    try {
      for (const [name, pattern] of patterns) {
        game.setActive(false);
        game.setView({ effects: [], levelId: 'clinic' });
        game.setView({ effects: ['reflection_delay'], levelId: 'hotel' });
        game.setPose({ x: 0, z: 7, yaw: 0, pitch: 0 });
        game.setActive(true);
        game.setInput({ forward: 1, strafe: 0 });
        for (let time = 0, frame = 0; time < 2 - 1e-12; frame++) {
          const dt = Math.min(pattern[frame % pattern.length], 2 - time);
          game.update(dt); time += dt;
        }
        const lag = reflected.position.z - local.position.z;
        const tolerance = 2.3 * (Math.max(...pattern) + 1 / 120) + 1e-6;
        assert.ok(lag >= 2.3 - 1e-6 && lag <= 2.3 + tolerance, `${name}: one-second reflection lag became ${lag} m`);
      }
    } finally {
      game.setActive(false);
      game.setInput({ forward: 0, strafe: 0 });
      game.setView({ effects: [], levelId: 'clinic' });
      game.setView({ effects: [], levelId: 'hotel' });
      game.setPose({ x: 0, z: 9, yaw: 0, pitch: 0 });
      game.update(0);
    }
  });

  check('each of the three locations has a walkable loop, a solid podium and two exit approaches', () => {
    for (const levelId of ['hotel', 'metro', 'clinic']) {
      game.setView({ effects: [], relayCode: '0909', levelId }); game.setActive(true);
      game.setPose({ x: 0, z: 9, yaw: 0, pitch: 0 }); game.setInput({ forward: 1, strafe: 0 });
      for (let frame = 0; frame < 800; frame++) game.update(.016);
      assert.ok(game.getPose().z > -12.42 && game.getPose().z < -12.3, `${levelId}: route to podium blocked`);
      for (const x of [-1, 1]) {
        game.setPose({ x, z: -12, yaw: 0, pitch: 0 });
        for (let frame = 0; frame < 200; frame++) game.update(.016);
        assert.ok(game.getPose().z < -15 && game.getPose().z >= -15.1, `${levelId}: exit approach blocked`);
      }
    }
    game.setInput({ forward: 0, strafe: 0 });
  });

  check('the cabin can be inspected and crossed using the same guarded route in all its private views', () => {
    inspectFrom('cabine_table_size', [2, -2], () => centerOf(rootByLabel('Table du chalet — tasse et carnet')), 'table', 'cabin');
    assert.ok(game.getInspection().lines[0].includes('rejoint le mur gauche'));
    inspectFrom('cabine_chimney_face', [1.8, -8.5], () => centerOf(scene.getObjectByName('Visage au fond du conduit')), 'fireplace', 'cabin');
    assert.ok(game.getInspection().lines[1].includes('Un visage'));
    const advance = (input, frames) => { game.setInput(input); for (let frame = 0; frame < frames; frame++) game.update(.05); };
    for (const effect of ['', 'cabine_table_size', 'cabine_chimney_face']) {
      game.setView({ effects: effect ? [effect] : [], levelId: 'cabin', phase: 'inspect' }); game.setActive(true); game.setPeers([]);
      game.setPose({ x: 0, z: 9, yaw: 0, pitch: 0 });
      advance({ forward: 1, strafe: 0 }, 65); assert.ok(game.getPose().z < 1.6 && game.getPose().z > 1.4, `${effect}: entry to the marked detour is obstructed`);
      advance({ forward: 0, strafe: 1 }, 18); assert.ok(game.getPose().x > 2 && game.getPose().x < 2.15);
      advance({ forward: 1, strafe: 0 }, 50); assert.ok(game.getPose().z < -4 && game.getPose().z > -4.4, `${effect}: the table's shared side passage is obstructed`);
      advance({ forward: 0, strafe: -1 }, 18); assert.ok(Math.abs(game.getPose().x) < .02);
      advance({ forward: 1, strafe: 0 }, 100); assert.ok(game.getPose().z > -12.5 && game.getPose().z < -12.2, `${effect}: the terminal is inaccessible`);
      for (const x of [-1, 1]) {
        game.setPose({ x, z: -12, yaw: 0, pitch: 0 }); advance({ forward: 1, strafe: 0 }, 50);
        assert.ok(game.getPose().z < -14.95 && game.getPose().z >= -15.1, `${effect}: exit approach is blocked`);
      }
    }
    game.setInput({ forward: 0, strafe: 0 }); game.setView({ effects: [], levelId: 'hotel' });
  });

  check('real acoustic props are reachable, animate on intent and preserve private sound through A/B', () => {
    game.setObservationActive(true);
    inspectFrom('telephone_breath', [2.4, 8.65], [2.56, 1.25, 7.65], 'phone');
    assert.equal(game.listen(), true);
    game.update(.05);
    assert.equal(game.getAcousticFrame().phoneLifted, true);
    assert.ok(game.getAcousticFrame().voices.some(v => v.kind === 'breath'));
    const receiver = rootByLabel('Téléphone de la réception').children.find(o => o.isGroup);
    assert.equal(receiver.position.y, .30);
    game.setView({effects: [], levelId: 'hotel', phase: 'inspect'});game.update(0);
    assert.equal(game.getAcousticFrame().phoneLifted, true);
    assert.ok(!game.getAcousticFrame().voices.some(v => v.kind === 'breath'));
    game.stopListening();game.update(0);assert.equal(receiver.position.y, .11);
    inspectFrom('music_one_note', [-1.8, -10.10], [-3.35, 1.18, -10.10], 'music-box');
    assert.equal(game.listen(), true);
    for (let i=0;i<180;i++)game.update(.05);
    assert.ok(game.getAcousticFrame().voices.some(v=>v.kind==='held-note'));
    game.setObservationActive(false);game.update(.05);
    assert.equal(game.getAcousticFrame().voices.length,0);
    const angle=game.getAcousticFrame().musicAngle;
    for(let i=0;i<50;i++)game.update(.05);
    assert.equal(game.getAcousticFrame().musicAngle,angle);
    assert.equal(game.listen(),false);
    game.setObservationActive(true);
    game.setView({effects:['rain_inside'],phase:'inspect',levelId:'hotel',loop:777});
    game.setPose({x:0,z:2.65});game.update(.05);
    assert.match(game.getAcousticFrame().caption,/plafond/);
    game.setView({effects:[],phase:'reference',levelId:'hotel',loop:778});game.update(0);
    assert.match(game.getAcousticFrame().caption,/fenêtre/);
    assert.equal(game.getAcousticFrame().musicPlaying,false);
    game.setView({effects:[],phase:'inspect',levelId:'cabin'});game.update(0);
    assert.equal(game.getAcousticFrame().voices.length,0);
    game.setView({effects:[],phase:'inspect',levelId:'hotel'});
  });

  check('optional observatory control and horizon are inspectable through the complete scene', () => {
    game.setView({levelId:'observatory',phase:'inspect',loop:191,contextKey:'obs-local',effects:['observatory_earth']});
    game.setActive(true);game.setObservationActive(true);game.setInput({forward:0,strafe:0});
    const aim=(x,z,tx,ty,tz)=>{game.setPose({x,z,yaw:Math.atan2(-(tx-x),-(tz-z)),pitch:Math.atan2(ty-1.67,Math.hypot(tx-x,tz-z))});for(let i=0;i<5;i++)game.update(.016);};
    aim(-1.9,-4.45,-3.28,1.23,-4.45);
    assert.equal(game.getTarget()?.id,'observatory-shutters');
    assert.equal(game.getPropTarget(),'observatory-shutters');assert.equal(game.activateProp(),true);
    const planet=scene.getObjectByName('O9 — planète privée');
    for(let i=0;i<32;i++)game.update(.05);
    aim(-1.9,-7.6,-3.38,1.67,-7.6);
    assert.equal(game.getTarget()?.id,'observatory-window');assert.equal(game.getPropTarget(),null);
    assert.equal(planet.visible,true);assert.match(game.getInspection().lines.join(' '),/UN GRAND DISQUE/);
    game.setQuality('low');assert.equal(planet.visible,true);
    game.setView({levelId:'observatory',phase:'inspect',loop:191,contextKey:'obs-local',effects:[]});
    for(let i=0;i<5;i++)game.update(.016);
    assert.equal(planet.visible,false);assert.match(game.getInspection().lines.join(' '),/SANS GRAND DISQUE/);
    game.setView({levelId:'observatory',phase:'reference',loop:192,contextKey:'obs-local',effects:['observatory_earth']});
    assert.equal(planet.visible,false);for(let i=0;i<5;i++)game.update(.016);
    assert.match(game.getInspection().lines.join(' '),/0 %/);
    game.setView({levelId:'hotel',phase:'reference',effects:[]});game.setQuality('high');game.setActive(false);
  });

  check('observatory gallery preserves the walking route and hides its exterior outside the optional location', () => {
    game.setView({levelId:'observatory',phase:'reference',loop:193,effects:[]});
    game.setActive(true);game.setObservationActive(true);game.setPose({x:0,z:9,yaw:0,pitch:0});game.setInput({forward:1,strafe:0});
    for(let i=0;i<200;i++)game.update(.05);
    assert.ok(game.getPose().z< -10,'Entry-to-diagnostic route must remain walkable');
    game.setInput({forward:0,strafe:0});
    const root=scene.getObjectByName('Observatoire 09 — galerie terrestre');assert.equal(root.visible,true);
    for(const levelId of ['hotel','metro','clinic','cabin','archives']) {game.setView({levelId,phase:'reference',effects:[]});assert.equal(root.visible,false);}
    game.setView({levelId:'hotel',phase:'reference',effects:[]});game.setActive(false);
  });

  check('lift button remains reachable in the complete scene and cannot trap the player behind its doors', () => {
    game.setPeers([]);game.setSharedInteractions(null);game.setActive(true);game.setObservationActive(true);
    game.setView({phase:'inspect',loop:91,levelId:'hotel',effects:['visitor_one_frame']});
    game.setPose({x:-2.45,z:-13.95,yaw:0,pitch:0});game.setInput({forward:0,strafe:0});
    scene.updateMatrixWorld(true);for(let i=0;i<4;i++)game.update(.016);
    assert.equal(game.getTarget()?.id,'lift');assert.equal(game.getPropTarget(),'lift');assert.equal(game.activateProp(),true);
    for(let i=0;i<4*60;i++)game.update(1/60);
    assert.equal(scene.getObjectByName('Ascenseur — passager persistant').visible,true);
    game.setInput({forward:1,strafe:0});for(let i=0;i<4*60;i++)game.update(1/60);
    assert.ok(game.getPose().z>=-15.10,'Player stays in the corridor, not the moving cabin');
    game.setInput({forward:-1,strafe:0});for(let i=0;i<60;i++)game.update(1/60);
    assert.ok(game.getPose().z>-14,'Retreat always works');game.setInput({forward:0,strafe:0});
    game.setView({phase:'reference',loop:92,levelId:'hotel',effects:[]});
    assert.equal(scene.getObjectByName('Ascenseur — passager persistant').visible,false);
  });

  check('actual post-collision poses drive footsteps and lost remote snapshots suppress residual proof', () => {
    game.setPeers([]);game.setSharedInteractions(null);game.setActive(true);game.setObservationActive(true);
    game.setView({phase:'inspect',loop:93,levelId:'hotel',effects:['footsteps_unowned']});game.setPose({x:0,z:0,yaw:0,pitch:0});
    game.setInput({forward:0,strafe:0});for(let i=0;i<4*60;i++)game.update(1/60);
    assert.ok(game.getFootstepFrame().residualCount>0);
    game.setInput({forward:1,strafe:0});game.update(.05);assert.equal(game.getFootstepFrame().residualCount,0);game.setInput({forward:0,strafe:0});
    game.setSharedInteractions([],1000);for(let i=0;i<5*60;i++)game.update(1/60);
    assert.equal(game.getFootstepFrame().residualCount,0);assert.match(game.getFootstepFrame().caption,/synchronisées/);
    game.setSharedInteractions([],900);game.update(.01);assert.equal(game.getFootstepFrame().networkFresh,false,'Old poll cannot re-enable the residual proof');
    game.setSharedInteractions(null);game.setObservationActive(false);game.update(.1);assert.equal(game.getFootstepFrame().voices.length,0);game.setObservationActive(true);
  });

  check('real scene observation timers stop behind a modal or unfocused browser', () => {
    game.setView({ effects: ['photo_age'], phase: 'inspect', levelId: 'hotel', loop: 811 });
    game.setActive(true); game.setPose({ x: -1.8, z: -14.2, yaw: 0, pitch: 0 });
    game.setInput({ forward: 0, strafe: 0 });
    const portrait = scene.getObjectByName('P9 — portrait du gardien');
    assert.ok(portrait);
    game.setObservationActive(false);
    for (let i = 0; i < 500; i++) game.update(.05);
    assert.equal(portrait.userData.age, 0, 'Modal time must not secretly age the portrait');
    game.setObservationActive(true);
    for (let i = 0; i < 440; i++) game.update(.05);
    assert.ok(portrait.userData.age > .99, 'The visible inspection resumes normally');
    game.setView({ effects: [], phase: 'reference', levelId: 'hotel', loop: 812 });
    assert.equal(portrait.userData.age, 0);
  });

  check('C9 projects the real body without moving it and preserves neutral low-quality comparison', () => {
    game.setIdentity({id:'shadow-self',name:'Alpha',slot:0});game.setPeers([]);game.setSharedInteractions(null);
    game.setView({phase:'inspect',levelId:'hotel',loop:941,effects:['shadow_points']});game.setActive(true);game.setObservationActive(true);
    game.setPose({x:-.5,z:-3.05,yaw:0,pitch:-1});game.setInput({forward:0,strafe:0});
    for(let i=0;i<80;i++)game.update(1/60);
    assert.equal(game.getShadowFrame().pointing,true);assert.equal(game.getShadowFrame().target.id,'training-witness-T1');
    const body=scene.children.find(o=>o.userData.localInspector);const q=body.getObjectByName('Right shoulder').quaternion.toArray();
    const shadow=scene.getObjectByName('C9 — projection du corps shadow-self');assert.ok(shadow.visible);
    assert.notDeepEqual(shadow.getObjectByName('Right shoulder').quaternion.toArray(),q);
    for(const quality of ['low','medium','high']){game.setQuality(quality);game.update(.02);assert.equal(shadow.visible,true);}
    // The living body only breathes (under a third of a degree); the projection itself never bends it.
    const still=()=>assert.ok(body.getObjectByName('Right shoulder').quaternion.angleTo(new THREE.Quaternion().fromArray(q))<.005);still();
    const before=game.getPose();game.setView({phase:'inspect',levelId:'hotel',loop:941,effects:[]});game.update(.02);
    assert.deepEqual(game.getPose(),before);assert.deepEqual(shadow.getObjectByName('Right shoulder').quaternion.toArray(),body.getObjectByName('Right shoulder').quaternion.toArray());still();
    game.setView({phase:'reference',levelId:'hotel',loop:942,effects:['shadow_points']});game.update(.02);assert.equal(game.getShadowFrame().pointing,false);
    game.setObservationActive(false);assert.equal(shadow.visible,false);assert.equal(body.getObjectByName('Foot contact shadow').visible,true);game.setObservationActive(true);
  });

  check('C9 sign is physically inspectable; all movement bounds survive the new station',()=>{
    game.setView({phase:'reference',loop:943,levelId:'hotel',effects:[]});game.setActive(true);game.setObservationActive(true);game.setPeers([]);game.setSharedInteractions(null);
    game.setPose({x:0,z:1.4,yaw:0,pitch:Math.atan2(.014-1.67,2.7)});game.setInput({forward:0,strafe:0});
    for(let i=0;i<5;i++)game.update(.016);assert.equal(game.getTarget()?.id,'body-shadow');assert.ok(game.getInspection()?.title.includes('C9'));
    game.setPose({x:0,z:-.9,yaw:0,pitch:0});game.setInput({forward:1,strafe:0});for(let i=0;i<60;i++)game.update(1/60);
    assert.ok(game.getPose().z<-3,'Paint does not create a new collision');game.setInput({forward:0,strafe:0});
  });

  check('changing passage context invalidates a selected support before the next animation frame',()=>{
    game.setView({phase:'reference',levelId:'hotel',loop:943,effects:[],contextKey:'previous-session'});
    game.setActive(true);game.setObservationActive(true);game.setPeers([]);game.setSharedInteractions(null);
    game.setPose({x:0,z:1.4,yaw:0,pitch:Math.atan2(.014-1.67,2.7)});game.setInput({forward:0,strafe:0});
    for(let i=0;i<5;i++)game.update(.016);
    assert.equal(game.getTarget()?.id,'body-shadow');
    game.setView({phase:'reference',levelId:'hotel',loop:943,effects:[],contextKey:'new-session'});
    assert.equal(game.getTarget(),null);
    assert.equal(game.getInspection(),null);
  });

  check('real elapsed polling age suppresses shadows and residual proof after an animation-frame stall',()=>{
    const descriptor=Object.getOwnPropertyDescriptor(performance,'now');let now=10000;
    Object.defineProperty(performance,'now',{value:()=>now,configurable:true});
    try{
      game.setView({phase:'inspect',levelId:'hotel',loop:944,effects:['shadow_points','footsteps_unowned'],contextKey:'shadow-network'});
      game.setPose({x:-.5,z:-3.05,yaw:0,pitch:0});game.setPeers([{id:'shadow-peer',name:'Bravo',slot:1,connected:true,pose:{x:1.2,z:-3.05,yaw:0}}]);
      game.setSharedInteractions([],100000);for(let i=0;i<70;i++){now+=16;game.update(1/60);}
      assert.equal(game.getShadowFrame().pointing,true);
      now+=5000;game.update(.001);assert.equal(game.getShadowFrame().pointing,false);assert.equal(game.getFootstepFrame().networkFresh,false);
      game.setSharedInteractions([],99999);game.update(.001);assert.equal(game.getShadowFrame().reason,'synchronizing');
      game.setSharedInteractions([],100001);for(let i=0;i<70;i++){now+=16;game.update(1/60);}
      assert.equal(game.getShadowFrame().pointing,true);
      game.setPeers([{id:'shadow-peer',name:'Bravo',slot:1,connected:false,pose:{x:1.2,z:-3.05}}]);game.update(.02);assert.equal(game.getShadowFrame().pointing,false);
    }finally{if(descriptor)Object.defineProperty(performance,'now',descriptor);else delete performance.now;game.setPeers([]);game.setSharedInteractions(null);}
  });


  check('context loss stops scene rendering, movement and stale selection synchronously',()=>{
    const canvas=Object.assign(new EventTarget(),{clientWidth:900,clientHeight:600}),signals=[];
    const local=createScene(canvas,{onGraphicsState:s=>signals.push(s)});
    try{
      local.setActive(true);local.setObservationActive(true);local.setInput({forward:1,strafe:0});local.update(.02);
      const r=globalThis.__parallaxeGeometryRenderer,pose=local.getPose(),calls=r.resets;
      const event=new Event('webglcontextlost',{cancelable:true});canvas.dispatchEvent(event);
      assert.equal(event.defaultPrevented,true);assert.equal(local.isGraphicsAvailable(),false);
      assert.deepEqual(signals,['lost']);local.update(.05);assert.equal(r.resets,calls);
      local.setInput({forward:1,strafe:1});local.look(100,100);local.update(.05);
      assert.deepEqual(local.getPose(),pose);assert.equal(local.getTarget(),null);assert.equal(local.getInspection(),null);
      canvas.dispatchEvent(new Event('webglcontextlost',{cancelable:true}));assert.deepEqual(signals,['lost']);
    }finally{local.dispose();}
  });
  check('restoration rebakes environment and render targets without changing geometry or pose',()=>{
    const canvas=Object.assign(new EventTarget(),{clientWidth:900,clientHeight:600}),signals=[];
    const local=createScene(canvas,{onGraphicsState:s=>signals.push(s)});
    try{
      local.setView({phase:'reference',levelId:'observatory',effects:[]});local.setActive(true);local.setObservationActive(true);
      local.setQuality('low');local.setPose({x:1,z:3,yaw:.5,pitch:.2});local.update(0);
      const r=globalThis.__parallaxeGeometryRenderer,pose=local.getPose(),stats=local.getStats(),previous=r.scene.environment;
      canvas.dispatchEvent(new Event('webglcontextrestored'));assert.equal(r.environmentTargets.length,1);
      canvas.dispatchEvent(new Event('webglcontextlost',{cancelable:true}));
      canvas.dispatchEvent(new Event('webglcontextrestored'));
      assert.equal(local.isGraphicsAvailable(),true);assert.deepEqual(signals,['lost','restored']);
      assert.notEqual(r.scene.environment,previous);assert.equal(r.environmentTargets.length,2);assert.equal(r.environmentTargets[0].disposeCount,1);
      assert.equal(r.info.autoReset,false);assert.equal(r.shadowMap.enabled,false);assert.equal(r.pixelRatio,1);
      local.update(0);assert.deepEqual(local.getPose(),pose);assert.equal(local.getStats().sceneTriangles,stats.sceneTriangles);
      assert.deepEqual(local.getStats().loadedLevels,stats.loadedLevels);
      assert.equal(local.getPropTarget(),null,'Recovery never rearms observation by itself');
      canvas.dispatchEvent(new Event('webglcontextrestored'));assert.equal(r.environmentTargets.length,2);
    }finally{const r=globalThis.__parallaxeGeometryRenderer;local.dispose();for(const env of r.environmentTargets)assert.equal(env.disposeCount,1);}
  });
  check('failed restoration remains blocked and emits no provider error or hidden observation',()=>{
    const canvas=Object.assign(new EventTarget(),{clientWidth:900,clientHeight:600}),signals=[];
    const local=createScene(canvas,{onGraphicsState:s=>signals.push(s)});
    try{
      local.update(0);const r=globalThis.__parallaxeGeometryRenderer,calls=r.resets;
      canvas.dispatchEvent(new Event('webglcontextlost',{cancelable:true}));r.failEnvironment=true;
      assert.doesNotThrow(()=>canvas.dispatchEvent(new Event('webglcontextrestored')));
      assert.deepEqual(signals,['lost','failed']);assert.equal(local.isGraphicsAvailable(),false);
      local.update(.05);assert.equal(r.resets,calls);
    }finally{local.dispose();}
  });
  check('disposed scene removes context listeners and never allocates on a late restoration',()=>{
    const canvas=Object.assign(new EventTarget(),{clientWidth:900,clientHeight:600}),signals=[];
    const local=createScene(canvas,{onGraphicsState:s=>signals.push(s)}),r=globalThis.__parallaxeGeometryRenderer;
    local.dispose();canvas.dispatchEvent(new Event('webglcontextlost',{cancelable:true}));canvas.dispatchEvent(new Event('webglcontextrestored'));
    assert.deepEqual(signals,[]);assert.equal(r.environmentTargets.length,1);assert.equal(r.environmentTargets[0].disposeCount,1);
    assert.equal(local.isGraphicsAvailable(),false);
  });
  globalThis.__parallaxeGeometryRenderer=renderer;
  function aimFieldDocument(id='hotel',phase='reference',effects=[]) {
    game.setView({phase,levelId:id,effects,contextKey:'field-document-'+id,loop:1});
    game.setActive(true);game.setObservationActive(true);game.setInput({forward:0,strafe:0});
    const dz=11.913-9;
    game.setPose({x:0,y:1.67,z:9,yaw:Math.atan2(1.8,-dz),pitch:Math.atan2(-.05,Math.hypot(1.8,dz))});
    for(let i=0;i<8;i++)game.update(0);
  }
  for(const [id,noteId]of [['hotel','SC-01'],['metro','T9-01'],['clinic','AB-01'],['cabin','CH-01'],['observatory','O9-01'],['archives','AR-01']])check('physical field document is reachable by the actual scene Raycaster in '+id,()=>{
    aimFieldDocument(id);
    assert.equal(game.getTarget()?.id,'mission-note');assert.deepEqual(game.getMissionDocument(),{id:noteId,levelId:id});
    const board=scene.getObjectByName('Consigne de relève — support physique');
    const page=scene.getObjectByName('Feuillet public — copie à conserver');
    assert.equal(board.userData.noteId,noteId);assert.ok(page.material.map.image.__text.includes(noteId));
    const box=new THREE.Box3().setFromObject(board);assert.ok(box.min.z>11.3,'Outside all walking space');
    assert.ok(box.max.z>=12.03,'Backing meets the innermost end wall in every location');
    // Check the real scene, not only the list of selectable targets: no wall hides the sheet.
    const ray=new THREE.Raycaster(new THREE.Vector3(-1.8,1.595,10.9),new THREE.Vector3(0,0,1),0,2);
    const solid=[];scene.traverse(o=>{
      if(!o.isMesh||!o.material||o.material.visible===false)return;
      let visible=true;for(let n=o;n;n=n.parent)if(!n.visible)visible=false;
      if(visible)solid.push(o);
    });
    const hit=ray.intersectObjects(solid,false)[0];assert.ok(hit);assert.equal(hit.object,page,'Visible paper is before the wall');
  });
  check('document uses the same sheet under normal/A/B and every quality without extra allocation',()=>{
    aimFieldDocument();const sheet=scene.getObjectByName('Feuillet public — copie à conserver');
    const map=sheet.material.map,stats=game.getStats();
    for(const q of ['low','medium','high']){
      game.setQuality(q);aimFieldDocument('hotel','inspect',['portrait_empty','blackout']);
      assert.equal(game.getMissionDocument()?.id,'SC-01');assert.equal(sheet.material.map,map);
      assert.equal(game.getStats().meshes,stats.meshes);assert.equal(game.getStats().sceneTriangles,stats.sceneTriangles);
    }
  });
  check('document reading rejects paused, inactive, terminal and stale-context selection',()=>{
    aimFieldDocument();game.setObservationActive(false);assert.equal(game.getMissionDocument(),null);
    game.setObservationActive(true);game.setActive(false);assert.equal(game.getMissionDocument(),null);
    aimFieldDocument();game.setView({phase:'reference',levelId:'hotel',contextKey:'replacement',loop:1});assert.equal(game.getMissionDocument(),null);
    for(const phase of ['reveal','won','lost','menu','lobby']){aimFieldDocument('hotel',phase);assert.equal(game.getMissionDocument(),null);}
    aimFieldDocument('hotel');game.setView({phase:'reference',levelId:'metro',contextKey:'replacement',loop:2});assert.equal(game.getMissionDocument(),null);
  });
  game.setView({phase:'reference',levelId:'hotel',effects:[]});game.setActive(false);game.update(0);
  check('A26: eye, bodies, doors and widths share one metric scale in every location',()=>{
    game.setActive(true);
    for(const id of ['hotel','metro','clinic','cabin','observatory','archives']){
      game.setView({phase:'reference',levelId:id,effects:[],contextKey:'scale-'+id});game.setPose({x:0,z:9,yaw:0,pitch:0});game.update(0);scene.updateMatrixWorld(true);
      assert.ok(Math.abs(renderer.camera.position.y-1.67)<.03,id);
      // Real walkable width at the entry, from collisions.
      const reach=side=>{game.setPose({x:0,z:9,yaw:0,pitch:0});for(let i=0;i<240;i++){game.setInput({forward:0,strafe:side,sprint:false});game.update(.05);}game.setInput({forward:0,strafe:0,sprint:false});return game.getPose().x;};
      const width=reach(1)-reach(-1);assert.ok(width>3&&width<9,`${id} ${width}`);
    }
    game.setView({phase:'reference',levelId:'hotel',effects:[]});game.update(0);
    for(const slot of [0,1,2,3]){const m=createInspector({id:'s'+slot,name:'S',slot},{nameplate:false});m.root.updateMatrixWorld(true);const h=new THREE.Box3().setFromObject(m.root,true).getSize(new THREE.Vector3()).y;assert.ok(h>1.6&&h<2.0,`${slot} ${h}`);m.dispose();}
  });
  check('A32: each quality keeps the same visible proof for every visual case',()=>{
    const state=root=>{const out=[];(function walk(o){if(!o.visible)return;const m=o.material;if(o.isMesh)out.push([o.uuid,...[...o.position.toArray(),...o.quaternion.toArray(),...o.scale.toArray()].map(v=>+v.toFixed(5)),o.geometry?.uuid,m&&!Array.isArray(m)?[m.uuid,m.color?.getHex(),m.emissive?.getHex(),+(m.emissiveIntensity??0).toFixed(3),+(m.opacity??1).toFixed(3)].join():''].join());for(const c of o.children)walk(c);})(root);return out;};
    const cases=[...SCENE_EFFECTS];assert.ok(cases.length>60);
    for(const id of cases){
      const views=[];for(const quality of ['low','medium','high']){
        game.setQuality(quality);
        game.setView({phase:'reference',levelId:'hotel',effects:[],contextKey:'proof'});game.update(0);game.setView({phase:'inspect',levelId:'hotel',effects:[id],contextKey:'proof',loop:1});game.setPose({x:0,z:4,yaw:0,pitch:0});game.update(0);
        views.push(state(scene));
      }
      const base=new Set(views[0]);for(const v of views.slice(1)){assert.equal(v.length,base.size,id);assert.deepEqual(v.filter(x=>!base.has(x)).slice(0,3),[],id);}
    }
    game.setQuality('high');game.setView({phase:'reference',levelId:'hotel',effects:[]});game.update(0);
  });
  check('a colleague at the same spot leaves the main view but stays in mirrors, then comes back',()=>{
    game.setView({phase:'reference',levelId:'hotel',effects:[]});game.setPose({x:0,z:4,yaw:0,pitch:0});const original=renderer.render,seen=[];
    const at=x=>{game.setPeers([{id:'close',name:'Close',slot:1,connected:true,pose:{x,y:1.65,z:4,yaw:0,pitch:0}}]);for(let i=0;i<40;i++)game.update(.05);};
    renderer.render=function(s,c){const badge=[];s.traverse(o=>{if(o.userData.inspect?.id==='player'&&o.userData.inspect.label==='Close')badge.push(o);});const body=[];for(const root of badge)root.traverse(o=>{if(o.isMesh)body.push(o.layers.mask);});if(body.length)seen.push([c===renderer.camera,body]);return original.call(this,s,c);};
    try{at(.1);assert.ok(seen.length);const near=seen.at(-1)[1];assert.ok(near.every(m=>m===2),'Only the mirror layer');at(2);assert.ok(seen.at(-1)[1].some(m=>m&1),'Visible again');}
    finally{renderer.render=original;game.setPeers([]);game.update(0);}
  });
  check('hall_stretch: longer and countable for one perception, same metres for the network, exact return',()=>{
    const state=()=>{const out=[];scene.updateMatrixWorld(true);scene.traverse(o=>{if(o.isMesh||o.isLight)out.push([o.uuid,o.geometry?.uuid,o.parent.uuid,...o.matrixWorld.elements.map(n=>+n.toFixed(6))]);});return out;};
    const posts=side=>{const rows=new Set();scene.traverse(o=>{for(const part of o.userData.parts??[])if(part.post){const p=o.geometry.attributes.position;for(let i=0;i<p.count;i++)if(p.getX(i)*side>3.5&&Math.abs(p.getY(i)-.935)<.002)rows.add(Math.round(p.getZ(i)*1));}});return rows.size;};
    const walk=effects=>{game.setView({phase:'inspect',levelId:'hotel',effects,contextKey:'stretch',loop:2});game.setPose({x:0,z:9,yaw:0,pitch:0});const track=[];for(let i=0;i<260;i++){game.setInput({forward:1,strafe:i%50<8?.4:0,sprint:false});game.update(.05);track.push([game.getPose().x,game.getPose().z,renderer.camera.position.z,renderer.camera.fov]);}game.setInput({forward:0,strafe:0});return track;};
    const normal=walk([]),few=posts(1),view=effects=>game.setView({phase:'inspect',levelId:'hotel',effects,contextKey:'stretch',loop:2});
    view([]);const before=state();view(['hall_stretch']);assert.notDeepEqual(state(),before);view([]);assert.deepEqual(state(),before);
    const longer=walk(['hall_stretch']),many=posts(1);
    assert.deepEqual(longer.map(p=>p.slice(0,2)),normal.map(p=>p.slice(0,2)),'Collisions and network positions are the common ones');
    assert.equal(many,few+3);assert.ok(longer.every((p,i)=>p[3]===normal[i][3]));
    let previous=null;for(const [,z,camera] of longer){assert.ok(camera<=z+1e-6&&camera>=z-4.2001);if(previous)assert.ok(Math.abs(camera-previous[1])<=1.401*Math.abs(z-previous[0])+1e-6);previous=[z,camera];}
    game.setPeers([{id:'far',name:'Far',slot:1,connected:true,pose:{x:1,y:1.65,z:-12,yaw:0,pitch:0}}]);for(let i=0;i<4;i++)game.update(.05);
    let far=null;scene.traverse(o=>{if(o.userData.inspect?.label==='Far')far=o.getWorldPosition(new THREE.Vector3());});assert.ok(Math.abs(far.z+16.2)<.02,`${far.z}`);game.setPeers([]);view([]);assert.equal(posts(1),few);game.update(0);
  });
  check('P0 is visible only as a public state and never becomes an inspectable support',()=>{
    game.setView({phase:'inspect',levelId:'hotel',effects:[],loop:3,contextKey:'p0'});game.setPose({x:0,z:4,yaw:0,pitch:0});
    const figure=scene.getObjectByName('Présence P0 — règle d’équipe');assert.ok(figure);assert.equal(figure.visible,false);
    game.setPresence({phase:'active',x:0,z:0,progress:0,watched:true,contact:false});game.update(.02);assert.equal(figure.visible,true);assert.equal(figure.userData.inspect,undefined);
    game.setView({phase:'inspect',levelId:'hotel',effects:[],loop:4,contextKey:'p0'});game.update(.02);assert.equal(figure.visible,false,'A new passage forgets it');
    game.setView({phase:'reference',levelId:'hotel',effects:[],loop:5});game.setPresence({phase:'active',x:0,z:0,progress:0,watched:true,contact:false});game.update(.02);assert.equal(figure.visible,false,'Never in the reference passage');
  });
  check('quality caps, peer cleanup and ready callback are consistent', () => {
    game.setQuality('medium'); assert.equal(renderer.pixelRatio, 1.25);
    game.setQuality('low'); assert.equal(renderer.pixelRatio, 1);
    game.setQuality('high'); assert.equal(renderer.pixelRatio, 1.5);
    const originalMeshes = game.getStats().meshes;
    game.setPeers([{ id: 'inspection-test', name: 'Test', pose: { x: 1, z: 3, yaw: 0 } }]);
    assert.ok(game.getStats().meshes > originalMeshes);
    game.setPeers([]); assert.equal(game.getStats().meshes, originalMeshes);
    assert.equal(onReadyCount, 1);
    const resources = new Set();
    scene.traverse(object => {
      if (object.geometry) resources.add(object.geometry);
      for (const mat of object.material ? (Array.isArray(object.material) ? object.material : [object.material]) : []) {
        resources.add(mat); if (mat.map) resources.add(mat.map);
      }
    });
    const disposals = new Map(); for (const resource of resources) resource.addEventListener('dispose', () => disposals.set(resource, (disposals.get(resource) || 0) + 1));
    game.dispose(); game.dispose(); assert.ok(renderer.disposed);
    for (const resource of resources) assert.equal(disposals.get(resource), 1, `Resource ${resource.type} was leaked or disposed twice`);
  });
  for(const visit of [null,'observatory','archives'])check('partial scene teardown releases each constructed resource once ('+(visit??'hotel only')+')',()=>{
    const partial=createScene({clientWidth:1440,clientHeight:900});
    try{
      if(visit)partial.setView({phase:'reference',levelId:visit,effects:[]});
      partial.update(0);const local=globalThis.__parallaxeGeometryRenderer,resources=new Set();
      local.scene.traverse(o=>{
        if(o.geometry)resources.add(o.geometry);
        for(const m of o.material?(Array.isArray(o.material)?o.material:[o.material]):[]){resources.add(m);if(m.map)resources.add(m.map);}
        if(o.userData.reflectiveSurface)resources.add(o.getRenderTarget());
      });
      const counts=new Map();for(const r of resources)r.addEventListener('dispose',()=>counts.set(r,(counts.get(r)??0)+1));
      const loaded=partial.getStats().loadedLevels;
      partial.dispose();partial.dispose();partial.setView({phase:'reference',levelId:'cabin'});
      assert.deepEqual(partial.getStats().loadedLevels,loaded,'Disposed scene never constructs another location');
      assert.equal(local.disposed,true);
      for(const r of resources)assert.equal(counts.get(r),1,r.type??'render target');
    }finally{partial.dispose();}
  });
} finally {
  game?.dispose();
  globalThis.window = originalWindow;
  globalThis.document = originalDocument;
  globalThis.__parallaxeGeometryRenderer = originalCapture;
  fs.rmSync(directory, { recursive: true, force: true });
}

console.log(JSON.stringify({
  verification: 'CPU geometry, transforms, materials, collision and raycasting only',
  passed: passed.length,
  checks: passed,
  entryTriangles: entryStats.sceneTriangles,
  entryMeshes: entryStats.meshes,
  entryReflectiveSurfaces: entryStats.reflectiveSurfaces,
  sceneTriangles: finalStats.sceneTriangles,
  sceneMeshesIncludingInactiveAnomalies: finalStats.meshes,
  trianglesByLocationIncludingInactiveAnomalies: finalStats.levelTriangles,
  trianglesPerInspector: finalStats.inspectorTriangles,
  planarReflectiveSurfacesTotal: finalStats.reflectiveSurfaces,
  visualRendering: 'UNVERIFIED — no WebGL context, pixel, shader, lighting-appearance or FPS test',
}, null, 2));
