/** Two short closing rooms. They read public results only: kept notes, or the names already shown to the team. */
import * as THREE from 'three';
import type {CrewMember,FilmRoom,WalkPose} from './concordance-scene';
import {createInspector} from './avatar';
import {headingOf} from './inspector-anatomy';
import {createCoast,createWeatherKit} from './weather-world';
import {weatherFor} from './weather';

export const FILM_SECONDS=18;
const clamp01=(t:number)=>Number.isFinite(t)?THREE.MathUtils.clamp(t,0,1):0;
const ease=(t:number,a:number,b:number)=>THREE.MathUtils.smoothstep(t,a,b);

/** Shared construction helper: a room owns all its resources and releases them once. */
function studio(background:string){
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(48,1,.04,65);scene.background=new THREE.Color(background);
  const resources=new Set<{dispose():void}>();let released=false;
  const own=<T extends {dispose():void}>(r:T):T=>{resources.add(r);return r;};
  const mat=(color:string,roughness=.75,metalness=0,extra:THREE.MeshStandardMaterialParameters={})=>own(new THREE.MeshStandardMaterial({color,roughness,metalness,...extra}));
  function mesh(g:THREE.BufferGeometry,m:THREE.Material,x:number,y:number,z:number,parent:THREE.Object3D=scene){const o=new THREE.Mesh(own(g),m);o.position.set(x,y,z);o.castShadow=o.receiveShadow=true;parent.add(o);return o;}
  const box=(w:number,h:number,d:number,x:number,y:number,z:number,m:THREE.Material,parent:THREE.Object3D=scene)=>mesh(new THREE.BoxGeometry(w,h,d),m,x,y,z,parent);
  const rod=(r:number,h:number,x:number,y:number,z:number,m:THREE.Material,parent:THREE.Object3D=scene,top=r)=>mesh(new THREE.CylinderGeometry(top,r,h,40),m,x,y,z,parent);
  function print(w:number,h:number,lines:readonly string[],paper='#ddd4b2',ink='#27413d'){
    const canvas=document.createElement('canvas');canvas.width=512;canvas.height=Math.round(512*h/w);const ctx=canvas.getContext('2d');if(!ctx)throw new Error('Impression indisponible');
    ctx.fillStyle=paper;ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle=ink;ctx.textAlign='center';ctx.textBaseline='middle';
    const size=Math.min(canvas.height/(lines.length+1)*.72,...lines.map(l=>800/Math.max(l.length,6)));ctx.font=`${Math.round(size)}px monospace`;
    lines.forEach((l,i)=>ctx.fillText(l,256,(i+1)*canvas.height/(lines.length+1),470));
    const map=own(new THREE.CanvasTexture(canvas));map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=4;
    const o=new THREE.Mesh(own(new THREE.PlaneGeometry(w,h)),mat('#ffffff',.95,0,{map}));o.receiveShadow=true;o.userData.lines=[...lines];return o;
  }
  const ratio=(aspect:number)=>Number.isFinite(aspect)&&aspect>0?aspect:1;
  function look(position:THREE.Vector3Tuple,target:THREE.Vector3Tuple,fov:number,aspect:number,width=1.6){
    camera.aspect=ratio(aspect);
    camera.fov=Math.min(100,THREE.MathUtils.radToDeg(2*Math.atan(Math.tan(THREE.MathUtils.degToRad(fov/2))*Math.max(1,width/camera.aspect))));
    camera.position.set(...position);camera.lookAt(...target);camera.updateProjectionMatrix();camera.updateMatrixWorld();
  }
  function dispose(){if(released)return;released=true;resources.forEach(r=>r.dispose());resources.clear();scene.clear();}
  return {scene,camera,own,mat,mesh,box,rod,print,look,aspect:ratio,dispose};
}

