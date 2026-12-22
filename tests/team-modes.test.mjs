/** Optional team rules on the real domain sources: double case, active presence, photo, channels, outfits. */
import test from 'node:test';import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';import {pathToFileURL} from 'node:url';import {stripTypeScriptTypes} from 'node:module';
const dir=await mkdtemp(join(tmpdir(),'p9-modes-'));
for(const name of ['levels','catalog','rules','presence','session','narration','profile'])await writeFile(join(dir,name+'.mjs'),stripTypeScriptTypes(await readFile(new URL(`../src/game/${name}.ts`,import.meta.url),'utf8')).replace(/from '(\.\/[^']+)'/g,"from '$1.mjs'"));
const load=n=>import(pathToFileURL(join(dir,n+'.mjs')));
const {ANOMALIES,ANOMALY_BY_ID}=await load('catalog'),{createRun,advanceRun,evaluateRun,getPersonalView,migrateRun,compatibleCases,readRules}=await load('rules');
const {PRESENCE,createPresence,advancePresence,publicPresence,presenceFor,watches}=await load('presence'),{createRoom,joinRoom,makePlayer,actRoom,projectRoom,PHOTO_LIMIT,HALL_TIMEOUT,cleanHall}=await load('session');
const {emptyProfile,readProfile,recordVerdict,unlockedOutfits,unlockedFragments,OUTFIT_RULES,MAX_CASES}=await load('profile'),{FRAGMENTS,buildingLine,WITNESS_LINES}=await load('narration');
test.after(()=>rm(dir,{recursive:true,force:true}));

const deal=(seed,rules,players=2,n=30)=>{const out=[];let run=createRun({seed,players,mode:'single',levelId:'hotel',difficulty:'relaxed',rules});for(let i=0;i<n;i++){run=advanceRun(run);out.push(run);run={...evaluateRun(run,!run.currentAnomalyId),streak:0,phase:'reveal'};}return out;};
test('unknown or truthy-looking options never switch a rule on',()=>{
  for(const bad of [null,[],'duo',{duo:1},{duo:'true'},{other:true}])assert.equal(readRules(bad),undefined);
  assert.deepEqual(readRules({duo:true,photos:false,x:true}),{duo:true});assert.equal('rules' in createRun({seed:'a'}),false);
});
test('double case keeps the original deal, normal passages and separate witnesses',()=>{
  let doubles=0,abnormal=0,normal=0;
  for(const players of [2,3,4])for(const seed of ['a','b','c','d']){
    const plain=deal(seed,undefined,players,14),duo=deal(seed,{duo:true},players,14);
    assert.equal(plain[0].currentAnomalyId,duo[0].currentAnomalyId,'First case is independent from the option');
    for(const run of duo){
      if(!run.currentAnomalyId){normal++;assert.equal(run.second,null);continue;}abnormal++;
      if(!run.second)continue;doubles++;
      assert.ok(compatibleCases(run.currentAnomalyId,run.second.anomalyId));assert.equal(run.second.observerSlots.length,1);
      assert.ok(!run.observerSlots.includes(run.second.observerSlots[0]));assert.notEqual(ANOMALY_BY_ID[run.currentAnomalyId].target,ANOMALY_BY_ID[run.second.anomalyId].target);
      assert.ok(ANOMALY_BY_ID[run.second.anomalyId].levels.includes('hotel'));
      for(let slot=0;slot<players;slot++)assert.ok(getPersonalView(run,slot).effects.length<=1,'Nobody carries both clues');
      const done=evaluateRun(run,true);assert.equal(done.lastResult.correct,true);assert.equal(done.lastResult.second.anomalyId,run.second.anomalyId);assert.equal(evaluateRun(run,false).lastResult.correct,false);
    }
  }
  assert.ok(normal>20);assert.ok(doubles>abnormal*.2&&doubles<abnormal*.8,`${doubles}/${abnormal}`);
});
test('blackout, fog and whole-room effects are never combined',()=>{
  for(const id of ['blackout','red_light','corridor_fog','vent_whisper']){assert.ok(ANOMALY_BY_ID[id],id);for(const other of ANOMALIES)assert.equal(compatibleCases(id,other.id)||compatibleCases(other.id,id),false);}
});
test('a save keeps the options and a valid second case; a damaged one drops it',()=>{
  const run=['a','b','c','d'].flatMap(s=>deal(s,{duo:true})).find(r=>r.second);
  const copy=migrateRun(JSON.parse(JSON.stringify(run)));assert.deepEqual(copy.second,run.second);assert.deepEqual(copy.rules,{duo:true});
  assert.equal(migrateRun({...run,second:{anomalyId:'constructor',observerSlots:[1]}}).second,undefined);assert.equal(migrateRun({...run,rules:undefined}).second,undefined);
  const revealed=migrateRun(JSON.parse(JSON.stringify(evaluateRun(run,true))));assert.equal(revealed.lastResult.second.title,ANOMALY_BY_ID[run.second.anomalyId].title);
});

