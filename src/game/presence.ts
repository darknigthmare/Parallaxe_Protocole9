/** L19/P22 — opt-in public threat. Same position for the whole team; never an anomaly or an answer. */
import {randomFrom,type Run} from './rules';

export type Watcher={x:number;z:number;yaw:number};
export type PresenceState={phase:'waiting'|'warning'|'active'|'gone';clock:number;at:number;delay:number;x:number;z:number;held:number;contact:boolean};
export type PublicPresence={phase:'warning'|'active'|'gone';x:number;z:number;progress:number;watched:boolean;contact:boolean};
export const PRESENCE={warning:6_000,hold:12_000,speed:.62,reach:.95,startZ:-11.4,maxStep:1_500,cone:Math.cos(.44)} as const;

/** `chance` in [0,1): the case RNG is never consumed, so a seed keeps its anomalies with or without this rule. */
export function createPresence(chance:number,now:number):PresenceState{
  const c=Number.isFinite(chance)?Math.min(.999,Math.max(0,chance)):0;
  return {phase:'waiting',clock:0,at:now,delay:9_000+Math.round(c*11_000),x:0,z:PRESENCE.startZ,held:0,contact:false};
}
/** Facing is public (peers see it); obstacles are ignored so that a team can hold it from anywhere. */
export function watches(w:Watcher,x:number,z:number):boolean{
  const dx=x-w.x,dz=z-w.z,d=Math.hypot(dx,dz);
  return d>.01&&(-Math.sin(w.yaw)*dx-Math.cos(w.yaw)*dz)/d>PRESENCE.cone;
}
/** One bounded step. A late packet cannot make it cross the corridor. */
export function advancePresence(state:PresenceState,now:number,watchers:readonly Watcher[],running=true):PresenceState{
  const dt=Number.isFinite(now)?Math.min(PRESENCE.maxStep,Math.max(0,now-state.at)):0;
  if(!running||state.phase==='gone'||!watchers.length)return {...state,at:Math.max(state.at,Number.isFinite(now)?now:state.at)};
  const next={...state,at:Math.max(state.at,now),clock:state.clock+dt};
  if(next.clock<next.delay)return next;
  if(next.clock<next.delay+PRESENCE.warning)return {...next,phase:'warning'};
  next.phase='active';
  if(watchers.some(w=>watches(w,next.x,next.z))){
    next.held=Math.min(PRESENCE.hold,next.held+dt);
    if(next.held>=PRESENCE.hold)next.phase='gone';
    return next;
  }
  const goal=watchers.reduce((a,b)=>Math.hypot(a.x-next.x,a.z-next.z)<=Math.hypot(b.x-next.x,b.z-next.z)?a:b);
  const dx=goal.x-next.x,dz=goal.z-next.z,d=Math.hypot(dx,dz),step=Math.min(d,PRESENCE.speed*dt/1000);
  if(d>.001){next.x+=dx/d*step;next.z+=dz/d*step;}
  if(d-step<=PRESENCE.reach){next.phase='gone';next.contact=true;}
  return next;
}
export function publicPresence(state:PresenceState|null|undefined,watchers:readonly Watcher[]):PublicPresence|null{
  if(!state||state.phase==='waiting')return null;
  return {phase:state.phase,x:state.x,z:state.z,progress:Math.min(1,state.held/PRESENCE.hold),watched:state.phase==='active'&&watchers.some(w=>watches(w,state.x,state.z)),contact:state.contact};
}
/** About one inspection in two when the team chose this rule. Shared with solo training. */
export function presenceFor(run:Run,now:number):PresenceState|null {
  if(!run.rules?.presence||run.phase!=='inspect')return null;
  const chance=randomFrom(`${run.seed}:presence:${run.loop}`);
  return chance()<.5?createPresence(chance(),now):null;
}
