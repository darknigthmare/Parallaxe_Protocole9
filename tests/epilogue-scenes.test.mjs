import assert from 'node:assert/strict';import {after,test} from 'node:test';import {registerHooks} from 'node:module';import * as THREE from 'three';
// Local TypeScript modules import each other without an extension.
registerHooks({resolve:(specifier,context,next)=>next(/^\.\/[\w-]+$/.test(specifier)&&context.parentURL?.includes('/src/game/')?specifier+'.ts':specifier,context)});
const {buildDossierRoom,buildWitnessCabin}=await import('../src/game/epilogue-scenes.ts'),{availableEpilogues,missionDebrief}=await import('../src/game/mission-records.ts');
const old=globalThis.document;globalThis.document={createElement(){return {width:0,height:0,getContext:()=>new Proxy({},{get:(t,k)=>t[k]??(()=>{}),set:(t,k,v)=>(t[k]=v,true)})};}};after(()=>{globalThis.document=old;});
const won={phase:'won',mode:'campaign',levelId:'clinic',stage:2,streak:9,correctTotal:9,strikes:0,loop:9},ends=(patch={},notes=[],team=[])=>{const input={...won,...patch};return availableEpilogues(missionDebrief(input),input.mode,notes,team);};
const inside=(camera,o)=>{const p=o.getWorldPosition(new THREE.Vector3()).project(camera);return Math.abs(p.x)<1&&Math.abs(p.y)<1&&Math.abs(p.z)<1;};

test('three endings use stated public results and can be reached together',()=>{
 const notes=['SC-01','T9-01','AB-01'],pair=[{connected:true},{connected:true}];
 assert.deepEqual(ends(),['concordance']);assert.deepEqual(ends({strikes:2},notes),['dossier']);assert.deepEqual(ends({strikes:1},notes.slice(1)),[]);
 assert.deepEqual(ends({strikes:1},[],pair),['witness']);assert.deepEqual(ends({strikes:1},[],[{connected:true},{connected:false}]),[]);assert.deepEqual(ends({strikes:1},[],[{connected:true}]),[]);
 assert.deepEqual(ends({},notes,pair),['concordance','dossier','witness']);
 for(const patch of [{phase:'lost',strikes:3},{mode:'single'},{phase:'inspect'}])assert.deepEqual(ends(patch,notes,pair),[]);
});
test('dossier: same three references in the same order, nine witnesses which never go out',()=>{
 const room=buildDossierRoom();
 for(const code of ['SC-01','T9-01','AB-01']){const a=room.scene.getObjectByName('Copie actuelle '+code),b=room.scene.getObjectByName('Équipe précédente '+code);assert.equal(a.userData.lines[0],b.userData.lines[0]);assert.equal(a.position.z,b.position.z);}
 assert.deepEqual(room.pages.filter((_,i)=>i%2).map(p=>p.userData.lines[1]),['A. MOREL','E. VIAL','N. ROCHER']);
 let before=room.witnesses.map(()=>0);for(let t=0;t<=1;t+=.005){room.pose(t,1.6);const now=room.witnesses.map(m=>m.emissiveIntensity);now.forEach((v,i)=>assert.ok(v>=before[i]-1e-9));before=now;}
 assert.equal(before.filter(v=>v>2).length,9);
 for(const aspect of [16/9,9/16]){room.pose(.5,aspect);for(const p of room.pages)assert.ok(inside(room.camera,p),'page outside '+aspect);}
 room.dispose();
});
test('cabin: objects carry only public call signs, all framed, control characters removed',()=>{
 const room=buildWitnessCabin(['Alpha','Bra\u202evo','']);assert.deepEqual(room.labels.map(l=>l.userData.lines[1]),['Alpha','Bra vo','INSPECTEUR','NON ATTRIBUÉE']);
 for(const aspect of [16/9,9/16])for(const t of [.34,.5,.66]){room.pose(t,aspect);for(const l of room.labels)assert.ok(inside(room.camera,l),['label',aspect,t].join(' '));}
 room.dispose();
});
for(const [name,build]of [['dossier',buildDossierRoom],['cabin',()=>buildWitnessCabin(['A','B'])]])test(name+' releases every resource once',()=>{
 const room=build(),set=new Set();room.scene.traverse(o=>{if(o.geometry)set.add(o.geometry);for(const m of o.material?[o.material].flat():[]){set.add(m);if(m.map)set.add(m.map);if(m.uniforms?.uNoise)set.add(m.uniforms.uNoise.value);if(m.uniforms?.uRelief)set.add(m.uniforms.uRelief.value);}});
 const n=new Map();set.forEach(r=>r.addEventListener('dispose',()=>n.set(r,(n.get(r)??0)+1)));room.dispose();room.dispose();for(const r of set)assert.equal(n.get(r),1,r.type);
});