const eye=(x,z,yaw=0)=>({x,z,yaw});
function live(state,seconds,watchers,step=250){for(let t=0;t<seconds*1000;t+=step)state=advancePresence(state,state.at+step,watchers);return state;}
test('presence announces itself, advances unseen, stops watched and leaves after a counted gaze',()=>{
  let s=createPresence(0,0);assert.equal(publicPresence(s,[]),null);
  s=live(s,9.5,[eye(0,9,Math.PI)]);assert.equal(publicPresence(s,[]).phase,'warning');assert.equal(s.z,PRESENCE.startZ);
  s=live(s,6,[eye(0,9,Math.PI)]);assert.equal(s.phase,'active');const z=s.z;s=live(s,5,[eye(0,9,Math.PI)]);assert.ok(s.z>z+2.5&&s.z<z+4);
  const held=s.z;assert.equal(watches(eye(0,9,0),s.x,s.z),true);s=live(s,5,[eye(0,9,0),eye(1,9,Math.PI)]);assert.equal(s.z,held,'One watcher is enough');
  const view=publicPresence(s,[eye(0,9,0)]);assert.equal(view.watched,true);assert.ok(view.progress>.35&&view.progress<.5);
  s=live(s,2,[eye(0,9,Math.PI)]);assert.ok(s.held>4500,'The counter is cumulative');s=live(s,10,[eye(0,9,0)]);assert.equal(s.phase,'gone');assert.equal(s.contact,false);
});
test('contact is reached only by walking and happens once; pause and late packets are bounded',()=>{
  let s=live(createPresence(0,0),16,[eye(0,9,Math.PI)]);const paused=advancePresence(s,s.at+60_000,[eye(0,9,Math.PI)],false);assert.equal(paused.z,s.z);
  const jump=advancePresence(s,s.at+3_600_000,[eye(0,9,Math.PI)]);assert.ok(jump.z-s.z<=PRESENCE.speed*PRESENCE.maxStep/1000+1e-9);assert.equal(advancePresence(s,NaN,[eye(0,9)]).z,s.z);
  s=live(s,60,[eye(0,9,Math.PI)]);assert.equal(s.phase,'gone');assert.equal(s.contact,true);assert.deepEqual({...live(s,5,[eye(0,9,Math.PI)]),at:0},{...s,at:0});
});

