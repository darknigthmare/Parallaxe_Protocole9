/** Public weather, wave mirror, exterior geometry and archive depot. Shader pixels are checked by the browser suites. */
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {pathToFileURL} from 'node:url';
import ts from 'typescript';import * as THREE from 'three';
const dir=await mkdtemp(join(tmpdir(),'p9-weather-')),oldDocument=globalThis.document;
globalThis.document={createElement(){const c={width:0,height:0};c.getContext=()=>new Proxy({fillText(text){(c.text??=[]).push(text);}},{get:(o,k)=>o[k]??(()=>{}),set:(o,k,v)=>(o[k]=v,true)});return c;}};
for(const name of ['levels','catalog','rules','weather','weather-world','inspection-data','archives','observatory']){
 const code=ts.transpileModule(await readFile(new URL(`../src/game/${name}.ts`,import.meta.url),'utf8'),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}}).outputText;
 await writeFile(join(dir,name+'.mjs'),code.replace(/from '(\.\/[^']+)'/g,"from '$1.mjs'").replace(/from '(three[^']*)'/g,(_,s)=>`from '${import.meta.resolve(s)}'`));
}
const load=name=>import(pathToFileURL(join(dir,name+'.mjs')));
const {weatherFor,distantLightning,seaHeight}=await load('weather'),{createWeatherKit,createCoast,reliefHeight,SEA_LEVEL}=await load('weather-world');
const {createArchivesWorld}=await load('archives'),{createObservatoryWorld}=await load('observatory'),{anomaliesForLevel}=await load('catalog'),{getPersonalView,createRun,advanceRun}=await load('rules');
const reflection=(w,h)=>{const o=new THREE.Mesh(new THREE.PlaneGeometry(w,h),new THREE.MeshBasicMaterial());o.getRenderTarget=()=>({dispose(){}});return o;};
const worlds=[],archives=()=>{const w=createArchivesWorld(reflection);worlds.push(w);return w;};
test.after(async()=>{worlds.forEach(w=>w.dispose());globalThis.document=oldDocument;await rm(dir,{recursive:true,force:true});});
const seeds=Array.from({length:240},(_,i)=>'SALON'+i);

