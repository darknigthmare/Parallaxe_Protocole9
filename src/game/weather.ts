/** Public weather. Same place, seed and passage give the same sky to every inspector; no anomaly is read here. */
import type {LevelId} from './levels';

export type WeatherKind='clear'|'broken'|'shower'|'mist'|'drizzle'|'rain'|'storm';
/** Every number is a 0..1 strength. `phase` only offsets drifting patterns. */
export type Weather=Readonly<{kind:WeatherKind;label:string;cover:number;rain:number;wind:number;mist:number;swell:number;lightning:number;phase:number}>;

const sky=(kind:WeatherKind,label:string,cover:number,rain:number,wind:number,mist:number,swell:number,lightning=0)=>({kind,label,cover,rain,wind,mist,swell,lightning});
/** Observatory cover never exceeds .58: stars and horizon are evidence there and must stay readable. */
const COAST=[
  sky('clear','CIEL DÉGAGÉ, MER PEU AGITÉE',.16,0,.25,.10,.35),
  sky('broken','NUAGES ÉPARS, HOULE MODÉRÉE',.44,0,.50,.16,.60),
  sky('shower','AVERSE AU LARGE, MER AGITÉE',.58,.65,.85,.30,.95,.55),
  sky('mist','BRUME MARINE, MER CALME',.30,0,.12,.72,.18),
];
/** Saint-Clair is always in the rain: only its strength changes. */
const COURTYARD=[
  sky('drizzle','BRUINE',.72,.34,.20,.45,0),
  sky('rain','PLUIE CONTINUE',.86,.66,.45,.30,0),
  sky('storm','FORTE PLUIE, ORAGE LOINTAIN',.97,1,.85,.35,0,.8),
];
/** The archive light well receives the same three kinds of rain. */
const TABLE:Partial<Record<LevelId,readonly Omit<Weather,'phase'>[]>>={observatory:COAST,hotel:COURTYARD,archives:COURTYARD};

function hash(text:string){let h=2166136261;for(let i=0;i<text.length;i++){h^=text.charCodeAt(i);h=Math.imul(h,16777619);}h^=h>>>15;h=Math.imul(h,2246822507);h^=h>>>13;return h>>>0;}

/** `contextKey` is "<room>:<inspector>" online or the local seed; the inspector part is dropped on purpose. */
export function weatherFor(levelId:LevelId,contextKey='menu',loop=0):Weather|null{
  const kinds=TABLE[levelId];if(!kinds)return null;
  const h=hash(`meteo/${contextKey.split(':')[0]}/${levelId}/${Math.trunc(loop)||0}`);
  return {...kinds[h%kinds.length],phase:(h>>>8)%1000/10};
}

/** Slow distant glow: ~.9 s rise, ~2.6 s decay, at least 15 s apart. Never a flash; absent in comfort mode. */
export function distantLightning(weather:Weather|null,time:number,reduceMotion:boolean){
  if(!weather||reduceMotion||weather.lightning<=0||!Number.isFinite(time))return 0;
  const period=19,t=time+weather.phase,n=Math.floor(t/period),start=(hash('eclair'+n)%400)/100,age=t-n*period-start;
  if(age<=0||age>=12)return 0;
  const rise=Math.min(1,age/.9);
  return weather.lightning*.55*rise*rise*(3-2*rise)*Math.exp(-Math.max(0,age-.9)/2.6)*(1-age/12);
}

export const WAVES_GEOMETRY=9;
/** CPU mirror of `seaWaves` in the ocean shader; floating objects therefore ride the visible surface. */
export function seaHeight(x:number,z:number,time:number,weather:Pick<Weather,'swell'|'wind'>){
  let a=1,f=.34,sum=0,total=0;
  for(let i=0;i<WAVES_GEOMETRY;i++){
    const angle=1.15+Math.sin(i*12.9898)*(1.5-weather.wind*.55),dx=Math.cos(angle),dz=Math.sin(angle);
    const phase=(x*dx+z*dz)*f+time*Math.sqrt(9.81*f)*.62+i*1.7,w=Math.exp(Math.sin(phase)-1),drag=w*Math.cos(phase)*a*.22;
    x-=dx*drag;z-=dz*drag;sum+=a*w;total+=a;a*=.80;f*=1.21;
  }
  return (sum/total-.42)*(.35+weather.swell*1.65);
}