const secret=i=>`${i}`.repeat(32),ids=['a','b','c'];
function team(rules,seed='team-modes',n=2){let r=createRoom('MODE09',makePlayer('a','Alpha',secret(1),0,1000),'relaxed',seed,1000,{mode:'single',levelId:'hotel',rules});for(let i=1;i<n;i++)r=joinRoom(r,makePlayer(ids[i],['Alpha','Beta','Gamma'][i],secret(i+1),i,1000),1000);return r;}
const begin=(r,now)=>{r=actRoom(r,'a','start',{decisionEpoch:r.decisionEpoch},now);return actRoom(r,'a','next',{decisionEpoch:r.decisionEpoch},now+10);};
function until(rules,test,n=2){for(let i=0;i<200;i++){const r=begin(team(rules,'seek-'+i,n),2000);if(test(r))return r;}assert.fail('No matching deal');}
const poses=(r,now,yaw,n=2)=>{for(const id of ids.slice(0,n))r=actRoom(r,id,'pose',{pose:{x:0,y:1.65,z:9,yaw,pitch:0}},now);return r;};
test('server moves one public figure and a contact resets places and votes without an error',()=>{
  let r=until({presence:true},r=>r.presence),now=3000;r=actRoom(r,'a','vote',{vote:true,decisionEpoch:r.decisionEpoch},now);
  assert.equal(projectRoom(r,'a',now).presence,null,'Nothing leaks before the warning');
  for(let i=0;i<160&&!r.presence.contact;i++){now+=500;r=poses(r,now,Math.PI);const a=projectRoom(r,'a',now),b=projectRoom(r,'b',now);assert.deepEqual(a.presence,b.presence);if(a.presence)assert.deepEqual(Object.keys(a.presence).sort(),['contact','phase','progress','watched','x','z']);}
  assert.equal(r.presence.contact,true);assert.equal(r.players[0].vote,null);assert.equal(r.players[1].pose.z,9);assert.equal(r.run.strikes,0);assert.equal(r.run.phase,'inspect');
  let refused='';const stale=actRoom(r,'a','vote',{vote:true,decisionEpoch:r.decisionEpoch-1},now+1,e=>{refused=e.code;});assert.equal(refused,'STALE_DECISION_CONTEXT');assert.equal(stale.players[0].vote,null);
  const plain=begin(team(undefined),2000);assert.equal(plain.presence??null,null);assert.deepEqual(projectRoom(plain,'a',2100).rules,{});
});
test('presence chance is private and never consumes the case generator',()=>{
  let on=0;for(let i=0;i<60;i++){const run=advanceRun(createRun({seed:'p'+i,rules:{presence:true}})),plain=advanceRun(createRun({seed:'p'+i}));assert.equal(run.currentAnomalyId,plain.currentAnomalyId);if(presenceFor(run,0))on++;}
  assert.ok(on>15&&on<45);assert.equal(presenceFor(createRun({seed:'x',rules:{presence:true}}),0),null,'Never in the reference passage');
});
test('second case stays private in the room, then names its own witness',()=>{
  let r=until({duo:true},r=>r.run.second,3);const text=JSON.stringify(projectRoom(r,'a',2100));assert.ok(!text.includes('observerSlots')&&!text.includes('"second"'));
  for(const p of r.players){const own=[r.run.observerSlots.includes(p.slot)?r.run.currentAnomalyId:null,r.run.second.observerSlots.includes(p.slot)?r.run.second.anomalyId:null].filter(Boolean);for(const id of [r.run.currentAnomalyId,r.run.second.anomalyId])if(!own.includes(id))assert.ok(!JSON.stringify(projectRoom(r,p.id,2100).view).includes(id));}
  const gone=r.players.find(p=>r.run.second.observerSlots.includes(p.slot));let after=actRoom(r,gone.id,'leave',{},2200);
  if(after.run.second){assert.equal(after.run.observerSlots.some(s=>after.run.second.observerSlots.includes(s)),false);assert.ok(after.players.some(p=>!p.left&&after.run.second.observerSlots.includes(p.slot)));}
  for(const p of r.players)r=actRoom(r,p.id,'vote',{vote:true,decisionEpoch:r.decisionEpoch},2300);
  const reveal=projectRoom(r,'a',2400).reveal;assert.equal(reveal.correct,true);assert.equal(reveal.second.observerNames.length,1);assert.ok(!reveal.observerNames.includes(reveal.second.observerNames[0]));
});
test('a photo is accepted after the verdict only, bounded, and served only on request',()=>{
  const data='data:image/jpeg;base64,/9j/'+'A'.repeat(400),shot=(r,extra={})=>({data,landmark:'<b>Horloge</b>',at:1e15,loop:r.run.loop,...extra});
  let r=begin(team({photos:true}),2000);assert.throws(()=>actRoom(r,'a','photo',shot(r),2100),e=>e.status===409);
  for(const id of ['a','b'])r=actRoom(r,id,'vote',{vote:true,decisionEpoch:r.decisionEpoch},2200);
  for(const bad of [{data:'data:image/svg+xml;base64,PHN2Zz4='},{data:data+'"'},{data:'data:image/jpeg;base64,/9j/'+'A'.repeat(PHOTO_LIMIT)},{loop:0},{landmark:3},{at:NaN}])assert.throws(()=>actRoom(r,'a','photo',shot(r,bad),2300));
  r=actRoom(r,'a','photo',shot(r),2300);const plain=projectRoom(r,'b',2400);assert.equal(plain.photos,undefined);assert.ok(!JSON.stringify(plain).includes('base64'));assert.equal(plain.players[0].hasPhoto,true);
  const [photo]=projectRoom(r,'b',2400,{photos:true}).photos;assert.equal(photo.data,data);assert.equal(photo.landmark,'bHorloge/b');assert.equal(photo.at,2300);
  r=actRoom(r,'a','next',{decisionEpoch:r.decisionEpoch},2500);assert.equal(r.players[0].photo,null);
  assert.throws(()=>{let q=begin(team(undefined),2000);for(const id of ['a','b'])q=actRoom(q,id,'vote',{vote:true,decisionEpoch:q.decisionEpoch},2200);actRoom(q,'a','photo',shot(q),2300);},e=>e.status===409);
});
test('channels need the team option; an outfit is a bounded colour number',()=>{
  let r=team({channels:true});r=actRoom(r,'b','channel',{channel:'near'},1100);assert.equal(projectRoom(r,'a',1200).players[1].channel,'near');assert.throws(()=>actRoom(r,'b','channel',{channel:'secret'},1100));
  assert.throws(()=>actRoom(team(undefined),'b','channel',{channel:'near'},1100),e=>e.status===409);
  r=actRoom(r,'a','outfit',{outfit:5},1100);assert.equal(projectRoom(r,'b',1200).players[0].outfit,5);for(const outfit of [-1,6,1.5,'2'])assert.throws(()=>actRoom(r,'a','outfit',{outfit},1100));
});