test('every inspector of a room receives the same weather; a new passage may change it',()=>{
 for(const level of ['observatory','hotel','archives'])for(const seed of seeds.slice(0,40)){
  const a=weatherFor(level,seed+':alpha',4);assert.deepEqual(weatherFor(level,seed+':beta',4),a);assert.deepEqual(weatherFor(level,seed,4),a);
 }
 assert.ok(new Set(Array.from({length:12},(_,loop)=>weatherFor('observatory','fixe',loop).kind)).size>1);
 for(const level of ['metro','clinic','cabin'])assert.equal(weatherFor(level,'x',1),null);
});
test('each kind occurs, evidence limits hold and the courtyard is always wet',()=>{
 const kinds=level=>new Set(seeds.map(s=>weatherFor(level,s,1).kind));
 assert.deepEqual([...kinds('observatory')].sort(),['broken','clear','mist','shower']);assert.deepEqual([...kinds('hotel')].sort(),['drizzle','rain','storm']);
 for(const s of seeds){const w=weatherFor('observatory',s,1);assert.ok(w.cover<=.58,'Stars stay visible');assert.ok(weatherFor('hotel',s,1).rain>.3);assert.ok(weatherFor('archives',s,1).rain>.3);}
});
test('weather does not depend on, or reveal, the hidden case',()=>{
 const byKind=new Map();
 for(const seed of seeds){
  const run=advanceRun(createRun({seed,mode:'single',levelId:'observatory'})),w=weatherFor('observatory',seed,run.loop);
  const row=byKind.get(w.kind)??[0,0];row[Number(run.currentAnomalyId!==null)]++;byKind.set(w.kind,row);
  assert.equal(JSON.stringify(getPersonalView(run,0)).includes('meteo'),false);
 }
 for(const [kind,[normal,altered]]of byKind)assert.ok(normal>5&&altered>5,kind+' must be compatible with both answers');
});
test('distant lightning is slow, spaced, bounded and removed in comfort mode',()=>{
 const storm={lightning:1,phase:0},step=1/60;let last=0,starts=[],peak=0;
 for(let t=0;t<600;t+=step){
  const v=distantLightning(storm,t,false);assert.ok(v>=0&&v<=.6);assert.ok(Math.abs(v-last)<.02,'No sudden luminance step');
  if(last===0&&v>0)starts.push(t);last=v;peak=Math.max(peak,v);assert.equal(distantLightning(storm,t,true),0);
 }
 assert.ok(peak>.2);assert.ok(starts.length>20);for(let i=1;i<starts.length;i++)assert.ok(starts[i]-starts[i-1]>=15);
});
test('waves remain below the gallery and grow with the swell',()=>{
 const range=swell=>{let lo=9,hi=-9;for(let i=0;i<4000;i++){const h=seaHeight(i*.37%40-20,-i*.73%50,i*.11,{swell,wind:.5});assert.ok(Number.isFinite(h));lo=Math.min(lo,h);hi=Math.max(hi,h);}return hi-lo;};
 assert.ok(range(.95)>range(.18)*1.8);
 for(let i=0;i<4000;i++)assert.ok(SEA_LEVEL+seaHeight(i*.13%30-15,-i*.4%20,i*.2,{swell:1,wind:1})<-.6,'Water never reaches the floor');
});
test('the coastline has land below the planet, an open horizon and one sea',()=>{
 let land=0;for(let x=-15;x<=5;x++)land=Math.max(land,reliefHeight(x,-32));assert.ok(land>1);
 for(let z=-18;z>=-45;z-=3)assert.ok(reliefHeight(45,z)<SEA_LEVEL);
 const kit=createWeatherKit(),coast=createCoast(kit,new THREE.Vector4());kit.setWeather(weatherFor('observatory','SALON1',1));kit.update(12);coast.update();
 const buoy=coast.root.getObjectByName('O9 — bouée du chenal'),y=buoy.position.y;kit.update(14);coast.update();assert.notEqual(buoy.position.y,y);
 coast.root.traverse(o=>{if(o.geometry)for(const v of o.geometry.attributes.position.array)assert.ok(Number.isFinite(v));});coast.dispose();kit.dispose();
});
test('observatory names the common weather with open shutters only, and computes nothing behind closed ones',()=>{
 const w=createObservatoryWorld(reflection);worlds.push(w);const weather=weatherFor('observatory','SALON3',1);w.setWeather(weather);
 const outside=w.root.getObjectByName('O9 — relief terrestre nocturne');assert.equal(outside.visible,false);assert.ok(!w.getReading({id:'observatory-window'}).lines.join().includes(weather.label));
 w.setOpening(1);assert.equal(outside.visible,true);assert.ok(w.getReading({id:'observatory-window'}).lines.join().includes(weather.label));
});
test('archive route, light well and collisions are clear and identical in every perception',()=>{
 const w=archives(),before=JSON.stringify(w.colliders);w.setView(new Set(['paired_stamp','blackout']),'1234',{phase:'inspect',variant:3});assert.equal(JSON.stringify(w.colliders),before);
 for(let z=11;z>=-11.8;z-=.1)assert.ok(!w.colliders.some(c=>Math.abs(c.x)<c.rx+.19&&Math.abs(z-c.z)<c.rz+.19),'Blocked at '+z);
 w.setView(new Set());w.root.updateMatrixWorld(true);
 const up=new THREE.Raycaster(new THREE.Vector3(-2.12,1,1.7),new THREE.Vector3(0,1,0),0,20),hits=up.intersectObject(w.root,true).filter(h=>h.object.isMesh&&h.object.material.visible!==false);
 assert.equal(hits[0]?.object.name,'Ciel du puits','Nothing solid between the basin and the sky');
 const down=new THREE.Raycaster(new THREE.Vector3(-2.12,3,1.7),new THREE.Vector3(0,-1,0));assert.equal(down.intersectObject(w.root,true).find(h=>h.object.isMesh&&h.object.material.visible!==false).object.name,'Bassin du puits de pluie');
 assert.equal(w.reflectors.length,2);let triangles=0;w.root.traverse(o=>{if(o.isMesh)triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;});assert.ok(triangles<150000,'triangles '+triangles);
});
test('archive date and stamp follow one shared variant; only the affected witness reads the other value',()=>{
 const w=archives(),read=id=>w.getReading({id,label:'x'}).lines.join(' ');
 for(let variant=0;variant<16;variant++){
  const view={phase:'inspect',variant};w.setView(new Set(),'0909',view);const date=read('newspaper'),stamp=read('document');
  w.setView(new Set(['paired_newspaper']),'0909',view);assert.notEqual(read('newspaper'),date);assert.equal(read('document'),stamp);
  w.setView(new Set(['paired_stamp']),'0909',view);assert.equal(read('newspaper'),date);assert.notEqual(read('document'),stamp);
 }
 w.setView(new Set(),'0909',{phase:'reference'});assert.match(read('newspaper'),/26 OCTOBRE 2026/);assert.match(read('document'),/VALIDÉ/);
 const pool=anomaliesForLevel('archives').map(a=>a.id);assert.ok(pool.includes('paired_stamp')&&pool.includes('paired_newspaper'));assert.ok(!pool.some(id=>/^(clinic|metro|cabine|observatory)_/.test(id)));
});
test('archive resources have one owner after repeated text changes',()=>{
 const w=createArchivesWorld(reflection);for(let i=0;i<12;i++)w.setView(new Set(i%2?['paired_stamp','exit_false']:[]),String(1000+i),{phase:'inspect',variant:i});
 const resources=new Set();w.root.traverse(o=>{if(o.geometry)resources.add(o.geometry);for(const m of o.material?[o.material].flat():[]){resources.add(m);if(m.map)resources.add(m.map);if(m.uniforms?.uNoise)resources.add(m.uniforms.uNoise.value);}});
 const count=new Map();resources.forEach(r=>r.addEventListener('dispose',()=>count.set(r,(count.get(r)??0)+1)));w.dispose();w.dispose();for(const r of resources)assert.equal(count.get(r),1,r.type??r.name);
});
