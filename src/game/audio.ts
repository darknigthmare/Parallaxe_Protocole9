import type { LevelId } from './levels';
import type { Weather } from './weather';
import { AcousticAudio } from './acoustic-audio';
import { Score, type Mood } from './score';
import type { AcousticFrame, AcousticPose } from './acoustic-state';

/** Original synthesized ambience. No recordings or external audio dependencies. */
export class Atmosphere {
  private context: AudioContext | null = null;
  private observations: AcousticAudio | null = null;
  private master: GainNode | null = null;
  private drone: GainNode | null = null;
  private volume = 0.38;
  private lastStep = 0;
  private enabled = true;
  private location: LevelId = 'hotel';
  private oscillators: OscillatorNode[] = [];
  private airFilter: BiquadFilterNode | null = null;
  private weather: Weather | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private softener: BiquadFilterNode | null = null;
  private trim: GainNode | null = null;
  private score: Score | null = null;
  private mood: Mood | null = null;
  private musicVolume = .5;
  private narrationVolume = .6;
  private comfort = false;
  private speech: (() => void) | null = null;
  private rainGain: GainNode | null = null;
  private surfGain: GainNode | null = null;
  private profiles = {
    hotel: { frequencies: [47, 94.07, 141.03], air: 290, step: [65, 28, .09, .10] },
    metro: { frequencies: [41.2, 82.45, 247.15], air: 720, step: [112, 44, .12, .085] },
    clinic: { frequencies: [52, 104.03, 208.05], air: 440, step: [88, 36, .075, .075] },
    observatory: { frequencies: [32.7, 65.43, 130.81], air: 360, step: [96, 35, .085, .075] },
    archives: { frequencies: [38.9, 77.8, 116.54], air: 640, step: [84, 33, .11, .08] },
    cabin: { frequencies: [36.7, 73.45, 146.83], air: 185, step: [79, 31, .13, .085] },
  };

