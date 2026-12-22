/** Image, sound and comfort settings on real sources. The renderer and audio devices are recorded doubles: no pixel or listening claim. */
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join,dirname} from 'node:path';import {pathToFileURL} from 'node:url';import {createRequire} from 'node:module';
import ts from 'typescript';import * as THREE from 'three';
const require=createRequire(import.meta.url),dir=await mkdtemp(join(tmpdir(),'p9-comfort-')),three=pathToFileURL(join(dirname(require.resolve('three')),'three.module.js')).href;
globalThis.document={createElement(){const c={width:0,height:0};c.getContext=()=>new Proxy({},{get:(o,k)=>o[k]??(()=>({addColorStop(){}})),set:(o,k,v)=>(o[k]=v,true)});return c;}};
for(const name of ['material-relief','post-fx','presence-model','score','accessibility','radio-evidence','radio','inspector-anatomy','avatar','levels','weather','weather-world','epilogue-scenes']){
  let code=ts.transpileModule(await readFile(new URL(`../src/game/${name}.ts`,import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
  code=code.replace(/from '(\.\/[^']+)'/g,"from '$1.mjs'").replace("from 'three'",`from '${three}'`).replace(/from '(three\/addons\/[^']+)'/g,(_,s)=>`from '${pathToFileURL(require.resolve(s)).href}'`);
  await writeFile(join(dir,name+'.mjs'),code);
}
const load=n=>import(pathToFileURL(join(dir,n+'.mjs')));
const {reliefPixels,reliefProfile,acceptsRelief,createRelief}=await load('material-relief'),{createPostFx,MAX_VIGNETTE}=await load('post-fx'),{createPresenceModel}=await load('presence-model');
const {barNotes,frequency,Score}=await load('score'),A=await load('accessibility'),{channelGain}=await load('radio'),{createInspector,OUTFITS}=await load('avatar'),{clampWalk,facingWitness,witnessInView,buildDossierRoom}=await load('epilogue-scenes');
test.after(()=>rm(dir,{recursive:true,force:true}));

test('relief is reproducible, tiling and centred; readable surfaces are excluded',()=>{
  const a=reliefPixels(64);assert.deepEqual(a,reliefPixels(64));const mean=[0,1,2].map(k=>{let s=0;for(let i=k;i<a.length;i+=4)s+=a[i];return s/(a.length/4);});for(const m of mean.slice(0,2))assert.ok(Math.abs(m-128)<3);
  let seam=0;for(let y=0;y<64;y++)seam=Math.max(seam,Math.abs(a[(y*64+63)*4+3]-a[y*64*4+3]));assert.ok(seam<60);
  for(const m of [{roughness:.95,metalness:0},{roughness:.3,metalness:0},{roughness:.7,metalness:0},{roughness:.4,metalness:.8}])assert.ok(reliefProfile(m).bump<.4);
  const std=o=>new THREE.MeshStandardMaterial(o);assert.equal(acceptsRelief(std({})),true);
  for(const m of [std({map:new THREE.Texture()}),std({emissive:0xffffff}),std({transparent:true}),new THREE.MeshBasicMaterial()])assert.equal(acceptsRelief(m),false);
});
test('relief patches each shared material once and keeps valid shader anchors',()=>{
  const relief=createRelief(),m=new THREE.MeshStandardMaterial(),g=new THREE.Group();g.add(new THREE.Mesh(new THREE.BoxGeometry(),m),new THREE.Mesh(new THREE.BoxGeometry(),m));relief.apply(g);const hook=m.onBeforeCompile;relief.apply(g);assert.equal(m.onBeforeCompile,hook);
  const shader={uniforms:{},vertexShader:THREE.ShaderLib.standard.vertexShader,fragmentShader:THREE.ShaderLib.standard.fragmentShader};m.onBeforeCompile(shader);
  for(const text of ['vReliefPosition=position','reliefGradient','normalMatrix*reliefGradient'])assert.ok((shader.vertexShader+shader.fragmentShader).includes(text));relief.dispose();
});
function rendererDouble(){const calls=[];let target=null;return {calls,getDrawingBufferSize:v=>v.set(640,360),setRenderTarget(t){target=t;},render(scene){calls.push({scene,target});if(this.fail)throw new Error('lost');},get target(){return target;}};}
test('post effects are bounded, optional, end on the screen and release on failure',()=>{
  assert.ok(MAX_VIGNETTE<=.2);const r=rendererDouble(),fx=createPostFx(r),scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera();
  assert.equal(fx.active,false,'Direct render by default');fx.set({intensity:1,quality:'low'});assert.equal(fx.active,false);fx.set({intensity:NaN,quality:'high'});assert.equal(fx.active,false);
  fx.set({intensity:9});assert.equal(fx.active,true);fx.render(scene,camera);assert.equal(r.calls[0].scene,scene);assert.equal(r.calls.at(-1).target,null);const high=r.calls.length;
  r.calls.length=0;fx.set({quality:'medium'});fx.render(scene,camera);assert.ok(r.calls.length<high,'Ambient occlusion only in high quality');
  r.fail=true;assert.throws(()=>fx.render(scene,camera));assert.equal(r.target,null);fx.dispose();fx.dispose();
});
test('far detail keeps the silhouette, pose and badge, and returns to the same meshes',()=>{
  const m=createInspector({id:'x',name:'X',slot:2},{nameplate:false}),count=()=>{let n=0;m.root.traverse(o=>{if(o.isMesh)n+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;});return n;},box=()=>{m.root.updateMatrixWorld(true);return new THREE.Box3().setFromObject(m.root,true);};
  const near=count(),b=box(),first=[];m.root.traverse(o=>first.push(o.geometry));m.setFarDetail(true);const far=count(),f=box();
  assert.ok(far<near*.45,`${far}/${near}`);for(const k of ['x','y','z']){assert.ok(Math.abs(b.min[k]-f.min[k])<.012);assert.ok(Math.abs(b.max[k]-f.max[k])<.012);}
  m.setFarDetail(false);const again=[];m.root.traverse(o=>again.push(o.geometry));assert.deepEqual(again.map(g=>g?.uuid),first.map(g=>g?.uuid));m.dispose();
});
test('every outfit keeps the size and the badge; only colours and a flat band differ',()=>{
  const size=o=>{const m=createInspector({id:'x',name:'X',slot:1,outfit:o},{nameplate:false});m.root.updateMatrixWorld(true);const s=new THREE.Box3().setFromObject(m.root,true).getSize(new THREE.Vector3());m.dispose();return s;},base=size(0);
  assert.equal(OUTFITS.length,6);for(let i=1;i<6;i++)assert.ok(size(i).distanceTo(base)<.015);assert.ok(size(99).distanceTo(base)<1e-9);
  const luminance=c=>{const v=new THREE.Color(c);return .2126*v.r+.7152*v.g+.0722*v.b;};for(const o of OUTFITS.slice(1))assert.ok(luminance(o.trim)>luminance(o.cloth)*2,'Trim stays readable on the cloth');
});
test('presence figure is one bounded model, faces the eye and disappears with its state',()=>{
  const m=createPresenceModel();let n=0;m.root.traverse(o=>{if(o.isMesh){n+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;for(const v of o.geometry.attributes.position.array)assert.ok(Number.isFinite(v));}});assert.ok(n<12000);
  m.set({phase:'active',x:0,z:-5,progress:0,watched:false,contact:false});m.update(.016,1,{x:0,z:5});assert.equal(m.root.visible,true);assert.ok(Math.abs(Math.abs(m.root.rotation.y)-Math.PI)<1e-6);
  m.set(null);m.update(.016,1,{x:0,z:5});assert.equal(m.root.visible,false);m.dispose();
});
test('score notes stay in range, change with the mood and stop on request',()=>{
  assert.equal(Math.round(frequency(69)),440);for(const mood of ['menu','won','lost'])for(let i=-1;i<9;i++)for(const n of barNotes(mood,i)){assert.ok(frequency(n.midi)>45&&frequency(n.midi)<900);assert.ok(n.gain<=.2&&n.length<=11);}
  assert.notDeepEqual(barNotes('won',0),barNotes('lost',0));
  const param=()=>({value:0,setTargetAtTime(v){this.value=v;},setValueAtTime(){},linearRampToValueAtTime(){}}),live=[],node=()=>({gain:param(),frequency:param(),detune:param(),delayTime:param(),connect(){},disconnect(){}});
  const context={currentTime:0,state:'running',createGain:node,createBiquadFilter:node,createDelay:node,createOscillator(){const o={...node(),start(){live.push(o);},stop(){o.stopped=true;}};return o;}};
  const score=new Score(context,{});score.setVolume(.5);assert.equal(live.length,0,'Silent until a mood is chosen');score.play('menu');assert.ok(live.length>0);score.play(null);assert.ok(live.every(o=>o.stopped));score.dispose();
});
test('new settings have safe defaults, bounds and an unchanged legacy key map',()=>{
  const d=A.normalizePreferences(null);assert.deepEqual([d.uiScale,d.highContrast,d.effectIntensity,d.comfortAudio],[1,false,1,false]);assert.deepEqual(d.padBindings,A.DEFAULT_PAD);
  const p=A.normalizePreferences({uiScale:9,effectIntensity:-1,musicVolume:'1',narrationVolume:NaN,highContrast:1});assert.deepEqual([p.uiScale,p.effectIntensity,p.musicVolume,p.narrationVolume,p.highContrast],[1.4,0,.5,.6,false]);
  const {photo,...old}={...A.DEFAULT_BINDINGS,torch:'KeyC'};const kept=A.sanitizeBindings(old);assert.equal(kept.torch,'KeyC');assert.equal(kept.photo,'KeyX');assert.equal(new Set(Object.values(kept)).size,A.BINDING_ACTIONS.length);
});
test('controller remap refuses conflicts and repairs damaged maps',()=>{
  const taken=A.assignPad({...A.DEFAULT_PAD},'vote',0);assert.match(taken.error,/Inspecter/);assert.equal(taken.pad.vote,2);const ok=A.assignPad({...A.DEFAULT_PAD},'vote',7);assert.equal(ok.error,'');assert.equal(A.sanitizePad(ok.pad).vote,7);
  for(const bad of [{vote:0},{vote:16},{vote:'2'},{vote:1.5}])assert.deepEqual(A.sanitizePad(bad),{...A.DEFAULT_PAD});assert.match(A.assignPad({...A.DEFAULT_PAD},'vote',40).error,/reconnu/);
});
test('team channel is complete at any distance; local channel fades and cannot fail closed',()=>{
  const at=(channel,z)=>({id:'x',connected:true,channel,pose:{x:0,z}}),me=at('team',0);assert.equal(channelGain(at('team',40),me),1);assert.equal(channelGain(at('near',1.5),me),1);
  const mid=channelGain(at('near',5),me);assert.ok(mid>.2&&mid<.7);assert.equal(channelGain(at('near',12),me),0);assert.equal(channelGain({id:'x',connected:true,channel:'near'},me),1);assert.equal(channelGain(undefined,me),1);
});
test('final hall walk stays between table and lamps, and each lamp has a facing place',()=>{
  for(const [x,z] of [[0,0],[9,9],[-1,.2],[NaN,1]]){const p=clampWalk(x,z),r=Math.hypot(p.x,p.z);assert.ok(r>=1.749&&r<=2.851);}
  for(let i=0;i<9;i++){const e=facingWitness(i),c=clampWalk(e.x,e.z);assert.ok(Math.hypot(c.x-e.x,c.z-e.z)<1e-9);assert.equal(witnessInView(e),i);}
});
const {headingOf,pathOf,headGeometry,LEG,ANKLE,walkPose,strideRate,helmetRim,EYE,handGeometry,HAND_POSES}=await load('inspector-anatomy');
const world=(o,...p)=>o.localToWorld(new THREE.Vector3(...p));
test('knees and elbows only bend the human way, at every speed',()=>{
  const m=createInspector({id:'x',name:'X',slot:0},{nameplate:false});
  for(const speed of [0,.4,1.2,2.3,3.65])for(let i=0;i<48;i++){m.animate({time:10,speed,phase:i/48*Math.PI*2});for(const k of m.knees)assert.ok(k.rotation.x<=0&&k.rotation.x>-2.1);for(const e of m.elbows)assert.ok(e.rotation.x>=0&&e.rotation.x<2);}
  m.dispose();
});
test('a planted foot stays on the floor and does not skate',()=>{
  for(const speed of [.8,1.6,2.3,3.65]){
    const dt=1/240,seen=[];let phase=0,travel=0;
    for(let i=0;i<600;i++){phase+=strideRate(speed)*dt;travel+=speed*dt;const {drop,legs}=walkPose(speed,phase),l=legs[0],a=l.hip,b=l.hip+l.knee;
      const f=Math.sin(a)*LEG.thigh+Math.sin(b)*LEG.shin,y=LEG.hip-drop-Math.cos(a)*LEG.thigh-Math.cos(b)*LEG.shin,pitch=l.hip+l.knee+l.ankle;assert.ok(y>ANKLE-.03,`${speed} ${y}`);
      if(Math.abs(pitch)<.02&&y<ANKLE+.006)seen.push(f+travel);else if(seen.length){assert.ok(Math.max(...seen)-Math.min(...seen)<.012,`${speed}: ${Math.max(...seen)-Math.min(...seen)}`);seen.length=0;}
    }
  }
  const m=createInspector({id:'x',name:'X',slot:0},{nameplate:false});m.animate({time:1,speed:0});m.contactShadow.visible=false;const low=new THREE.Box3().setFromObject(m.knees[0],true).min.y;assert.ok(low>-.004&&low<.012,`sole ${low}`);m.dispose();
});
test('the eyes are no longer covered by the helmet and the gaze clue is visible',()=>{
  for(let a=-.5;a<=.5;a+=.1)assert.ok(helmetRim(a)>EYE.y+EYE.radius+.012);
  const m=createInspector({id:'x',name:'X',slot:0},{nameplate:false});m.animate({time:1,speed:0});m.root.updateMatrixWorld(true);
  for(const eye of m.eyes){const from=world(eye,0,-.02,-1.5),hits=new THREE.Raycaster(from,world(eye,0,0,0).sub(from).normalize()).intersectObject(m.root,true).filter(h=>!h.object.material.transparent&&h.object.material.opacity===1);assert.equal(hits[0].object.parent,eye,'First opaque surface is the eye itself');}
  const before=m.eyes[0].rotation.y;m.animate({time:1.02,speed:0,visorTarget:new THREE.Vector3(2,1.6,-1.5)});assert.ok(Math.abs(m.eyes[0].rotation.y-before)>.3);
  m.animate({time:2,speed:0,mannequin:true});assert.equal(m.face.visible,false);assert.equal(m.root.getObjectByName('Tête sans visage').visible,true);m.animate({time:3,speed:0});assert.equal(m.root.getObjectByName('Tête sans visage').visible,false);m.dispose();
});
test('one glove mesh holds every pose; the hand with the talkie is the one that closes',()=>{
  for(const fine of [true,false]){const g=handGeometry(1,fine);assert.equal(g.morphAttributes.position.length,HAND_POSES.length-1);for(const a of [...g.morphAttributes.position,...g.morphAttributes.normal]){assert.equal(a.count,g.attributes.position.count);assert.ok(a.array.every(Number.isFinite));}}
  const m=createInspector({id:'x',name:'X',slot:0},{nameplate:false}),grip=()=>m.gloves.map(g=>+(g.morphTargetInfluences[0]+g.morphTargetInfluences[1]).toFixed(6));
  m.animate({time:1,speed:0});assert.deepEqual(grip(),[0,1]);m.animate({time:2,speed:0,handsSwap:true});assert.deepEqual(grip(),[1,0]);m.animate({time:3,speed:0,independent:true});assert.deepEqual(grip(),[0,0]);
  m.setFarDetail(true);m.animate({time:4,speed:0,talking:true});assert.deepEqual(m.gloves[1].morphTargetInfluences,[0,1]);m.dispose();
});
test('raising the talkie is eased while running and exact after a jump; a mirror body keeps the same step',()=>{
  const m=createInspector({id:'x',name:'X',slot:0},{nameplate:false}),height=()=>world(m.radio,0,0,0).y;m.animate({time:1,speed:0});const low=height();m.animate({time:1.016,speed:0,talking:true});const first=height();
  for(let i=2;i<30;i++)m.animate({time:1+i*.016,speed:0,talking:true});const top=height();assert.ok(first-low<.1&&top-low>.6);m.animate({time:9,speed:0});assert.ok(Math.abs(height()-low)<.02);
  const r=createInspector({id:'x',name:'X',slot:0},{nameplate:false,reflectionOnly:true});for(let i=0;i<40;i++){const s={time:2+i*.016,speed:2.3,phase:i*.15};m.animate(s);if(i%3===0||i>30)r.animate(s);}
  assert.ok(m.hips.every((h,i)=>Math.abs(h.rotation.x-r.hips[i].rotation.x)<.02));m.dispose();r.dispose();
});

test('sideways and backwards steps follow the real path: floor, no skating, legs apart',()=>{
  const m=createInspector({id:'x',name:'X',slot:0},{nameplate:false}),yaw=.7;
  for(const speed of [.8,2.3,3.65])for(let k=-6;k<=6;k++){
    const angle=k*Math.PI/6,dx=Math.sin(angle)*Math.cos(yaw)-Math.cos(angle)*Math.sin(yaw),dz=-Math.sin(angle)*Math.sin(yaw)-Math.cos(angle)*Math.cos(yaw),heading=headingOf(dx,dz,yaw);
    assert.ok(Math.abs(Math.cos(heading)-Math.cos(angle))<1e-9&&Math.abs(Math.sin(heading)-Math.sin(angle))<1e-9);
    const dt=1/120;let phase=0,plant=null,planted=0;m.root.rotation.y=yaw;
    for(let i=0;i<260;i++){
      phase+=pathOf(heading).way*strideRate(speed)*dt;m.root.position.set(dx*speed*i*dt,0,dz*speed*i*dt);m.animate({time:50,speed,heading,phase});m.root.updateMatrixWorld(true);
      const feet=m.ankles.map(a=>a.getWorldPosition(new THREE.Vector3())),up=new THREE.Vector3(0,1,0).transformDirection(m.ankles[0].matrixWorld);
      for(const f of feet)assert.ok(f.y>ANKLE-.03,`${speed} ${k} ${f.y}`);
      assert.ok(feet[0].distanceTo(feet[1])>.095,`${speed} ${k} feet ${feet[0].distanceTo(feet[1])}`);
      if(up.y>.9998&&feet[0].y<ANKLE+.006){plant??=feet[0].clone();planted++;assert.ok(Math.hypot(feet[0].x-plant.x,feet[0].z-plant.z)<.014,`${speed} ${k} skates ${Math.hypot(feet[0].x-plant.x,feet[0].z-plant.z)}`);}else plant=null;
    }
    assert.ok(planted>8,`${speed} ${k} never planted`);
  }
  m.animate({time:90,speed:0});assert.ok(m.hips.every(h=>h.rotation.y===0&&Math.abs(h.rotation.z)<1e-9));m.dispose();
});
test('the mouth opens only while the public transmission is on, and never on the mannequin',()=>{
  for(const fine of [true,false]){const g=headGeometry(1,fine);for(const a of [...g.morphAttributes.position,...g.morphAttributes.normal]){assert.equal(a.count,g.attributes.position.count);assert.ok(a.array.every(Number.isFinite));}
    let jaw=0,skull=0;const p=g.attributes.position,q=g.morphAttributes.position[0];for(let i=0;i<p.count;i++){const d=Math.hypot(p.getX(i)-q.getX(i),p.getY(i)-q.getY(i),p.getZ(i)-q.getZ(i));if(p.getY(i)>.06)skull=Math.max(skull,d);else jaw=Math.max(jaw,d);}assert.ok(jaw>.008&&jaw<.026,`${jaw}`);assert.ok(skull<1e-4,`${skull}`);g.dispose();}
  const m=createInspector({id:'x',name:'X',slot:0},{nameplate:false}),open=()=>m.sculpt.morphTargetInfluences[0],seen=new Set();
  m.animate({time:1,speed:0});assert.equal(open(),0);for(let i=1;i<90;i++){m.animate({time:1+i/60,speed:0,talking:true});assert.ok(open()>=0&&open()<=1.11);seen.add(open().toFixed(1));}assert.ok(seen.size>4);
  for(let i=1;i<20;i++)m.animate({time:2.5+i/60,speed:0});assert.equal(open(),0);m.animate({time:9,speed:0,talking:true,mannequin:true});assert.equal(open(),0);m.dispose();
});
test('teammates walk around the final table, never through it, and release their bodies',()=>{
  const room=buildDossierRoom(),bodies=()=>{const out=[];room.scene.children.forEach(o=>{if(o.userData.inspector)out.push(o);});return out;},member=(i,extra={})=>({id:'b',name:'Beta',slot:1,outfit:0,talking:false,at:facingWitness(i),...extra});
  const real=performance.now;let now=1000;performance.now=()=>now;const eye={x:0,z:2.6,yaw:0,pitch:0};
  try{
    room.crew([member(0)]);room.walk(eye,1.6);const [b]=bodies();assert.ok(b);const first=b.position.clone();room.crew([member(4)]);
    for(let i=0;i<300;i++){now+=16;room.walk(eye,1.6);const r=Math.hypot(b.position.x,b.position.z);assert.ok(r>1.74&&r<2.86,`${r}`);}
    const goal=facingWitness(4);assert.ok(b.position.distanceTo(first)>2&&Math.hypot(b.position.x-goal.x,b.position.z-goal.z)<.02);
    room.crew([member(4,{at:{x:0,z:2.6,yaw:0,pitch:0}})]);for(let i=0;i<400;i++){now+=16;room.walk(eye,1.6);}assert.equal(b.visible,false,'Nobody stands inside the view');
    room.crew([member(4,{outfit:2})]);assert.equal(bodies().length,1);assert.notEqual(bodies()[0],b);room.crew([]);assert.equal(bodies().length,0);room.crew([member(1)]);
  }finally{performance.now=real;}
  room.dispose();room.dispose();assert.equal(room.scene.children.length,0);
});