/** Z14 — the walkable ring stays between the table and the nine lamps. */
export function clampWalk(x:number,z:number):{x:number;z:number}{
  if(!Number.isFinite(x)||!Number.isFinite(z))return {x:0,z:2.4};
  const r=Math.hypot(x,z);if(r<.001)return {x:0,z:1.75};const k=THREE.MathUtils.clamp(r,1.75,2.85)/r;return {x:x*k,z:z*k};
}
export const witnessPlace=(i:number)=>{const a=Math.PI/2+i/9*Math.PI*2;return {x:Math.cos(a)*3.45,z:-Math.sin(a)*3.45};};
/** Standing place and heading in front of one lamp: also the path for pads and switches. */
export function facingWitness(i:number):WalkPose{const p=witnessPlace(((i%9)+9)%9),k=2.15/3.45,x=p.x*k,z=p.z*k;return {x,z,yaw:Math.atan2(-(p.x-x),-(p.z-z)),pitch:-.08};}
export function witnessInView(e:WalkPose):number{
  let best=-1,score=Math.cos(.30);
  for(let i=0;i<9;i++){const p=witnessPlace(i),dx=p.x-e.x,dz=p.z-e.z,d=Math.hypot(dx,dz);if(d>2.6)continue;const c=(-Math.sin(e.yaw)*dx-Math.cos(e.yaw)*dz)/d;if(c>score){score=c;best=i;}}
  return best;
}
/** N08 — the final hall: central table and nine witnesses which light up and stay lit. */
export function buildDossierRoom():FilmRoom{
  const s=studio('#080d0f');
  try{
    const wall=s.mat('#37474a',.9),floor=s.mat('#252d2e',.38,.1),rim=s.mat('#8c7747',.4,.65),wood=s.mat('#4b372a',.58),iron=s.mat('#22302f',.45,.6),leather=s.mat('#31473f',.7),paper=s.mat('#cdc3a0',.95);
    const shell=s.mesh(new THREE.CylinderGeometry(4.7,4.7,4.2,72,1,true),wall,0,2.1,0);(shell.material as THREE.MeshStandardMaterial).side=THREE.BackSide;shell.castShadow=false;
    s.rod(4.7,.1,0,-.05,0,floor);s.rod(4.7,.1,0,4.2,0,wall).castShadow=false;
    for(const r of [1.72,3.45]){const ring=s.mesh(new THREE.TorusGeometry(r,.012,8,96),rim,0,.006,0);ring.rotation.x=Math.PI/2;}
    s.rod(.34,.76,0,.38,0,iron,s.scene,.24);s.rod(1.30,.075,0,.80,0,wood);const edge=s.mesh(new THREE.TorusGeometry(1.30,.022,12,96),rim,0,.80,0);edge.rotation.x=Math.PI/2;
    // Cover, then two columns of three pages with the same references in the same order.
    s.box(1.56,.012,1.08,0,.845,.02,leather);
    const names=['A. MOREL','E. VIAL','N. ROCHER'],codes=['SC-01','T9-01','AB-01'];
    const pages=codes.flatMap((code,row)=>[-1,1].map(side=>{
      const page=s.print(.66,.30,side<0?[code,'VOTRE COPIE']:[code,names[row]],side<0?'#e4dcbd':'#c8b98e',side<0?'#25433e':'#5a4028');
      page.name=(side<0?'Copie actuelle ':'Équipe précédente ')+code;page.rotation.x=-Math.PI/2;page.position.set(side*.37,.858,-.31+row*.34);s.scene.add(page);
      s.box(.67,.004,.31,side*.37,.854,-.31+row*.34,paper);return page;
    }));
    const next=s.print(.44,.30,['COTE 10','(PAGE VIDE)'],'#e9e3cd','#6a675a');next.name='Page de la prochaine équipe';next.rotation.set(-Math.PI/2,0,-.22);next.position.set(.02,.842,.82);s.scene.add(next);
    const witnesses=Array.from({length:9},(_,i)=>{
      const angle=Math.PI/2+i/9*Math.PI*2,g=new THREE.Group();g.name='Témoin lumineux '+(i+1);g.position.set(Math.cos(angle)*3.45,0,-Math.sin(angle)*3.45);g.rotation.y=angle-Math.PI/2+Math.PI;s.scene.add(g);
      s.rod(.22,.10,0,.05,0,iron,g);s.rod(.10,.95,0,.55,0,iron,g,.075);s.rod(.19,.06,0,1.05,0,rim,g);
      const glass=s.mat('#46504b',.25,0,{emissive:'#ffc98a',emissiveIntensity:0});s.mesh(new THREE.CapsuleGeometry(.125,.42,10,28),glass,0,1.42,0,g);
      for(let k=0;k<4;k++){const a=k*Math.PI/2;s.rod(.009,.74,Math.cos(a)*.165,1.43,Math.sin(a)*.165,rim,g);}
      s.rod(.19,.05,0,1.82,0,rim,g);const plate=s.print(.20,.16,[String(i+1)],'#cfc49b');plate.position.set(0,.80,.13);g.add(plate);return glass;
    });
    const spot=new THREE.SpotLight('#ffe2b0',44,8,.62,.6,2);spot.position.set(.3,3.9,.5);spot.castShadow=true;spot.shadow.mapSize.set(1024,1024);spot.shadow.normalBias=.01;s.own(spot.shadow);
    const ring=[0,1,2].map(i=>{const l=new THREE.PointLight('#ffbd7c',0,7,2),a=i/3*Math.PI*2+.6;l.position.set(Math.cos(a)*2.7,1.7,Math.sin(a)*2.7);s.scene.add(l);return l;});
    s.scene.add(spot,spot.target,new THREE.HemisphereLight('#9db6bd','#4a4238',2.6));
    function pose(progress:number,aspect:number){
      const t=clamp01(progress),shot=Math.min(2,Math.floor(t*3)),pan=ease(t*3-shot,0,1);
      // One lamp about every two seconds, each over .6 s. None ever goes out.
      witnesses.forEach((m,i)=>{m.emissiveIntensity=2.3*ease(t,i*.105,i*.105+.035);});
      ring.forEach((l,i)=>{l.intensity=9*ease(t,i*.3,i*.3+.25);});
      if(shot===0)s.look([.5-.35*pan,2.30,3.02-.12*pan],[0,.98,-.9],66,aspect);
      else if(shot===1)s.look([.10-.10*pan,2.05,.95-.10*pan],[0,.85,.03],46,aspect,1.75);
      else s.look([0,3.55+.45*pan,3.05+.35*pan],[0,.55,.25],82,aspect,1.7);
    }
    // Teammates are the same inspectors as in the building. They glide to the last public position.
    const crewed=new Map<string,{model:ReturnType<typeof createInspector>;outfit:number;at:WalkPose;talking:boolean}>();let clock=0,previous=-1;
    const drop=(id:string)=>{const p=crewed.get(id);if(p){s.scene.remove(p.model.root);p.model.dispose();crewed.delete(id);}};
    function crew(members:readonly CrewMember[]){
      for(const id of [...crewed.keys()]){const m=members.find(m=>m.id===id);if(!m||m.outfit!==crewed.get(id)!.outfit)drop(id);}
      for(const m of members.slice(0,3)){
        let p=crewed.get(m.id);const at={...m.at,...clampWalk(m.at.x,m.at.z)};
        if(!p){p={model:createInspector({id:m.id,name:m.name,slot:m.slot,outfit:m.outfit}),outfit:m.outfit,at,talking:m.talking};p.model.root.position.set(at.x,0,at.z);p.model.root.rotation.y=at.yaw;s.scene.add(p.model.root);crewed.set(m.id,p);}
        p.at=at;p.talking=m.talking;
      }
    }
    function moveCrew(eye:{x:number;z:number}){
      const now=performance.now()/1000,dt=previous<0?0:Math.min(.1,Math.max(0,now-previous));previous=now;clock+=dt;
      for(const p of crewed.values()){
        // Around the table, never through it.
        const o=p.model.root,from=Math.atan2(o.position.z,o.position.x),k=1-Math.exp(-dt*3.2),turn=(a:number)=>Math.atan2(Math.sin(a),Math.cos(a));
        const arc=turn(Math.atan2(p.at.z,p.at.x)-from),r=Math.hypot(o.position.x,o.position.z),radius=r+(Math.hypot(p.at.x,p.at.z)-r)*k,angle=from+arc*k,x=Math.cos(angle)*radius,z=Math.sin(angle)*radius,dx=x-o.position.x,dz=z-o.position.z;
        o.position.set(x,0,z);o.rotation.y+=turn(p.at.yaw-o.rotation.y)*k;
        p.model.animate({time:clock,speed:dt>0?Math.min(3.65,Math.hypot(dx,dz)/dt):0,heading:headingOf(dx,dz,o.rotation.y),talking:p.talking,pitch:p.at.pitch});
        o.visible=Math.hypot(x-eye.x,z-eye.z)>.45;
      }
    }
    function walk(e:WalkPose,aspect:number){
      const at=clampWalk(e.x,e.z),seen=witnessInView({...e,...at}),c=Math.cos(e.pitch);
      witnesses.forEach((m,i)=>{m.emissiveIntensity=i===seen?3.1:2.3;});ring.forEach(l=>{l.intensity=9;});moveCrew(at);
      s.look([at.x,1.66,at.z],[at.x-Math.sin(e.yaw)*c,1.66+Math.sin(e.pitch),at.z-Math.cos(e.yaw)*c],62,aspect,1.3);return seen;
    }
    pose(0,1);return {scene:s.scene,camera:s.camera,pose,walk,crew,dispose:()=>{[...crewed.keys()].forEach(drop);s.dispose();},pages,witnesses};
  }catch(error){s.dispose();throw error;}
}