  async start() {
    if (!this.context) {
      const Ctx = window.AudioContext || (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
      if (!Ctx) return;
      const c = this.context = new Ctx();
      const out = this.master = c.createGain();
      out.gain.value = this.enabled ? this.volume : 0;
      // S11/S12 — everything crosses one limiter; comfort only makes it earlier and darker.
      this.softener = c.createBiquadFilter(); this.softener.type = 'highshelf'; this.softener.frequency.value = 2600;
      this.limiter = c.createDynamicsCompressor(); this.trim = c.createGain();
      out.connect(this.softener).connect(this.limiter).connect(this.trim).connect(c.destination);
      this.applyComfort(true);
      this.score = new Score(c, out); this.score.setVolume(this.musicVolume);
      this.observations = new AcousticAudio(c, out);
      const ambient = this.drone = c.createGain();
      ambient.gain.value = 0.06;
      ambient.connect(out);
      this.profiles[this.location].frequencies.forEach((frequency, i) => {
        const osc = c.createOscillator();
        const gain = c.createGain();
        osc.type = i === 0 ? 'sine' : 'triangle';
        osc.frequency.value = frequency;
        gain.gain.value = 0.2 / (i + 1);
        osc.connect(gain).connect(ambient);
        osc.start();
        this.oscillators.push(osc);
      });
      const length = c.sampleRate * 4;
      const buffer = c.createBuffer(1, length, c.sampleRate);
      const data = buffer.getChannelData(0);
      let last = 0;
      for (let i=0;i<length;i++) { last = (last + Math.random()*0.02-0.01) * 0.985; data[i] = last; }
      const noise = c.createBufferSource(); noise.buffer=buffer; noise.loop=true;
      const filter=this.airFilter=c.createBiquadFilter();filter.type='lowpass';filter.frequency.value=this.profiles[this.location].air;
      const g=c.createGain();g.gain.value=0.8;
      noise.connect(filter).connect(g).connect(ambient);noise.start();
      // Public weather bed: hiss of the archive well, slow surf under the observatory.
      const band=(type:BiquadFilterType,frequency:number)=>{const f=c.createBiquadFilter();f.type=type;f.frequency.value=frequency;const level=c.createGain();level.gain.value=0;noise.connect(f).connect(level).connect(out);return level;};
      this.rainGain=band('highpass',1500);
      const surf=band('lowpass',520),swell=c.createGain(),slow=c.createOscillator(),depth=c.createGain();
      this.surfGain=c.createGain();this.surfGain.gain.value=0;surf.disconnect();surf.gain.value=1;swell.gain.value=.6;slow.frequency.value=.09;depth.gain.value=.4;
      slow.connect(depth).connect(swell.gain);surf.connect(swell).connect(this.surfGain).connect(out);slow.start();
      this.applyWeather();
    }
    if(this.context.state==='suspended') await this.context.resume().catch(()=>{});
    this.score?.play(this.mood);
  }
  setVolume(v:number) {
    this.volume=Math.max(0,Math.min(1,v));
    if(this.master&&this.context)this.master.gain.setTargetAtTime(this.enabled?this.volume:0,this.context.currentTime,0.15);
  }
  setEnabled(enabled:boolean){this.enabled=enabled;this.setVolume(this.volume);if(!enabled)this.observations?.stop();}
  syncObservations(frame:AcousticFrame,pose:AcousticPose){this.observations?.sync(frame,pose,this.enabled&&this.volume>0);}
  stopObservations(){this.observations?.stop();}
  setLocation(location:LevelId) {
    this.location=location;
    const c=this.context;if(!c)return;
    const profile=this.profiles[location];
    this.oscillators.forEach((osc,index)=>osc.frequency.setTargetAtTime(profile.frequencies[index],c.currentTime,.8));
    this.airFilter?.frequency.setTargetAtTime(profile.air,c.currentTime,.8);
  }
  /** Same value for the whole team. Saint-Clair keeps its rain silent here: it is an inspected sound there. */
  setWeather(weather:Weather|null){this.weather=weather;this.applyWeather();}
  private applyWeather(){
    const c=this.context;if(!c)return;
    this.rainGain?.gain.setTargetAtTime(this.location==='archives'?(this.weather?.rain??0)*2.2:0,c.currentTime,1.2);
    this.surfGain?.gain.setTargetAtTime(this.location==='observatory'?.20+(this.weather?.swell??0)*.42:0,c.currentTime,1.2);
  }
  setMusic(mood:Mood|null){this.mood=mood;if(this.context?.state==='running')this.score?.play(mood);}
  setMusicVolume(v:number){this.musicVolume=Math.max(0,Math.min(1,v));this.score?.setVolume(this.musicVolume);}
  setNarrationVolume(v:number){this.narrationVolume=Math.max(0,Math.min(1,v));if(!this.narrationVolume)this.stopBuilding();}
  /** Slower level changes and softer highs. Captions and every inspected sound remain. */
  setComfort(on:boolean){this.comfort=on;this.applyComfort();}
  private applyComfort(initial=false){
    const c=this.context,l=this.limiter,s=this.softener,g=this.trim;if(!c||!l||!s||!g)return;const on=this.comfort;
    const set=(p:AudioParam,v:number)=>{if(initial)p.value=v;else p.setTargetAtTime(v,c.currentTime,.05);};
    set(l.threshold,on?-30:-8);set(l.knee,on?14:4);set(l.ratio,on?8:16);set(l.attack,.003);set(l.release,on?.45:.22);set(s.gain,on?-7:0);
    // Web Audio adds make-up gain to a compressor: cancel it, so quiet sounds keep their level.
    set(g.gain,on?.22:.60);
  }
  stopBuilding(){this.speech?.();this.speech=null;}
  /** S17 — the building murmurs vowels, never words: the subtitle is the text. Not a human or player voice. */
  murmur(line:string){
    const c=this.context;this.stopBuilding();if(!c||!this.master||c.state!=='running'||!this.enabled||!this.narrationVolume)return;
    const vowels=line.toLowerCase().normalize('NFD').match(/[aeiouy]/g)?.slice(0,26)??[];if(!vowels.length)return;
    const formants:Record<string,[number,number]>={a:[720,1240],e:[440,1880],i:[290,2150],o:[420,820],u:[310,760],y:[280,1800]};
    const out=c.createGain(),source=c.createOscillator(),breath=c.createGain();source.type='sawtooth';source.frequency.value=61;breath.gain.value=0;
    const filters=[0,1].map(i=>{const f=c.createBiquadFilter(),g=c.createGain();f.type='bandpass';f.Q.value=7;g.gain.value=i?.35:1;breath.connect(f).connect(g).connect(out);return f;});
    source.connect(breath);out.gain.value=this.narrationVolume*.55;out.connect(this.master);
    let t=c.currentTime+.25;vowels.forEach((v,i)=>{const long=.15+(i%4===3?.13:0);filters.forEach((f,k)=>f.frequency.setTargetAtTime(formants[v][k],t,.035));source.frequency.setTargetAtTime(64-i*.35+(i%3)*3,t,.06);breath.gain.setTargetAtTime(.5,t,.03);breath.gain.setTargetAtTime(.08,t+long*.7,.04);t+=long;});
    breath.gain.setTargetAtTime(0,t,.08);source.start();source.stop(t+.6);
    const release=()=>{source.onended=null;source.disconnect();breath.disconnect();out.disconnect();};source.onended=release;
    this.speech=()=>{try{source.stop();}catch{/* Ended. */}release();};
  }
  tension(level:number){if(this.drone&&this.context)this.drone.gain.setTargetAtTime(0.05+Math.min(1,level)*0.05,this.context.currentTime,2);}
  tone(kind:'signal'|'good'|'bad'|'click'|'step') {
    const c=this.context;if(!c||!this.master)return;
    if(kind==='step'&&c.currentTime-this.lastStep<0.43)return;
    if(kind==='step')this.lastStep=c.currentTime;
    const g=c.createGain();const o=c.createOscillator();
    const t=c.currentTime;
    const values={signal:[660,440,0.18,0.14],good:[390,780,0.6,0.12],bad:[120,42,1.1,0.16],click:[860,680,0.06,0.04],step:this.profiles[this.location].step}[kind];
    o.type=kind==='bad'?'triangle':'sine';
    o.frequency.setValueAtTime(values[0],t);o.frequency.exponentialRampToValueAtTime(values[1],t+values[2]);
    g.gain.setValueAtTime(0.001,t);g.gain.exponentialRampToValueAtTime(values[3],t+0.012);g.gain.exponentialRampToValueAtTime(0.001,t+values[2]);
    o.connect(g).connect(this.master);o.start();o.stop(t+values[2]+0.05);
    o.onended=()=>{o.disconnect();g.disconnect();};
  }
  dispose(){this.stopBuilding();this.score?.dispose();this.score=null;this.limiter=null;this.softener=null;this.trim=null;this.observations?.dispose();this.observations=null;this.context?.close().catch(()=>{});this.context=null;this.oscillators=[];this.airFilter=null;this.master=null;this.drone=null;this.rainGain=null;this.surfGain=null;}
}