const verdict=(n,extra={})=>({key:'k'+n,levelId:'metro',correct:true,titles:['Titre'],mode:'single',team:2,loop:n,errors:0,phase:'reveal',at:n,...extra});
test('service record counts one verdict once and unlocks cosmetics and texts only',()=>{
  let p=emptyProfile();assert.deepEqual(unlockedOutfits(p),[0]);p=recordVerdict(p,verdict(1));assert.equal(recordVerdict(p,verdict(1)),p);
  p=recordVerdict(recordVerdict(p,verdict(2)),verdict(3));assert.deepEqual(unlockedOutfits(p),[0,1,2]);assert.deepEqual(unlockedFragments(p).map(f=>f.id),['T9-11']);
  p=recordVerdict(p,verdict(4,{phase:'won'}));assert.equal(p.cases.length,1);assert.equal(p.cases[0].titles.length,4);assert.deepEqual(p.current,[]);
  for(let i=5;i<60;i++)p=recordVerdict(p,verdict(i,{phase:'lost',correct:false}));assert.equal(p.cases.length,MAX_CASES);assert.equal(p.validated.metro,4);
  assert.deepEqual(readProfile(JSON.stringify(p)),p);assert.doesNotMatch(JSON.stringify(p),/seed|token|"name"/);
});
test('damaged record never unlocks a reward',()=>{
  for(const raw of [null,'','{','{"format":"x","validated":{"metro":99}}',JSON.stringify({format:'parallaxe-profile-v1',validated:{metro:-4,hotel:'9'},outfit:4,cases:'x'})]){const p=readProfile(raw);assert.equal(p.outfit,0);assert.deepEqual(unlockedOutfits(p),[0]);assert.deepEqual(p.cases,[]);}
});
test('texts are complete, short and shared: two fragments per place, nine lamps, one building line',()=>{
  assert.equal(OUTFIT_RULES.length,6);assert.equal(WITNESS_LINES.length,9);assert.equal(new Set(FRAGMENTS.map(f=>f.id)).size,12);
  for(const id of ['hotel','metro','clinic','cabin','observatory','archives']){assert.deepEqual(FRAGMENTS.filter(f=>f.levelId===id).map(f=>f.after),[3,6]);for(const m of ['reference','correct','incorrect','won','lost'])for(const loop of [0,7,-3,NaN])assert.ok(buildingLine(id,m,loop).length>10);}
  for(const f of FRAGMENTS)assert.ok(f.text.length<260);
});

test('the final hall opens after a won crossing only, is shared, clamped, expires and is left at once',()=>{
  const room=()=>{let r=createRoom('ABC234',makePlayer('a','Ana','h1',0,0),'standard','hall',0,{mode:'campaign'});r=joinRoom(r,makePlayer('b','Bo','h2',1,0));return actRoom(r,'a','start',{decisionEpoch:r.decisionEpoch},10);},at={x:0,z:9,yaw:1,pitch:-3};
  let r=room();assert.throws(()=>actRoom(r,'a','hall',{hall:at,read:[]},20),/traversée/);
  const won={...r,run:{...r.run,phase:'won'}};assert.throws(()=>actRoom({...won,run:{...won.run,mode:'single'}},'a','hall',{hall:at,read:[]},20),/traversée/);
  for(const bad of [{hall:{...at,x:NaN},read:[]},{hall:at,read:[9]},{hall:at,read:'x'},{hall:at,read:Array(10).fill(0)},{hall:'x',read:[]},{read:[]}])assert.throws(()=>actRoom(won,'a','hall',bad,20));
  r=actRoom(won,'a','hall',{hall:at,read:[4,1]},20);r=actRoom(r,'b','hall',{hall:{x:-2,z:0,yaw:0,pitch:0},read:[1,7]},30);
  const seen=projectRoom(r,'b',40);assert.deepEqual(seen.hallRead,[1,4,7]);{const {z,...rest}=seen.players[0].hall;assert.ok(Math.abs(z-2.85)<1e-9);assert.deepEqual(rest,{x:0,yaw:1,pitch:-1});}assert.deepEqual(seen.players[0].pose,won.players[0].pose,'The building position is untouched');
  assert.equal(projectRoom(r,'b',20+HALL_TIMEOUT).players[0].hall,null,'A silent visitor fades');
  assert.equal(projectRoom(actRoom(r,'a','hall',{hall:null},50),'b',51).players[0].hall,null);assert.equal(projectRoom({...r,run:{...r.run,phase:'reveal'}},'b',40).players[0].hall,null);
  assert.doesNotMatch(JSON.stringify(seen),/tokenHash|"at":20/);
});