const OBJECTS=['Valise 09','Clé 09','Tasse','Horloge 03:09'] as const;
/** N09 — control cabin above the O9 shoreline. `team` holds the public call signs, in public slot order. */
export function buildWitnessCabin(team:readonly string[]=[]):FilmRoom{
  const s=studio('#10181c'),kit=createWeatherKit();s.own(kit);
  try{
    const names=team.slice(0,4).map(n=>[...String(n).replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,' ').trim()].slice(0,16).join('')||'INSPECTEUR');
    const wall=s.mat('#526a6b',.82),trim=s.mat('#2a3f42',.5,.4),floor=s.mat('#3a4343',.5),wood=s.mat('#7a5a3e',.6),brass=s.mat('#a98d50',.38,.7),dark=s.mat('#141d1f',.5),ivory=s.mat('#d8d0b4',.35),hide=s.mat('#6b4028',.62);
    const coast=createCoast(kit,new THREE.Vector4(0,0,0,0));coast.root.position.set(0,.15,-2.15);s.scene.add(coast.root);s.own(coast);
    // Every coast mesh belongs to this studio as well.
    coast.root.traverse(o=>{const m=o as THREE.Mesh;if(m.geometry)s.own(m.geometry);if(m.material)s.own(m.material as THREE.Material);});
    const weather=weatherFor('observatory','cabine',0)!;kit.setWeather({...weather,kind:'broken',cover:.42,rain:0,wind:.35,mist:.14,swell:.5,lightning:0,phase:31});kit.setQuality('medium');
    s.box(6.2,.12,5,0,-.06,0,floor);s.box(6.2,.12,5,0,2.86,0,trim);
    for(const x of [-3.05,3.05]){s.box(.12,2.8,5,x,1.4,0,wall);s.box(.05,.9,4.9,x*.975,.45,0,trim);}
    s.box(6.2,1.02,.14,0,.51,-2.15,wall);s.box(6.2,.26,.14,0,2.67,-2.15,wall);
    for(const x of [-2.9,-1.45,0,1.45,2.9])s.box(.06,1.55,.14,x,1.78,-2.15,trim);s.box(6.1,.06,.34,0,1.04,-2.05,wood);
    // The rear door stands open: everybody present can leave together.
    s.box(2.5,2.8,.12,-1.8,1.4,2.45,wall);s.box(2.3,2.8,.12,1.9,1.4,2.45,wall);s.box(1.3,.6,.12,.1,2.5,2.45,wall);
    // Console and its fixed instruments.
    s.box(4.6,.07,.86,0,.86,-1.45,wood);for(const x of [-2.15,2.15])s.box(.08,.84,.78,x,.42,-1.45,trim);
    s.box(4.55,.03,.05,0,.865,-1.02,brass);
    const anchors=[-1.62,-.55,.50,1.55],objects=OBJECTS.map((name,i)=>{const g=new THREE.Group();g.name=name;g.position.set(anchors[i],.895,-1.42);s.scene.add(g);return g;});
    s.box(.66,.40,.24,0,.20,-.04,hide,objects[0]);for(const x of [-.2,.2])s.box(.045,.41,.25,x,.205,-.04,dark,objects[0]);s.box(.20,.03,.04,0,.44,-.04,dark,objects[0]);
    const tag09=s.print(.16,.10,['09']);tag09.position.set(0,.24,.086);objects[0].add(tag09);
    s.box(.44,.34,.03,0,.20,-.10,wood,objects[1]);const ringKey=s.mesh(new THREE.TorusGeometry(.045,.008,10,32),brass,0,.24,-.07,objects[1]);ringKey.castShadow=false;s.box(.014,.15,.012,0,.125,-.07,brass,objects[1]);for(const y of [.065,.095])s.box(.045,.014,.012,.02,y,-.07,brass,objects[1]);
    const tagKey=s.print(.10,.06,['09']);tagKey.position.set(.11,.23,-.082);objects[1].add(tagKey);
    s.rod(.12,.014,0,.007,0,ivory,objects[2]);const cup=s.mesh(new THREE.CylinderGeometry(.075,.052,.11,36,1,true),ivory,0,.07,0,objects[2]);(cup.material as THREE.MeshStandardMaterial).side=THREE.DoubleSide;s.rod(.066,.004,0,.105,0,s.mat('#2b1a10',.15),objects[2]);const ear=s.mesh(new THREE.TorusGeometry(.03,.008,8,24),ivory,.085,.07,0,objects[2]);ear.castShadow=false;
    const face=s.rod(.19,.07,0,.22,-.06,brass,objects[3]);face.rotation.x=Math.PI/2;const dial=s.mesh(new THREE.CircleGeometry(.172,48),ivory,0,.22,-.022,objects[3]);dial.castShadow=false;
    for(let i=0;i<12;i++){const a=i*Math.PI/6,m=s.box(.008,i%3?.018:.034,.003,Math.sin(a)*.150,.22+Math.cos(a)*.150,-.019,dark,objects[3]);m.rotation.z=-a;}
    // 03:09: the hour hand has moved by nine minutes.
    for(const [angle,length,w] of [[(3+9/60)/12*Math.PI*2,.085,.014],[9/60*Math.PI*2,.135,.009]]){const hand=s.box(w,length,.004,Math.sin(angle)*length/2,.22+Math.cos(angle)*length/2,-.015,dark,objects[3]);hand.rotation.z=-angle;}
    s.box(.24,.05,.14,0,.025,-.06,wood,objects[3]);
    const labels=OBJECTS.map((object,i)=>{const o=s.print(.46,.13,[object.toUpperCase(),names[i]??'NON ATTRIBUÉE'],names[i]?'#e4dcbd':'#8f9186');o.name='Étiquette '+(i+1);o.rotation.x=-.55;o.position.set(anchors[i],.95,-1.12);s.scene.add(o);return o;});
    for(let i=0;i<Math.max(2,names.length);i++){const x=-1.35+i*.9,z=.35+(i%2)*.18;s.rod(.045,.46,x,.23,z,trim);s.rod(.21,.05,x,.02,z,trim);s.rod(.22,.07,x,.49,z,hide);}
    const lamp=new THREE.SpotLight('#ffd9a2',34,7,1.0,.7,2);lamp.position.set(.4,2.75,.2);lamp.target.position.set(0,.8,-1.35);lamp.castShadow=true;lamp.shadow.mapSize.set(1024,1024);lamp.shadow.normalBias=.01;s.own(lamp.shadow);
    const outside=new THREE.DirectionalLight('#8fb0c4',.7);outside.position.set(-2.4,2.6,-3.4);s.scene.add(lamp,lamp.target,outside,new THREE.HemisphereLight('#a5bcc4','#5a4d3e',2.4));
    function pose(progress:number,aspect:number){
      const t=clamp01(progress),shot=Math.min(2,Math.floor(t*3)),pan=ease(t*3-shot,0,1);
      kit.update(t*FILM_SECONDS);coast.update();
      if(shot===0)s.look([.55-.3*pan,1.72,2.25-.35*pan],[0,1.22,-2.1],60,aspect);
      else if(shot===1){const x=THREE.MathUtils.lerp(-.3,.3,pan);const back=Math.min(1.4,Math.max(0,1.6/s.aspect(aspect)-1)*.8);s.look([x,1.60,.62+back],[x*.5,1.0,-1.40],52,aspect,2.1);}
      else s.look([-.25+.45*pan,1.62,-.55-.35*pan],[.5,1.30,-8],64,aspect);
    }
    pose(0,1);return {scene:s.scene,camera:s.camera,pose,dispose:s.dispose,labels,objects};
  }catch(error){s.dispose();throw error;}
}
