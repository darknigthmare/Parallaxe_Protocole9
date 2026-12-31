/** Two real browser sessions on the portable server: optional rules, proof photo, record, remap, walkable finale. Software WebGL. */
import assert from 'node:assert/strict';import {spawn} from 'node:child_process';import {createServer} from 'node:net';import {cp,mkdir,writeFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';import {join,resolve} from 'node:path';import {isDeepStrictEqual} from 'node:util';import {setTimeout as sleep} from 'node:timers/promises';import {openQABrowser} from '../scripts/qa-native-browser.mjs';
const out=resolve('outputs/browser-modes');await mkdir(out,{recursive:true});
const port=await new Promise(done=>{const s=createServer();s.listen(0,'127.0.0.1',()=>{const {port}=s.address();s.close(()=>done(port));});});
// An isolated copy keeps the test rooms out of the developer's own .parallaxe-data.
const data=await mkdtemp(join(tmpdir(),'p9-modes-server-'));for(const path of ['scripts/start-local.mjs','standalone-dist','package.json'])await cp(path,join(data,path),{recursive:true});
const server=spawn(process.execPath,[join(data,'scripts/start-local.mjs'),'--port='+port],{stdio:['ignore','ignore','inherit']});
const url=`http://127.0.0.1:${port}/`,report={scope:'Compiled game, two isolated Chromium profiles in low quality, portable server, SwiftShader. No physical GPU, controller, microphone or human session.',checks:[],captures:[]};
const browsers=[],only=process.argv[2]??'all',quiet=async(...list)=>{for(const x of list)assert.deepEqual(await x.b.evaluate('__qa'),{errors:[],mic:0});};
assert.ok(['all','coop','finale','witness','trial'].includes(only));
function driver(b,name){
  const q=JSON.stringify,wait=(e,t=60000)=>b.waitFor(e,t);
  async function click(selector,text){
    if(process.env.PARALLAXE_QA_VERBOSE)console.error(Math.round(performance.now()),name,selector,text??'');
    const p=await b.evaluate(`(()=>{const n=[...document.querySelectorAll(${q(selector)})].find(n=>${text===undefined?'true':`n.textContent.includes(${q(text)})`});if(!n||n.disabled)return null;n.scrollIntoView({block:'center'});const r=n.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;return {x,y,hit:n.contains(document.elementFromPoint(x,y))};})()`);
    assert.ok(p?.hit,`${name}: reachable ${selector} / ${text??''}`);for(const type of ['mousePressed','mouseReleased'])await b.call('Input.dispatchMouseEvent',{type,x:p.x,y:p.y,button:'left',clickCount:1});
  }
  const key=async(key,code,n)=>{for(const type of ['keyDown','keyUp'])await b.call('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode:n});};
  const capture=async file=>{const png=await b.screenshot();await writeFile(resolve(out,file),png);report.captures.push(file);};
  const type=async(selector,text)=>{await click(selector);await b.evaluate(`document.querySelector(${q(selector)}).select()`);await b.call('Input.insertText',{text});};
  const range=(label,value)=>b.evaluate(`(()=>{const n=document.querySelector('[aria-label=${q(label)}]');Object.getOwnPropertyDescriptor(Object.getPrototypeOf(n),'value').set.call(n,${q(value)});n.dispatchEvent(new Event(n.tagName==='SELECT'?'change':'input',{bubbles:true}));return n.value;})()`);
  return {b,wait,click,key,capture,type,range,text:s=>b.evaluate(`document.querySelector(${q(s)})?.textContent??''`),pref:()=>b.evaluate("JSON.parse(localStorage.getItem('parallaxe-preferences'))")};
}
async function open(name,scale=1){
  const b=await openQABrowser();browsers.push(b);
  // Retain the CSS viewport and input coordinates while reducing software rendering work.
  if(scale!==1)await b.call('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:scale,mobile:false});
  await b.call('Page.addScriptToEvaluateOnNewDocument',{source:"if(!localStorage.getItem('parallaxe-preferences'))localStorage.setItem('parallaxe-preferences','{\"quality\":\"low\"}');window.__qa={errors:[],mic:0};addEventListener('error',e=>__qa.errors.push(e.message));addEventListener('unhandledrejection',e=>__qa.errors.push(String(e.reason)));if(navigator.mediaDevices){const m=navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);navigator.mediaDevices.getUserMedia=(...a)=>{__qa.mic++;return m(...a);};}"});
  await b.call('Page.navigate',{url});await b.waitFor("document.querySelector('.world-canvas')&&!document.querySelector('.loading-scene')&&!document.querySelector('.graphics-error')",60000);return driver(b,name);
}
try{
  let up=false;for(let i=0;i<100&&!up;i++){up=await fetch(url).then(r=>r.ok,()=>false);if(!up)await sleep(100);}assert.ok(up,'Portable server answers');
  if(only==='all'||only==='coop'){
  const [a,c]=await Promise.all([open('Alpha'),open('Beta')]);
  // K23/K24 and sound settings on the actual panel.
  await a.click('.menu-secondary button','Paramètres');await a.wait("document.querySelector('.modal-settings')");
  await a.range('Taille de l’interface','1.25');await a.range('Intensité des effets d’image','0.4');await a.click('.toggle-row','Contraste élevé');
  assert.equal(await a.range('Bouton : Diagnostic','0'),'2','A button already in use is refused');await a.wait("[...document.querySelectorAll('.binding-status')].some(n=>n.textContent.includes('déjà utilisé'))");
  await a.range('Bouton : Diagnostic','7');const p=await a.pref();assert.equal(p.uiScale,1.25);assert.equal(p.highContrast,true);assert.equal(p.effectIntensity,.4);assert.equal(p.padBindings.vote,7);assert.equal(p.padBindings.interact,0);
  assert.equal(await a.b.evaluate("(()=>{const r=document.querySelector('.modal-panel').getBoundingClientRect();return r.left>=0&&r.top>=0&&r.right<=innerWidth+1&&r.bottom<=innerHeight+1;})()"),true,'Enlarged panel stays on screen');
  await a.capture('settings-large-contrast.png');await a.range('Taille de l’interface','1');await a.click('.toggle-row','Contraste élevé');await a.click('.modal-top .icon-button');report.checks.push('interface scale, contrast, effect intensity and controller remap persist; conflicts are refused');
  // Cooperative room with every option.
  await a.click('.primary-action');await a.wait("document.querySelector('.modal-coop')");await a.type('.modal-coop input[maxlength="24"]','Alpha');
  await a.click('.mission-modes button','Lieu au choix');await a.wait("document.querySelector('.location-choices button')");await a.click('.location-choices button','Dépôt');
  await a.click('.team-rules summary');for(const id of ['photos','channels','duo','presence'])await a.click(`.team-rules .toggle-row:has([data-rule="${id}"])`);await a.capture('team-rules.png');
  await a.click('.modal-coop .solid-button','Créer');await a.wait("document.querySelector('.room-code strong')");const code=await a.text('.room-code strong');
  await c.click('.primary-action');await c.wait("document.querySelector('.modal-coop')");await c.type('.modal-coop input[maxlength="24"]','Beta');await c.type('.code-input',code);await c.click('.modal-coop .outline-button','Rejoindre');
  await c.wait("document.querySelector('.active-rules')?.textContent.includes('Présence active')");await a.wait("document.querySelectorAll('.lobby-roster .filled').length===2");report.checks.push('the joining player reads every rule before the start');await c.capture('lobby-rules.png');
  await a.click('.lobby-content .solid-button');await Promise.all([a,c].map(x=>x.wait("document.querySelector('.in-game .reference-banner')")));
  await c.wait("document.querySelector('.building-line.overlay')?.textContent.includes('pluie')");await c.capture('building-voice.png');
  await a.click('.diagnostic-button');await Promise.all([a,c].map(x=>x.wait("document.querySelector('.inspection-hint')")));
  await a.click('.channel-switch');await a.wait("document.querySelector('.channel-switch')?.textContent.includes('proximité')");
  await a.key('c','KeyC',67);await a.wait("document.querySelector('.toast')?.textContent.includes('Photo conservée')");
  await a.click('.field-actions .icon-button');await a.wait("document.querySelector('.modal-journal .proof-photo img')?.naturalWidth===320");await a.capture('own-photo-journal.png');await a.click('.modal-top .icon-button');
  assert.equal(await c.b.evaluate("document.querySelectorAll('.proof-photo').length"),0,'Nothing is shared before the verdict');
  for(const x of [a,c]){await x.click('.diagnostic-button');await x.wait("document.querySelector('.modal-vote')");await x.click('.vote-options .vote-danger');}
  await Promise.all([a,c].map(x=>x.wait("document.querySelector('.result-panel')")));await a.wait("document.querySelector('.proof-photos button')");await a.click('.proof-photos button','Montrer');
  await c.wait("document.querySelector('.result-panel .proof-photo img')?.naturalWidth===320");assert.match(await c.text('.result-panel .proof-photo'),/Alpha/);await c.capture('shared-photo-result.png');report.checks.push('own frame stays private in the notebook, then reaches the partner after the verdict only');
  const record=await c.b.evaluate("JSON.parse(localStorage.getItem('parallaxe-profile'))");assert.ok(record.last.startsWith(code));assert.doesNotMatch(JSON.stringify(record),/token|seed|Alpha/);report.checks.push('one verdict updates a local record without partner name or credential');
  await quiet(a,c);await Promise.all([a.b.close(),c.b.close()]);browsers.length=0;
  }
  if(only==='all'||only==='finale'){
  const c=await open('Finale');
  // Walkable finale from a disposable terminal save, with the three kept notes.
  await c.b.evaluate(`(()=>{const note={format:'parallaxe-field-notes-v1',ids:['SC-01','T9-01','AB-01']};localStorage.setItem('parallaxe-field-notes',JSON.stringify(note));
    localStorage.setItem('parallaxe-profile',JSON.stringify({format:'parallaxe-profile-v1',validated:{hotel:3,metro:6,clinic:3,cabin:0,observatory:0,archives:0},outfit:2,last:'x',current:[],cases:[{at:1,levelId:'clinic',mode:'campaign',team:2,loop:9,errors:0,won:true,titles:['Essai']}]}));
    sessionStorage.clear();localStorage.setItem('parallaxe-training',JSON.stringify({schemaVersion:2,mode:'campaign',levelId:'clinic',stage:2,stageProgress:2,pendingLevel:false,seed:'finale-qa',difficulty:'relaxed',players:2,phase:'inspect',loop:9,streak:8,strikes:0,correctTotal:8,currentAnomalyId:null,observerSlots:[],history:[],lastResult:null}));})()`);
  await c.b.call('Page.reload');await c.wait("document.querySelector('.world-canvas')&&!document.querySelector('.loading-scene')&&document.querySelector('.resume-link')",60000);
  await c.click('.menu-secondary button','Archives');await c.wait("document.querySelectorAll('[data-fragment]').length===4");assert.match(await c.text('.case-list'),/traversée/);await c.capture('service-record.png');await c.click('.modal-top .icon-button');
  await c.click('.secondary-action');await c.wait("document.querySelector('.outfit-picker')");assert.equal(await c.b.evaluate("document.querySelector('[data-outfit=\"2\"]').getAttribute('aria-pressed')+document.querySelector('[data-outfit=\"4\"]').disabled"),'truetrue');await c.click('.modal-top .icon-button');report.checks.push('fragments, case file and outfits follow the displayed conditions');
  await c.click('.resume-link','Reprendre');await c.wait("document.querySelector('.in-game .inspection-hint')");await c.click('.diagnostic-button');await c.wait("document.querySelector('.vote-options')");await c.click('.vote-options button','Aucune');
  await c.wait("document.querySelector('[data-film=dossier]')");await c.click('[data-film=dossier]');await c.wait("document.querySelector('[data-walk]')");await c.click('[data-walk]');await c.wait("document.querySelector('.hall-walk')");
  await c.click('.hall-walk button','Témoin suivant');await c.wait("document.querySelector('.hall-walk')?.dataset.seen==='0'");await c.capture('final-hall-witness.png');
  await c.click('.hall-walk button','Témoin suivant');await c.wait("document.querySelector('.hall-walk')?.dataset.seen==='1'");
  await c.b.evaluate("document.querySelector('.hall-surface').focus()");await c.b.call('Input.dispatchKeyEvent',{type:'keyDown',key:'d',code:'KeyD',windowsVirtualKeyCode:68});await c.wait("document.querySelector('.hall-walk')?.dataset.seen!=='1'");await c.b.call('Input.dispatchKeyEvent',{type:'keyUp',key:'d',code:'KeyD',windowsVirtualKeyCode:68});
  await c.click('.hall-walk button','Revenir');await c.wait("!document.querySelector('.hall-walk')&&document.querySelector('.concordance-film figcaption')");report.checks.push('final hall is walked with buttons and native keys, then returns to the film');
  await quiet(c);
  }
  if(only==='all'||only==='witness'){
  // A whole three-sector campaign, clicked in both browsers, up to the ending reserved for a complete team.
  const [a,c]=await Promise.all([open('Alpha'),open('Beta')]),pair=[a,c];
  // Only Alpha has kept the three notes: Beta must still be able to follow into the final hall.
  await a.b.evaluate("localStorage.setItem('parallaxe-field-notes',JSON.stringify({format:'parallaxe-field-notes-v1',ids:['SC-01','T9-01','AB-01']}))");await a.b.call('Page.reload');await a.wait("document.querySelector('.world-canvas')&&!document.querySelector('.loading-scene')&&document.querySelector('.primary-action')",60000);
  const both=e=>Promise.all(pair.map(x=>x.wait(e)));
  await a.click('.primary-action');await a.wait("document.querySelector('.modal-coop')");await a.type('.modal-coop input[maxlength="24"]','Alpha');await a.click('.mission-modes button','La traversée');
  await a.click('.modal-coop .solid-button','Créer');await a.wait("document.querySelector('.room-code strong')");const code=await a.text('.room-code strong');
  await c.click('.primary-action');await c.wait("document.querySelector('.modal-coop')");await c.type('.modal-coop input[maxlength="24"]','Beta');await c.type('.code-input',code);await c.click('.modal-coop .outline-button','Rejoindre');
  await a.wait("document.querySelectorAll('.lobby-roster .filled').length===2&&!document.querySelector('.lobby-content .solid-button').disabled");await a.click('.lobby-content .solid-button');
  // What each player may already see: their own projection, read with their own session. Never the room or its answer.
  const own=x=>x.b.evaluate("(()=>{const s=JSON.parse(sessionStorage.getItem('parallaxe-session'));return fetch('/api/session?code='+s.code,{headers:{Authorization:'Bearer '+s.token}}).then(r=>r.json()).then(d=>({phase:d.state.phase,levelId:d.state.levelId,streak:d.state.streak,strikes:d.state.strikes,reveal:d.state.reveal,view:d.state.view}));})()");
  // Fewer pixels for the software renderer while nine passages are clicked; full size again for the ending.
  const size=(width,height)=>Promise.all(pair.map(x=>x.b.call('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:false})));
  const sectors=[];await size(900,560);
  for(let done=0;done<9;){
    await both("document.querySelector('.reference-banner,.inspection-hint')&&!document.querySelector('.result-panel')");let views=await Promise.all(pair.map(own));
    if(views[0].phase==='reference'){sectors.push(views[0].levelId);await a.click('.diagnostic-button');await both("document.querySelector('.inspection-hint')&&!document.querySelector('.reference-banner')");views=await Promise.all(pair.map(own));}
    assert.ok(views.every(v=>v.phase==='inspect'&&v.reveal===null));
    const anomaly=views.some(v=>v.view.effects.length>0)||!isDeepStrictEqual(views[0].view,views[1].view);
    await Promise.all(pair.map(async x=>{await x.click('.diagnostic-button');await x.wait("document.querySelector('.modal-vote')");await x.click('.vote-options button',anomaly?'Anomalie présente':'Aucune anomalie');}));
    await both("document.querySelector('.result-panel')");done++;for(const x of pair)assert.doesNotMatch(await x.text('.toast'),/Attendez/,'No waiting notice over a verdict');const after=await own(a);assert.deepEqual([after.streak,after.strikes],[done,0],'Each shared diagnosis counts once');
    if(done<9){assert.equal(await a.b.evaluate("document.querySelectorAll('[data-film]').length"),0,'No ending before the last sector');await a.wait("document.querySelector('.result-panel .solid-button')?.disabled===false");await a.click('.result-panel .solid-button');}
  }
  assert.deepEqual(sectors,['hotel','metro','clinic']);report.checks.push('nine diagnoses over three sectors are clicked and agreed in both browsers');
  await size(1280,800);await both("document.querySelector('.result-panel [data-film=witness]')");assert.deepEqual(await Promise.all(pair.map(x=>x.b.evaluate("document.querySelectorAll('.result-panel [data-film=dossier]').length+':'+document.querySelectorAll('[data-join-hall]').length"))),['1:0','0:0'],'Unkept notes do not open Dossier 09, and nobody is inside yet');
  await a.capture('witness-result.png');
  await Promise.all(pair.map(async x=>{await x.click('.result-panel [data-film=witness]');await x.wait("document.querySelector('.concordance-film[data-film=witness][data-view=scene] figcaption')");}));
  for(let shot=1;shot<=3;shot++){
    if(shot>1)await Promise.all(pair.map(x=>x.click('.concordance-controls button','Plan suivant')));else await Promise.all(pair.map(x=>x.click('.concordance-controls button','Pause').catch(()=>{})));
    await both(`document.querySelector('.concordance-film figcaption .eyebrow')?.textContent.startsWith('PLAN ${shot} ')`);await sleep(300);await a.capture(`witness-shot-${shot}.png`);
  }
  await c.capture('witness-partner.png');await c.click('.modal-panel .solid-button','Retour');await c.wait("!document.querySelector('.concordance-film')&&document.querySelector('.result-panel')");
  report.checks.push('both players open Dernier témoin after a real complete campaign, see its three shots and return to the report');
  // The final hall together.
  await a.click('.modal-panel .solid-button','Retour');await a.wait("!document.querySelector('.concordance-film')");await a.click('.result-panel [data-film=dossier]');await a.wait("document.querySelector('[data-walk]')");await a.click('[data-walk]');await a.wait("document.querySelector('.hall-walk')?.dataset.crew==='0'");
  await a.click('.hall-walk button','Témoin suivant');await a.wait("document.querySelector('.hall-walk')?.dataset.seen==='0'");
  await c.wait("document.querySelector('[data-join-hall]')?.textContent.includes('Alpha')");await c.click('[data-join-hall]');await c.wait("document.querySelector('.hall-walk')?.dataset.crew==='1'");await a.wait("document.querySelector('.hall-walk')?.dataset.crew==='1'");
  await c.wait("Number(document.querySelector('.hall-walk')?.dataset.heard)>=1");await c.click('.hall-walk button','Témoin suivant');await c.click('.hall-walk button','Témoin suivant');await c.wait("document.querySelector('.hall-walk')?.dataset.seen==='1'");await a.wait("Number(document.querySelector('.hall-walk')?.dataset.heard)>=2");
  await a.click('.hall-walk button','Témoin suivant');await a.click('.hall-walk button','Témoin suivant');await a.click('.hall-walk button','Témoin suivant');for(const x of pair)await x.click('.hall-walk button','Regarder');await sleep(2500);await a.capture('final-hall-together.png');await c.capture('final-hall-partner.png');
  await a.click('.modal-panel .solid-button','Retour');await c.wait("document.querySelector('.hall-walk')?.dataset.crew==='0'");await c.click('.modal-panel .solid-button','Retour');await c.wait("!document.querySelector('[data-join-hall]')&&document.querySelector('.result-panel')");
  report.checks.push('both walk the final hall together, share the depositions, and a teammate without the notes joins and leaves freely');
  await quiet(a,c);await Promise.all([a.b.close(),c.b.close()]);browsers.length=0;
  }
  if(only==='all'||only==='trial'){
  const trialScale=0.5,t=await open('Essai',trialScale);
  const start=async()=>{await t.click('.menu-secondary button','Paramètres');await t.wait("document.querySelector('[data-comfort-trial]')");await t.click('[data-comfort-trial]');await t.click('.modal-trial .solid-button','Commencer');await t.wait("document.querySelector('.trial-panel[data-pass=\"1\"]')&&document.querySelector('.in-trial')");};
  const hold=(type,key,code,n)=>t.b.call('Input.dispatchKeyEvent',{type,key,code,windowsVirtualKeyCode:n}),turned=[];
  // A lost key must be told apart from a slow renderer when a remote run fails.
  await t.b.evaluate("(()=>{const q=window.__trial={events:[],frames:0,resizes:0};addEventListener('resize',()=>q.resizes++);for(const k of ['keydown','keyup','blur','focus','resize'])addEventListener(k,e=>setTimeout(()=>q.events.push([Math.round(performance.now()),k,e.code??'',e.defaultPrevented,document.hasFocus(),document.activeElement?.tagName].join(' '))),true);(function f(){q.frames++;requestAnimationFrame(f);})();})()");
  // SwiftShader can still be moving at the one-minute mark on a busy runner.
  // Allow two minutes per leg, keeping the real inputs and arrival checks.
  const walk=async condition=>{try{await t.wait(condition,120000);}catch(error){report.trial=await t.b.evaluate("({events:__trial.events.slice(-30),frames:__trial.frames,now:Math.round(performance.now()),focused:document.hasFocus(),z:document.querySelector('.trial-panel')?.dataset.z})");console.error(JSON.stringify(report.trial));throw error;}};
  await start();await t.capture('comfort-trial.png');
  await hold('keyDown','w','KeyW',87);await walk("Number(document.querySelector('.trial-panel')?.dataset.z)<8");await hold('keyUp','w','KeyW',87);
  await t.key('Escape','Escape',27);await t.wait("document.querySelector('.modal-trial .trial-choices')&&!document.querySelector('.in-trial')");report.checks.push('Escape stops the comfort trial at once');
  await t.click('.modal-top .icon-button');await t.wait("!document.querySelector('.modal-panel')&&document.querySelector('.primary-action')");assert.equal(await t.b.evaluate("localStorage.getItem('parallaxe-comfort-trial')"),null,'Nothing is kept without an answer');
  // A real walk on held keys: to the far door and back, twice.
  // Fewer pixels: the software renderer moves at most .05 s per drawn frame.
  // The game releases held keys on a resize: let it be handled before pressing any.
  const sized=await t.b.evaluate("__trial.resizes");
  await t.b.call('Emulation.setDeviceMetricsOverride',{width:640,height:400,deviceScaleFactor:trialScale,mobile:false});
  await t.wait(`innerWidth===640&&__trial.resizes>${sized}`);
  await start();await walk("Number(document.querySelector('.trial-panel')?.dataset.z)>8.5");report.checks.push('a new trial starts again from the entrance');
  for(const pass of [1,2]){
    await t.wait(`document.querySelector('.trial-panel[data-pass="${pass}"][data-done=false]')`);
    await hold('keyDown','Shift','ShiftLeft',16);await hold('keyDown','w','KeyW',87);await walk("document.querySelector('.trial-panel p')?.textContent.includes('Revenez')");await hold('keyUp','w','KeyW',87);
    await hold('keyDown','s','KeyS',83);await walk("document.querySelector('.trial-panel')?.dataset.done==='true'");await hold('keyUp','s','KeyS',83);await hold('keyUp','Shift','ShiftLeft',16);turned.push(pass);await t.key('e','KeyE',69);
  }
  await t.wait("document.querySelector('.modal-trial .trial-choices')");await t.b.call('Emulation.setDeviceMetricsOverride',{width:1280,height:800,deviceScaleFactor:trialScale,mobile:false});await t.click('.trial-choices button','Aucune');await t.click('.trial-choices button','Le second');await t.capture('comfort-trial-questions.png');await t.click('.modal-trial .solid-button','Voir');
  await t.wait("document.querySelector('.trial-report')?.textContent.includes('2/2')");const kept=await t.b.evaluate("localStorage.getItem('parallaxe-comfort-trial')");assert.deepEqual(Object.keys(JSON.parse(kept)).sort(),['at','discomfort','fov','longFirst','longer','stopped','walked']);
  report.checks.push('two walked passages lead to the questions and to a local report without identity');await quiet(t);await t.b.close();browsers.length=0;
  }
  report.result='passed';console.log(JSON.stringify(report,null,2));
}catch(error){report.result='failed';report.error=String(error?.stack??error);console.error(error);for(const [i,b] of browsers.entries())try{await writeFile(resolve(out,`failure-${only}-${i}.png`),await b.screenshot());}catch{}process.exitCode=1;}
finally{await writeFile(resolve(out,`report-${only}.json`),JSON.stringify(report,null,2));await Promise.allSettled(browsers.map(b=>b.close()));if(server.exitCode===null){const gone=new Promise(done=>server.once('exit',done));server.kill('SIGTERM');await gone;}await rm(data,{recursive:true,force:true});}
