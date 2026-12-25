/** S10 — original generative score for the menu and the endings. Synthesised here: no file, sample or licence. */
export type Mood='menu'|'won'|'lost';
export type Note={at:number;midi:number;length:number;gain:number};
/** Bars of a slow progression; the last note of a mood tells it apart without words. */
const MOODS:Record<Mood,{bar:number;chords:readonly (readonly number[])[];melody:readonly (number|null)[]}>={
  menu:{bar:7.5,chords:[[38,50,57,62],[34,50,58,65],[36,48,55,63],[33,49,57,64]],melody:[74,null,77,76,null,72,null,69,73,null,null,76]},
  won:{bar:6,chords:[[38,50,57,66],[43,50,59,62],[45,52,57,61],[38,50,57,66]],melody:[78,76,null,74,71,null,73,null,74,null,78,81]},
  lost:{bar:8.5,chords:[[38,50,53,57],[37,49,53,58],[36,48,51,58],[34,46,50,53]],melody:[69,null,null,68,null,null,65,null,null,62,null,null]},
};
export const frequency=(midi:number)=>440*2**((midi-69)/12);
export function barNotes(mood:Mood,bar:number):Note[]{
  const m=MOODS[mood],i=((Math.trunc(bar)%m.chords.length)+m.chords.length)%m.chords.length;
  const pad=m.chords[i].map((midi,k)=>({at:k*.22,midi,length:m.bar+1.6,gain:k===0?.20:.115}));
  const voice=m.melody.slice(i*3,i*3+3).flatMap((midi,k)=>midi===null?[]:[{at:m.bar*(k+.35)/3,midi,length:3.4,gain:.07}]);
  return [...pad,...voice];
}
export class Score{
  private bus:GainNode;private wet:DelayNode;private feedback:GainNode;private tone:BiquadFilterNode;
  private mood:Mood|null=null;private bar=0;private next=0;private level=0;private timer:ReturnType<typeof setInterval>|null=null;
  private live=new Set<OscillatorNode>();
  constructor(private context:AudioContext,output:AudioNode){
    this.bus=context.createGain();this.bus.gain.value=0;this.tone=context.createBiquadFilter();this.tone.type='lowpass';this.tone.frequency.value=1500;
    this.wet=context.createDelay(1);this.wet.delayTime.value=.61;this.feedback=context.createGain();this.feedback.gain.value=.42;
    this.tone.connect(this.bus);this.tone.connect(this.wet);this.wet.connect(this.feedback);this.feedback.connect(this.wet);this.feedback.connect(this.bus);this.bus.connect(output);
  }
  setVolume(volume:number){this.level=Math.min(1,Math.max(0,volume))*.7;this.fade(this.mood?this.level:0,.6);}
  private fade(value:number,time:number){this.bus.gain.setTargetAtTime(value,this.context.currentTime,time);}
  /** `null` fades out: inspected sounds are never masked by music. */
  play(mood:Mood|null){
    if(mood===this.mood)return;this.mood=mood;this.stopNotes(mood?1.2:.8);
    if(!mood){this.fade(0,.5);if(this.timer)clearInterval(this.timer);this.timer=null;return;}
    this.bar=0;this.next=this.context.currentTime+.4;this.fade(this.level,1.2);
    this.schedule();if(!this.timer)this.timer=setInterval(()=>this.schedule(),1000);
  }
  private schedule(){
    if(!this.mood||this.context.state!=='running')return;
    const now=this.context.currentTime;if(this.next<now-1)this.next=now+.1; // A sleeping tab does not replay missed bars.
    while(this.next<now+2.5){for(const note of barNotes(this.mood,this.bar))this.note(note,this.next);this.next+=MOODS[this.mood].bar;this.bar++;}
  }
  private note(n:Note,start:number){
    const c=this.context,g=c.createGain(),t=start+n.at,end=t+n.length,attack=Math.min(1.9,n.length*.35);
    g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(n.gain,t+attack);g.gain.setValueAtTime(n.gain,Math.max(t+attack,end-1.8));g.gain.linearRampToValueAtTime(0,end);g.connect(this.tone);
    let open=2;for(const detune of [-4,5]){const o=c.createOscillator();o.type=n.midi>66?'sine':'triangle';o.frequency.value=frequency(n.midi);o.detune.value=detune;o.connect(g);o.start(t);o.stop(end+.05);this.live.add(o);
      o.onended=()=>{o.disconnect();this.live.delete(o);if(--open===0)g.disconnect();};}
  }
  private stopNotes(after:number){for(const o of this.live)try{o.stop(this.context.currentTime+after*2);}catch{/* Already ended. */}}
  dispose(){if(this.timer)clearInterval(this.timer);this.timer=null;this.mood=null;for(const o of this.live)try{o.stop();}catch{/* Ended. */}this.live.clear();for(const n of [this.bus,this.wet,this.feedback,this.tone])n.disconnect();}
}
