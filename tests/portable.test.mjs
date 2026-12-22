import {verifyHTTPJourney} from './http-journey.mjs';
import assert from 'node:assert/strict';
import {mkdtemp,cp,mkdir,rm,stat,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve,basename} from 'node:path';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {isDeepStrictEqual} from 'node:util';
import {createHash} from 'node:crypto';

// Exercise the actual compiled deliverable, isolated from all user sessions.
const packageRootIndex=process.argv.indexOf('--package-root');
const usesExtractedPackage=packageRootIndex!==-1;
if(usesExtractedPackage&&!process.argv[packageRootIndex+1])throw new Error('--package-root exige le dossier extrait');
const temporary=usesExtractedPackage?resolve(process.argv[packageRootIndex+1]):await mkdtemp(join(tmpdir(),'parallaxe-portable-'));
if(usesExtractedPackage){
  // A fresh extraction is required; never run QA against existing player sessions.
  try{await stat(join(temporary,'.parallaxe-data'));throw new Error('Utiliser une extraction neuve sans sessions existantes.');}
  catch(error){if(error.code!=='ENOENT')throw error;}
}
let reservation,child;
const fixturePaths=[];
try{
  reservation=createServer();
  await new Promise((resolve,reject)=>{reservation.once('error',reject);reservation.listen(0,'127.0.0.1',resolve);});
  const port=reservation.address().port;
  await new Promise((resolve,reject)=>reservation.close(error=>error?reject(error):resolve()));
  if(!usesExtractedPackage){
    await mkdir(join(temporary,'scripts'));
    await cp(resolve('scripts/start-local.mjs'),join(temporary,'scripts/start-local.mjs'));
    await cp(resolve('standalone-dist'),join(temporary,'standalone-dist'),{recursive:true});
  }
  // Use unique fixtures so even an explicitly supplied extraction cannot overwrite files.
  const publicFixture=await mkdtemp(join(temporary,'standalone-dist/server-public-'));
  fixturePaths.push(publicFixture);
  await writeFile(join(publicFixture,'accessible.txt'),'PUBLIC PATH FIXTURE',{flag:'wx'});
  const privateFixture=await mkdtemp(join(temporary,'outside-public-'));
  fixturePaths.push(privateFixture);
  await writeFile(join(privateFixture,'private.txt'),'PRIVATE PATH FIXTURE',{flag:'wx'});
  child=spawn(process.execPath,[join(temporary,'scripts/start-local.mjs'),`--port=${port}`],{cwd:temporary,stdio:['ignore','pipe','pipe']});
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('Portable server startup timed out')),10000);
    child.once('error',reject);child.once('exit',code=>reject(new Error(`Portable server exited ${code}`)));
    child.stdout.on('data',chunk=>{if(chunk.toString().includes('Sur cet ordinateur')){clearTimeout(timer);resolve();}});
  });
  const origin=`http://127.0.0.1:${port}`;
  const get=await fetch(origin);assert.equal(get.status,200);const html=await get.text();assert.match(html,/PARALLAXE/);
  const assetPaths=[...new Set([...html.matchAll(/(?:src|href)="(\/assets\/[^\"]+)"/g)].map(match=>match[1]))];
  assert.ok(assetPaths.some(path=>path.endsWith('.js')),'Compiled JavaScript must be referenced');
  assert.ok(assetPaths.some(path=>path.endsWith('.css')),'Compiled CSS must be referenced');
  for(const path of assetPaths){
    const response=await fetch(origin+path);assert.equal(response.status,200,`Public asset ${path}`);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),await readFile(resolve(temporary,'standalone-dist',`.${path}`)),`Public asset bytes ${path}`);
  }
  const identity=await (await fetch(origin+'/build-info.json')).json();
  assert.equal(identity.game,'parallaxe-protocole-9');assert.equal(identity.target,'portable');
  assert.match(identity.commit,/^[a-f0-9]{40}$/);
  if(usesExtractedPackage){
    assert.equal(identity.commit,(await readFile(join(temporary,'COMMIT.txt'),'utf8')).trim());
    const response=await fetch(origin+`/downloads/PARALLAXE_v${identity.version}_manifest.json`);
    assert.equal(response.status,200);assert.match(response.headers.get('content-type'),/application\/json/);
    const manifest=await response.json();assert.equal(manifest.commit,identity.commit);assert.equal(manifest.dirty,false);
    const source=await fetch(origin+'/downloads/'+manifest.sources.file);assert.equal(source.status,200);
    const bytes=Buffer.from(await source.arrayBuffer());assert.equal(bytes.length,manifest.sources.bytes);
    assert.equal(createHash('sha256').update(bytes).digest('hex'),manifest.sources.sha256);
  }
  const publicSibling=await fetch(origin+`/${basename(publicFixture)}/accessible.txt`);assert.equal(publicSibling.status,200);assert.equal(await publicSibling.text(),'PUBLIC PATH FIXTURE');
  const normalizedPublic=await fetch(origin+`/x%2f..%2f${basename(publicFixture)}%2faccessible.txt`);assert.equal(normalizedPublic.status,200);assert.equal(await normalizedPublic.text(),'PUBLIC PATH FIXTURE');
  const hiddenPaths=[
    '/server/session.mjs',
    '/server',
    '/server/',
    '/x%2f..%2fserver%2fsession.mjs',
    '/assets%2f..%2fserver%2fcatalog.mjs',
    '/%73erver%2frules.mjs',
    '/x%5c..%5cserver%5csession.mjs',
    '/x%2f..%5cserver%2fsession.mjs',
    '/SERVER/session.mjs',
    '/x%5c..%5cSERVER%5cSESSION.MJS',
  ];
  const pathChecks=[];
  for(const path of hiddenPaths){
    const response=await fetch(origin+path);assert.equal(response.status,404,`Private module path ${path}`);
    assert.deepEqual(await response.json(),{error:'Fichier introuvable.'});
    pathChecks.push({method:'GET',path,status:response.status});
  }
  const hiddenHead=await fetch(origin+'/x%2f..%2fserver%2fsession.mjs',{method:'HEAD'});assert.equal(hiddenHead.status,404);assert.equal((await hiddenHead.arrayBuffer()).byteLength,0);
  pathChecks.push({method:'HEAD',path:'/x%2f..%2fserver%2fsession.mjs',status:hiddenHead.status});
  const outsidePath=`/%2e%2e%2f${basename(privateFixture)}%2fprivate.txt`;
  const outside=await fetch(origin+outsidePath);assert.equal(outside.status,403);assert.deepEqual(await outside.json(),{error:'Accès refusé.'});
  pathChecks.push({method:'GET',path:outsidePath,status:outside.status});
  async function action(body,token,expected){const r=await fetch(`${origin}/api/session`,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body)});const data=await r.json();if(expected!==undefined)assert.equal(r.status,expected,JSON.stringify(data));else assert.ok(r.ok,JSON.stringify(data));return data;}
  const host=await action({action:'create',name:'Portable QA Alpha'});
  const beta=await action({action:'join',name:'Portable QA Beta',code:host.code});
  assert.equal(beta.state.players.length,2);
  const missing=await action({action:'start',code:host.code},host.token,409);
  assert.equal(missing.code,'INVALID_DECISION_CONTEXT');assert.equal(missing.state.phase,'lobby');
  const started=await action({action:'start',code:host.code,decisionEpoch:missing.state.decisionEpoch},host.token);assert.equal(started.state.phase,'reference');
  // Exercise new gestures through the actual packaged HTTP server, not only the domain.
  for(const client of [host,beta])await action({action:'pose',code:host.code,pose:{x:1.7,y:1.67,z:8,yaw:0,pitch:0}},client.token);
  const propRequest={action:'prop',code:host.code,target:'bell',requestId:'portable-bell-0001',expectedSequence:0,decisionEpoch:started.state.decisionEpoch};
  await action(propRequest,undefined,401);
  const shared=await action(propRequest,host.token);
  const remoteShared=(await fetch(`${origin}/api/session?code=${host.code}`,{headers:{Authorization:`Bearer ${beta.token}`}}).then(r=>r.json())).state;
  assert.deepEqual(shared.state.propEvents,remoteShared.propEvents);
  assert.deepEqual(Object.keys(remoteShared.propEvents[0]).sort(),['actorId','at','id','sequence','target','x','z']);
  assert.equal(remoteShared.propEvents.length,1);
  const sameGesture=await action(propRequest,host.token);
  assert.deepEqual(sameGesture.state.propEvents,shared.state.propEvents);
  await action({...propRequest,requestId:'portable-bell-0002'},beta.token,409);
  const nextRequest={action:'next',code:host.code,decisionEpoch:started.state.decisionEpoch};
  const first=await action(nextRequest,host.token);assert.equal(first.state.phase,'inspect');
  assert.equal(first.state.propEvents.length,0);
  const obsoleteGesture=await action(propRequest,host.token,409);
  assert.equal(obsoleteGesture.code,'STALE_DECISION_CONTEXT');assert.equal(obsoleteGesture.state.propEvents.length,0);
  const repeatedNext=await action(nextRequest,host.token,409);
  assert.equal(repeatedNext.code,'STALE_DECISION_CONTEXT');assert.equal(repeatedNext.state.loop,first.state.loop);assert.equal(repeatedNext.state.phase,'inspect');
  const second=await fetch(`${origin}/api/session?code=${host.code}`,{headers:{Authorization:`Bearer ${beta.token}`}}).then(r=>r.json());
  // Compare complete private projections: relational cases have no visible-effect ID.
  // This includes relayCode, paired arrows, synchronized clocks and future view fields.
  const views=[first.state.view,second.state.view];
  const hasAnomaly=views.some(view=>view.effects.length>0)||views.slice(1).some(view=>!isDeepStrictEqual(view,views[0]));
  const voteRequest={action:'vote',code:host.code,vote:hasAnomaly,decisionEpoch:first.state.decisionEpoch};
  await action(voteRequest,host.token);
  const result=await action({...voteRequest,decisionEpoch:second.state.decisionEpoch},beta.token);
  assert.equal(result.state.phase,'reveal');assert.equal(result.state.streak,1);assert.equal(result.state.reveal.correct,true);
  const following=await action({action:'next',code:host.code,decisionEpoch:result.state.decisionEpoch},host.token);
  const stale=await action(voteRequest,host.token,409);
  assert.equal(stale.code,'STALE_DECISION_CONTEXT');assert.equal(stale.state.loop,following.state.loop);assert.equal(stale.state.streak,1);
  assert.ok(stale.state.players.every(player=>player.vote===null));
  assert.equal((await action({action:'leave',code:host.code},beta.token)).left,true);
  assert.equal((await action({action:'leave',code:host.code},host.token)).left,true);
  // Fifth optional location: same shared actuation, no private sky value over HTTP.
  const observatory=await action({action:'create',name:'O9 Alpha',mode:'single',levelId:'observatory'});
  const o9peer=await action({action:'join',name:'O9 Beta',code:observatory.code});
  const o9start=await action({action:'start',code:observatory.code,decisionEpoch:observatory.state.decisionEpoch},observatory.token);
  assert.equal(o9start.state.levelId,'observatory');assert.equal(o9start.state.mode,'single');
  for(const client of [observatory,o9peer])await action({action:'pose',code:observatory.code,pose:{x:-2,y:1.67,z:-4.45,yaw:Math.PI/2,pitch:0}},client.token);
  const shutters={action:'prop',code:observatory.code,target:'observatory-shutters',requestId:'http-shutters-0001',expectedSequence:0,decisionEpoch:o9start.state.decisionEpoch};
  await action(shutters,undefined,401);
  const common=await action(shutters,observatory.token);
  const other=(await fetch(`${origin}/api/session?code=${observatory.code}`,{headers:{Authorization:`Bearer ${o9peer.token}`}}).then(r=>r.json())).state;
  assert.deepEqual(common.state.propEvents,other.propEvents);
  assert.equal(common.state.propEvents[0].target,'observatory-shutters');
  assert.deepEqual(Object.keys(other.propEvents[0]).sort(),['actorId','at','id','sequence','target','x','z']);
  assert.deepEqual((await action(shutters,observatory.token)).state.propEvents,other.propEvents);
  await action({...shutters,target:'bell',requestId:'http-wrong-hotel-0001'},observatory.token,409);
  const obsnext=await action({action:'next',code:observatory.code,decisionEpoch:o9start.state.decisionEpoch},observatory.token);
  assert.equal(obsnext.state.propEvents.length,0);
  assert.equal((await action(shutters,observatory.token,409)).code,'STALE_DECISION_CONTEXT');
  for(const client of [observatory,o9peer])await action({action:'leave',code:observatory.code},client.token);
  // The fourth location uses the same authoritative protocol with a full roster.
  const cabin=await action({action:'create',name:'Chalet QA Alpha',mode:'single',levelId:'cabin'});
  const cabinClients=[cabin];
  for(const name of ['Chalet QA Beta','Chalet QA Gamma','Chalet QA Delta']){
    cabinClients.push(await action({action:'join',name,code:cabin.code}));
  }
  const cabinLobbyResponse=await fetch(`${origin}/api/session?code=${cabin.code}`,{headers:{Authorization:`Bearer ${cabin.token}`}});
  assert.equal(cabinLobbyResponse.status,200);
  const cabinLobby=(await cabinLobbyResponse.json()).state;
  const cabinStart=await action({action:'start',code:cabin.code,decisionEpoch:cabinLobby.decisionEpoch},cabin.token);
  assert.equal(cabinStart.state.levelId,'cabin');
  assert.equal(cabinStart.state.mode,'single');
  assert.equal(cabinStart.state.phase,'reference');
  assert.equal(cabinStart.state.players.length,4);
  let cabinVerdict=cabinStart;
  for(let round=0;round<9;round++){
    const dealt=await action({action:'next',code:cabin.code,decisionEpoch:cabinVerdict.state.decisionEpoch},cabin.token);
    assert.equal(dealt.state.phase,'inspect');
    const projections=[dealt.state];
    for(const client of cabinClients.slice(1)){
      const response=await fetch(`${origin}/api/session?code=${cabin.code}`,{headers:{Authorization:`Bearer ${client.token}`}});
      assert.equal(response.status,200);projections.push((await response.json()).state);
    }
    assert.ok(projections.every(state=>state.levelId==='cabin'&&state.view.levelId==='cabin'&&state.reveal===null));
    const views=projections.map(state=>state.view);
    const anomalous=views.some(view=>view.effects.length>0)||views.slice(1).some(view=>!isDeepStrictEqual(view,views[0]));
    for(const target of ['table','fireplace']){
      const ping=await action({action:'ping',code:cabin.code,target,reading:'PRIVATE CHIMNEY OBSERVATION'},cabin.token);
      assert.equal(ping.state.pings.at(-1).target,target);
      assert.ok(!JSON.stringify(ping).includes('PRIVATE CHIMNEY OBSERVATION'));
    }
    for(const [index,client] of cabinClients.entries()){
      cabinVerdict=await action({action:'vote',code:cabin.code,vote:anomalous,decisionEpoch:projections[index].decisionEpoch},client.token);
    }
    assert.equal(cabinVerdict.state.streak,round+1);
    assert.equal(cabinVerdict.state.reveal.correct,true);
  }
  assert.equal(cabinVerdict.state.phase,'won');
  assert.equal(cabinVerdict.state.levelId,'cabin');
  for(const client of [...cabinClients].reverse())assert.equal((await action({action:'leave',code:cabin.code},client.token)).left,true);
  console.log(JSON.stringify({chalet:{clients:4,diagnoses:9,won:true,privateReadingsProtected:true}}));
  const voiceHost=await action({action:'create',name:'ECHO 09',namedVoiceConsent:true});
  const voicePeer=await action({action:'join',code:voiceHost.code,name:'BRAVO',namedVoiceConsent:true});
  const voiceStart=await action({action:'start',code:voiceHost.code,decisionEpoch:voicePeer.state.decisionEpoch},voiceHost.token);
  assert.ok(voiceStart.state.players.every(p=>p.namedVoiceConsent));
  const revoked=await action({action:'revoke-named-voice',code:voiceHost.code},voiceHost.token);
  assert.equal(revoked.state.phase,'reference');assert.equal(revoked.state.players.find(p=>p.id===voiceHost.selfId).namedVoiceConsent,false);
  await action({action:'grant-named-voice',code:voiceHost.code},voiceHost.token,400);
  for(const c of [voicePeer,voiceHost])await action({action:'leave',code:voiceHost.code},c.token);
  const journeys=[];
  for(const players of [2,4])journeys.push(await verifyHTTPJourney(origin,{mode:'campaign',players,exerciseMistake:true}));
  for(const [index,levelId] of ['hotel','metro','clinic','cabin','observatory','archives'].entries())journeys.push(await verifyHTTPJourney(origin,{mode:'single',levelId,players:2+index%3,exerciseMistake:levelId==='cabin'}));
  console.log(JSON.stringify({fullJourneys:journeys},null,2));
  console.log(JSON.stringify({portable:'passed',checks:[
    'precompiled package starts without node_modules',
    'HTML served',
    'compiled JavaScript and CSS bytes served unchanged',
    'similarly named public directory remains accessible',
    'server modules blocked after path normalization',
    'encoded traversal outside public root rejected',
    'two real clients join',
    'two HTTP clients receive one authenticated public gesture without private results',
    'gesture replay is idempotent and old-passage gestures are rejected',
    'missing decision context returns 409 and current private state',
    'reference and inspection start',
    'duplicate next cannot skip a passage',
    'private perceptions determine actual diagnosis',
    'unanimity resolves correctly',
    'old vote rejected after next passage',
    'both leave cleanly',
    'explicit name grants and irreversible withdrawal persist through actual HTTP handlers',
    'four clients complete nine Chalet diagnoses and win',
    'Chalet pings never broadcast private reading text',
    'all four Chalet clients leave cleanly',
  ],pathProtection:{platform:process.platform,node:process.version,publicAssetCount:assetPaths.length,checks:pathChecks},webgl:'unverified'},null,2));
}finally{
  try{
    if(reservation?.listening)await new Promise((resolve,reject)=>reservation.close(error=>error?reject(error):resolve()));
    if(child&&!child.killed){child.kill('SIGTERM');await new Promise(resolve=>{child.once('exit',resolve);setTimeout(resolve,2500);});}
  }finally{
    if(!usesExtractedPackage)await rm(temporary,{recursive:true,force:true});
    else for(const fixture of fixturePaths)await rm(fixture,{recursive:true,force:true});
  }
}
