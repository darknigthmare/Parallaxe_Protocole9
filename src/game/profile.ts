/** L20/P24/H18 — device-local service record. Cosmetic rewards only: no clue, hint, seed, name or token. */
import {SELECTABLE_LEVELS,isLevelId,type LevelId} from './levels';
import {FRAGMENTS,type Fragment} from './narration';

export const PROFILE_KEY='parallaxe-profile';
export const PROFILE_FORMAT='parallaxe-profile-v1';
export const MAX_CASES=30;
export type CaseFile={at:number;levelId:LevelId;mode:'campaign'|'single';team:number;loop:number;errors:number;won:boolean;titles:string[]};
export type Profile={format:typeof PROFILE_FORMAT;validated:Record<LevelId,number>;outfit:number;last:string;current:string[];cases:CaseFile[]};
export type Verdict={key:string;levelId:LevelId;correct:boolean;titles:readonly string[];mode:'campaign'|'single';team:number;loop:number;errors:number;phase:string;at:number};

const count=(v:unknown,max=1e6)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?Math.min(v,max):0;
const texts=(v:unknown,n:number)=>Array.isArray(v)?v.filter((t):t is string=>typeof t==='string'&&t.length<=80).slice(-n):[];
export function emptyProfile():Profile{return {format:PROFILE_FORMAT,validated:Object.fromEntries(SELECTABLE_LEVELS.map(id=>[id,0])) as Record<LevelId,number>,outfit:0,last:'',current:[],cases:[]};}
/** Damaged storage gives a clean record, never an unlocked reward. */
export function readProfile(raw:unknown):Profile{
  const p=emptyProfile();if(typeof raw!=='string'||raw.length>60_000)return p;
  try{
    const d=JSON.parse(raw);if(!d||d.format!==PROFILE_FORMAT)return p;
    for(const id of SELECTABLE_LEVELS)p.validated[id]=count(d.validated?.[id]);
    if(typeof d.last==='string')p.last=d.last.slice(0,80);
    p.current=texts(d.current,16);
    if(Array.isArray(d.cases))p.cases=d.cases.filter((c:Record<string,unknown>)=>c&&isLevelId(c.levelId)).slice(-MAX_CASES).map((c:Record<string,unknown>)=>({at:count(c.at,8.64e15),levelId:c.levelId as LevelId,mode:c.mode==='campaign'?'campaign':'single',team:Math.min(4,Math.max(1,count(c.team))),loop:count(c.loop),errors:count(c.errors),won:c.won===true,titles:texts(c.titles,16)}));
    const outfit=count(d.outfit);p.outfit=unlockedOutfits(p).includes(outfit)?outfit:0;
    return p;
  }catch{return emptyProfile();}
}
/** One verdict counts once, even after a reload or a reconnection. */
export function recordVerdict(profile:Profile,v:Verdict):Profile{
  if(!v.key||v.key===profile.last)return profile;
  const next={...profile,last:v.key,validated:{...profile.validated},current:[...profile.current,...v.titles].slice(-16)};
  if(v.correct)next.validated[v.levelId]++;
  if(v.phase==='won'||v.phase==='lost'){
    next.cases=[...profile.cases,{at:v.at,levelId:v.levelId,mode:v.mode,team:v.team,loop:v.loop,errors:v.errors,won:v.phase==='won',titles:next.current}].slice(-MAX_CASES);
    next.current=[];
  }
  return next;
}
export const totalValidated=(p:Profile)=>SELECTABLE_LEVELS.reduce((n,id)=>n+p.validated[id],0);
/** Index = outfit number of the shared avatar palette. Conditions are always displayed. */
export const OUTFIT_RULES:readonly {name:string;condition:string;met:(p:Profile)=>boolean}[]=[
  {name:'Service',condition:'Tenue d’origine.',met:()=>true},
  {name:'Relève de nuit',condition:'3 diagnostics corrects, tous lieux confondus.',met:p=>totalValidated(p)>=3},
  {name:'Terminus',condition:'3 diagnostics corrects au Terminus 09.',met:p=>p.validated.metro>=3},
  {name:'Aile blanche',condition:'3 diagnostics corrects à l’Aile blanche.',met:p=>p.validated.clinic>=3},
  {name:'Observatoire',condition:'3 diagnostics corrects à l’Observatoire 09.',met:p=>p.validated.observatory>=3},
  {name:'Archives',condition:'3 diagnostics corrects au Dépôt d’archives.',met:p=>p.validated.archives>=3},
];
export const unlockedOutfits=(p:Profile)=>OUTFIT_RULES.flatMap((o,i)=>o.met(p)?[i]:[]);
export const unlockedFragments=(p:Profile):Fragment[]=>FRAGMENTS.filter(f=>p.validated[f.levelId]>=f.after);
