/** Procedural sky, sea, relief and rain. One uniform set per location; all animation runs on the GPU. */
import * as THREE from 'three';
import {distantLightning,seaHeight,WAVES_GEOMETRY,type Weather} from './weather';

export type WeatherQuality='low'|'medium'|'high';
/** Sea level in the local frame of the bay: x along the wall, y up, -z outwards. */
export const SEA_LEVEL=-2.5;
const ROCKS=[[-5.4,-7.2,1.25],[-2.9,-10.5,.8],[6.8,-9.4,1.5],[9.6,-14.5,1.1]] as const;

let noiseData:Uint8Array<ArrayBuffer>|null=null;
const NOISE=48;
/** Tileable two-channel 3D noise: R large shapes, G fine erosion. Computed once per page. */
function noiseTexture(){
  if(!noiseData){
    let seed=9;const random=()=>{seed=Math.imul(seed^seed>>>15,seed|1);seed^=seed+Math.imul(seed^seed>>>7,seed|61);return((seed^seed>>>14)>>>0)/4294967296;};
    const lattice=(n:number)=>{
      const v=Float32Array.from({length:n*n*n},random),at=(x:number,y:number,z:number)=>v[(z%n)*n*n+(y%n)*n+x%n];
      return (x:number,y:number,z:number)=>{
        x*=n;y*=n;z*=n;const i=Math.floor(x),j=Math.floor(y),k=Math.floor(z);let a=x-i,b=y-j,c=z-k;a*=a*(3-2*a);b*=b*(3-2*b);c*=c*(3-2*c);
        const row=(q:number,r:number)=>at(i,q,r)*(1-a)+at(i+1,q,r)*a;
        return (row(j,k)*(1-b)+row(j+1,k)*b)*(1-c)+(row(j,k+1)*(1-b)+row(j+1,k+1)*b)*c;
      };
    };
    const octaves=[4,8,16,12,24].map(lattice),fill=new Float32Array(NOISE**3*2),min=[1,1],max=[0,0];
    for(let i=0;i<NOISE**3;i++){
      const x=i%NOISE/NOISE,y=Math.floor(i/NOISE)%NOISE/NOISE,z=Math.floor(i/NOISE/NOISE)/NOISE,o=octaves.map(f=>f(x,y,z));
      [o[0]*.58+o[1]*.28+o[2]*.14,o[3]*.62+o[4]*.38].forEach((v,c)=>{fill[i*2+c]=v;min[c]=Math.min(min[c],v);max[c]=Math.max(max[c],v);});
    }
    noiseData=Uint8Array.from(fill,(v,i)=>Math.round((v-min[i%2])/(max[i%2]-min[i%2])*255));
  }
  const t=new THREE.Data3DTexture(noiseData,NOISE,NOISE,NOISE);
  t.format=THREE.RGFormat;t.minFilter=t.magFilter=THREE.LinearFilter;t.wrapS=t.wrapT=t.wrapR=THREE.RepeatWrapping;t.unpackAlignment=1;t.needsUpdate=true;return t;
}

const HEAD=/* glsl */`
uniform float uTime,uCover,uRain,uWind,uMist,uSwell,uFlash,uPlanet;
uniform int uSteps,uWaves;
uniform vec3 uMoon;
uniform sampler3D uNoise;
/** Defined for descending or equal bounds, unlike the GLSL built-in. */
float ramp(float a,float b,float x){float t=clamp((x-a)/(abs(b-a)<1e-5?1e-5:b-a),0.,1.);return t*t*(3.-2.*t);}
float hash1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
vec3 hash3(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yxz+33.33);return fract((p.xxy+p.yxx)*p.zyx);}
vec3 horizonColor(){return mix(vec3(.030,.052,.078),vec3(.062,.082,.096),max(uMist,uCover*.6))+uFlash*vec3(.05,.06,.085);}
/** Sky without volume: also the light reflected by water. The moon is a veiled glow, never a disc. */
vec3 skyLight(vec3 d){
  float up=clamp(d.y,0.,1.),m=max(dot(d,uMoon),0.);
  vec3 c=mix(horizonColor(),vec3(.006,.012,.030),pow(up,.42));
  c+=vec3(.17,.21,.26)*(pow(m,14.)*.42+pow(m,90.)*.55)*(1.-uCover*.45);
  return c+uFlash*vec3(.10,.12,.17)*exp(-up*3.5)*(.35+.65*ramp(-.4,.7,d.x));
}
`;
const TAIL=/* glsl */`
#include <tonemapping_fragment>
#include <colorspace_fragment>
`;

const SKY_VERTEX=/* glsl */`
varying vec3 vDir;
void main(){
  vec3 eye=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;vDir=position-eye;
  vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.);
  gl_Position=vec4(p.xy,p.w*.99999,p.w); // Behind everything, whatever the camera far plane.
}`;
const SKY_FRAGMENT=/* glsl */HEAD+`
varying vec3 vDir;
float cloudDensity(vec3 p,bool fine){
  vec3 q=vec3(p.x+uTime*(.012+uWind*.035),p.y,p.z+uTime*.008);
  float h=(p.y-1.15)/.95,shape=texture(uNoise,q*vec3(.155,.34,.155)).r;
  float d=ramp(1.-uCover*.92,1.28-uCover*.80,shape+.10)*ramp(0.,.18,h)*ramp(1.,.42,h);
  if(fine&&d>0.)d-=(1.-d)*.46*texture(uNoise,q*vec3(.78,1.1,.78)+.3).g;
  return max(d,0.);
}
float stars(vec3 d){
  float sum=0.;
  for(int k=0;k<2;k++){
    vec3 p=d*(k==0?58.:104.),cell=floor(p),r=hash3(cell+float(k)*19.);
    float keep=step(k==0?.955:.940,r.x),near=length(fract(p)-(.25+.5*hash3(cell+7.)));
    sum+=keep*(k==0?1.5:.62)*(.4+.6*r.y)*ramp(k==0?.13:.17,0.,near)*(.90+.10*sin(uTime*.7+r.z*40.));
  }
  return sum;
}
void main(){
  vec3 d=normalize(vDir),c=skyLight(d);
  float haze=exp(-max(d.y,0.)*mix(16.,5.,uMist));
  c+=vec3(.80,.88,1.)*stars(d)*(1.-haze)*(1.-uMist*.35);
  if(d.y>.025){
    float from=1.15/d.y,span=min(.95/d.y,7.),stepLength=span/float(uSteps);
    float t=from+stepLength*hash1(gl_FragCoord.xy),clear=1.;vec3 glow=vec3(0.);
    float facing=.35+.65*pow(max(dot(d,uMoon)*.5+.5,0.),3.);
    for(int i=0;i<40;i++){
      if(i>=uSteps||clear<.03)break;
      vec3 p=d*t;float density=cloudDensity(p,uSteps>8);
      if(density>.004){
        float shade=cloudDensity(p+uMoon*.26,false)*(uSteps>8?1.:1.8);if(uSteps>8)shade+=cloudDensity(p+uMoon*.52,false)*.8;
        float lit=exp(-shade*2.6),height=clamp((p.y-1.15)/.95,0.,1.);
        vec3 light=vec3(.30,.36,.43)*lit*facing+vec3(.020,.029,.043)*(.55+height);
        light+=uFlash*vec3(.34,.38,.50)*(.3+.7*exp(-abs(d.x-.35)*2.));
        float a=1.-exp(-density*stepLength*5.2);glow+=clear*a*light;clear*=1.-a;
      }
      t+=stepLength;
    }
    float far=exp(-from*.055);
    c=mix(c,c*clear+glow,far);
  }
  // Rain curtains stay on the open-sea side and near the horizon.
  float veil=texture(uNoise,vec3(d.x*1.9+uTime*.004,.31,uTime*.006)).r*ramp(-.1,.5,d.x);
  float fall=.75+.25*texture(uNoise,vec3(d.x*16.-d.y*3.,d.y*1.2+uTime*.10,.6)).g;
  c=mix(c,horizonColor()*1.35,uRain*ramp(.35,.75,veil)*ramp(.34,.02,d.y)*fall*.75);
  c=mix(c,horizonColor(),d.y<0.?1.:haze*.85);
  c+=(hash1(gl_FragCoord.xy+17.)-.5)/420.; // Dithering of a very dark gradient.
  gl_FragColor=vec4(max(c,0.),1.);
  ${TAIL}
}`;

const WAVES=/* glsl */`
/** xy: slope, z: height. Mirrored by seaHeight() for floating objects. */
vec3 seaWaves(vec2 p,int count,float footprint){
  float a=1.,f=.34,sum=0.,total=0.;vec2 slope=vec2(0.);
  for(int i=0;i<26;i++){
    if(i>=count)break;
    float n=float(i),angle=1.15+sin(n*12.9898)*(1.5-uWind*.55);vec2 dir=vec2(cos(angle),sin(angle));
    float phase=dot(p,dir)*f+uTime*sqrt(9.81*f)*.62+n*1.7,w=exp(sin(phase)-1.),d=w*cos(phase);
    p-=dir*d*a*.22;sum+=a*w;
    slope+=dir*d*a*f*exp(-footprint*f)*(1.+n*.055);total+=a;a*=.80;f*=1.21;
  }
  float strength=.35+uSwell*1.65;
  return vec3(slope*strength/4.6,(sum/total-.42)*strength);
}`;
const SEA_VERTEX=/* glsl */HEAD+WAVES+`
varying vec3 vPos,vEye;varying float vHeight;
void main(){
  vec3 p=position;vHeight=seaWaves(p.xz,${WAVES_GEOMETRY},0.).z;p.y+=vHeight;
  vPos=p;vEye=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
}`;
const SEA_FRAGMENT=/* glsl */HEAD+WAVES+`
uniform sampler2D uRelief;uniform vec3 uRocks[4];uniform vec4 uPlanetSphere;
varying vec3 vPos,vEye;varying float vHeight;
vec2 rainRings(vec2 p){
  vec2 sum=vec2(0.);
  for(int k=0;k<2;k++){
    vec2 q=p*(k==0?1.7:2.9)+float(k)*7.3,cell=floor(q);float r=hash1(cell+float(k)*3.),age=fract(uTime*.8+r);
    vec2 v=fract(q)-(.3+.4*vec2(hash1(cell+1.7),hash1(cell+9.1)));float l=length(v),ring=l-age*.42;
    sum+=v/max(l,.01)*sin(ring*46.)*exp(-ring*ring*420.)*(1.-age);
  }
  return sum;
}
void main(){
  vec3 view=vEye-vPos;float dist=length(view);vec3 V=view/dist;
  vec3 w=seaWaves(vPos.xz,uWaves,dist*.0055);
  vec2 slope=w.xy;if(uRain>.01&&dist<30.)slope+=rainRings(vPos.xz)*uRain*.22*exp(-dist*.09);
  vec3 N=normalize(vec3(-slope.x,1.,-slope.y));
  float facing=max(dot(N,V),.02),F=.02+.98*pow(1.-facing,5.);F*=1./(1.+dist*.006);
  vec3 R=reflect(-V,N);R.y=abs(R.y)+.015;R=normalize(R);
  vec3 mirror=skyLight(R);
  float cloud=texture(uNoise,vec3(R.xz/(R.y+.28)*.17+uTime*.004,.5)).r;
  mirror=mix(mirror,mirror*.55+vec3(.045,.056,.070),ramp(1.-uCover*.9,1.25-uCover*.8,cloud+.1)*.75);
  if(uPlanet>.5){ // The private planet is reflected only for the witness who sees it.
    vec3 q=vPos-uPlanetSphere.xyz;float b=dot(q,R),h=b*b-dot(q,q)+uPlanetSphere.w*uPlanetSphere.w;
    if(h>0.&&b<0.)mirror=mix(mirror,vec3(.22,.30,.32),ramp(0.,30.,h)*.8);
  }
  // Deep colour, light through crests, then the broad moon path.
  float crest=ramp(.05,.9,vHeight/(.35+uSwell*1.65)*2.2+length(slope)*.4);
  vec3 body=vec3(.004,.017,.024)+vec3(.010,.060,.062)*crest*(.45+.55*pow(max(dot(V,-uMoon)*.5+.5,0.),2.));
  vec3 color=mix(body,mirror,F);
  vec3 H=normalize(V+uMoon);float rough=mix(.10,.24,clamp(dist*.022+uRain*.2,0.,1.)),a2=rough*rough*rough*rough,nh=max(dot(N,H),0.);
  float D=a2/(3.1416*pow(nh*nh*(a2-1.)+1.,2.));
  color+=vec3(.62,.72,.82)*min(D*.017,1.25)*(1.-uCover*.62)*(1.-uMist*.45);
  // Foam: breaking crests, the relief shoreline and the near rocks.
  float grain=texture(uNoise,vec3(vPos.xz*.42+slope*.3,uTime*.025)).g*.62+texture(uNoise,vec3(vPos.xz*1.35-uTime*.012,.7)).g*.38;
  float breaking=ramp(.34,.72,length(slope))*uSwell;
  vec2 uv=vec2((vPos.x+62.)/124.,(-vPos.z-18.)/27.);
  float ground=uv.y>0.&&uv.y<1.?texture2D(uRelief,uv).r*9.-4.5:-4.5,pulse=sin(uTime*.55+vPos.x*.35)*.14;
  float shore=ramp(-1.15+pulse,-.12,ground-vHeight*.5);
  for(int i=0;i<4;i++){float r=length(vPos.xz-uRocks[i].xy)-uRocks[i].z;shore=max(shore,ramp(1.1+pulse*2.,.0,r)*.9);}
  float foam=ramp(1.02-max(breaking*.62,shore*.62),1.34-max(breaking*.50,shore*.58),grain+.22);
  color=mix(color,vec3(.125,.165,.190)*(1.+uFlash)*(.55+.6*grain),foam*.72);
  float haze=1.-exp(-dist*(.012+uMist*.030+uRain*.010));
  color=mix(color,horizonColor(),clamp(haze,0.,.97));
  gl_FragColor=vec4(max(color,0.),1.);
  ${TAIL}
}`;

const RELIEF_VERTEX=/* glsl */`
varying vec3 vPos,vEye,vNormal2;
void main(){vPos=position;vNormal2=normal;
  vec4 w=modelMatrix*vec4(position,1.);vEye=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*w;}`;
const RELIEF_FRAGMENT=/* glsl */HEAD+`
uniform float uNear;
varying vec3 vPos,vEye,vNormal2;
void main(){
  vec3 N=normalize(vNormal2);float dist=length(vEye-vPos);vec3 V=(vEye-vPos)/dist;
  float grain=texture(uNoise,vPos*mix(.21,.9,uNear)).g,bands=texture(uNoise,vec3(vPos.x*.05,vPos.y*.55+grain*.18,vPos.z*.05)).r;
  N=normalize(N+(grain-.5)*vec3(.9,.35,.9)*.8);
  vec3 rock=mix(vec3(.10,.115,.125),vec3(.21,.215,.205),bands*.6+grain*.4);
  rock=mix(rock,vec3(.085,.115,.095),ramp(.62,.88,N.y)*(1.-uNear)*.8);
  float wet=ramp(${(SEA_LEVEL+1.1).toFixed(2)},${(SEA_LEVEL+.2).toFixed(2)},vPos.y);rock*=1.-wet*.55;
  float light=max(dot(N,uMoon),0.),side=pow(1.-max(dot(N,V),0.),3.);
  vec3 c=rock*(light*vec3(.95,1.08,1.22)*(1.-uCover*.45)+vec3(.13,.17,.22)*(.6+.4*N.y)+uFlash*vec3(.5,.55,.7));
  c+=side*vec3(.020,.028,.036)+wet*pow(max(dot(reflect(-V,N),uMoon),0.),18.)*vec3(.30,.35,.40);
  // Haze is capped: the terrestrial outline is evidence in every weather.
  float haze=min(.66,1.-exp(-dist*(.005+uMist*.022+uRain*.006)));
  gl_FragColor=vec4(mix(c,horizonColor(),haze),1.);
  ${TAIL}
}`;

const RAIN_VERTEX=/* glsl */`
uniform float uTime,uRain,uWind,uFall,uOpacity;uniform vec3 uBox;
attribute vec3 seed;attribute float tip;varying float vAlpha;
void main(){
  float speed=uFall*(.8+.4*seed.z),y=fract(seed.y-uTime*speed/uBox.y);
  vec3 p=vec3((seed.x-.5)*uBox.x,(y-.5)*uBox.y,(seed.z-.5)*uBox.z);
  float streak=tip*(.16+uRain*.22);p.y+=streak;p.x+=(p.y+uBox.y*.5)*uWind*.10;
  vAlpha=uOpacity*uRain*(.10+.16*fract(seed.x*17.+seed.y*9.))*(1.-tip*.8);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
}`;
const RAIN_FRAGMENT=/* glsl */`
varying float vAlpha;
void main(){gl_FragColor=vec4(.56,.68,.76,vAlpha);
  ${TAIL}
}`;

const FLAT_VERTEX=/* glsl */`
varying vec2 vUv;varying vec3 vPos,vEye;
void main(){vUv=uv;vPos=position;vEye=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
/** Saint-Clair courtyard behind wet glass: ray-traced depth layers, drops which bend them, running trails. */
const COURTYARD_FRAGMENT=/* glsl */HEAD+`
varying vec2 vUv;varying vec3 vPos,vEye;
float box2(vec2 p,vec2 c,vec2 h){vec2 q=abs(p-c)-h;return ramp(.02,-.02,max(q.x,q.y));}
vec3 courtyard(vec2 at,vec2 tilt){
  // The same view direction reaches each layer at its own depth: moving reveals parallax.
  vec2 far=at+tilt*5.5,mid=at+tilt*3.2;
  float sky=texture(uNoise,vec3(far.x*.10+uTime*(.004+uWind*.010),far.y*.17,.2+uTime*.003)).r*.65+texture(uNoise,vec3(far*.33+uTime*.006,.7)).g*.35;
  vec3 c=mix(vec3(.040,.074,.088),vec3(.125,.165,.175),ramp(.25,.85,sky)*(.5+uCover*.5));
  c+=uFlash*vec3(.16,.19,.24)*ramp(-1.,2.,far.y);
  float facade=max(box2(far,vec2(-1.9,-.9),vec2(1.25,2.0)),box2(far,vec2(2.0,-.7),vec2(1.15,2.5)));
  c=mix(c,vec3(.022,.036,.042)+uFlash*.03,facade*.92);
  // Empty, unlit openings: regular masonry, no lamp or figure which could be taken for a sign.
  vec2 g=fract(far*vec2(1.7,1.15)+vec2(.2,.1))-.5;c=mix(c,vec3(.046,.068,.074),facade*ramp(.02,-.02,max(abs(g.x)-.16,abs(g.y)-.27))*.8);
  // Wet paving: compressed perspective and widening rings.
  float ground=-1.02-mid.y;
  if(ground>0.){
    float depth=1./(ground+.16);vec2 q=vec2(mid.x*depth*.55,depth*1.3);float rings=0.;
    for(int k=0;k<2;k++){vec2 s=q*(k==0?2.1:3.6)+float(k)*5.,cell=floor(s);float r=hash1(cell),age=fract(uTime*(.7+r*.3)+r*7.),l=length(fract(s)-.5);
      rings+=ramp(.05,.0,abs(l-age*.42))*(1.-age);}
    c=mix(vec3(.030,.046,.052),vec3(.105,.140,.150),ramp(.35,.75,texture(uNoise,vec3(q*.21,.4)).r))+rings*uRain*.050+uFlash*.03;
  }
  // Four sheets of falling rain, from the far wall to the sill.
  for(int k=0;k<4;k++){
    float n=float(k),s=9.+n*7.;vec2 q=at+tilt*(.5+n*1.2);q.x+=q.y*uWind*.16;q*=vec2(s,s*.13);
    float column=floor(q.x),r=hash1(vec2(column,n));q.y+=uTime*(1.5+r*.8)+r*13.;
    float drop=step(1.-uRain*.62,hash1(vec2(column,floor(q.y)+n*31.)));
    c+=vec3(.13,.17,.185)*drop*ramp(.16,.0,abs(fract(q.x)-.5))*ramp(0.,.55,fract(q.y))*ramp(1.,.7,fract(q.y))*(.65-n*.11);
  }
  return mix(c,vec3(.090,.122,.130),uMist*.28);
}
/** xy: lens offset, z: coverage. */
vec3 beads(vec2 p,float size,float n){
  vec2 q=p*size,cell=floor(q);vec3 r=hash3(vec3(cell,n));float life=fract(uTime*(.018+.02*r.z)+r.x);
  float radius=(.10+.20*r.y)*ramp(0.,.15,life)*ramp(1.,.8,life)*step(r.z,.30+uRain*.5);
  vec2 v=fract(q)-(.32+.36*r.xy);v.y*=.86;float l=length(v);
  return radius<.02?vec3(0.):vec3(v/radius,1.)*ramp(radius,radius*.72,l);
}
vec3 runner(vec2 p){
  vec2 q=p*vec2(5.5,1.);float col=floor(q.x),r=hash1(vec2(col,4.)),t=uTime*(.045+.075*r)*(.4+uRain)+r*9.;
  float wobble=sin(p.y*7.+r*30.)*.13+sin(p.y*17.+r*11.)*.05,x=fract(q.x)-.5-wobble,head=fract(p.y*.52+t),on=step(r,.35+uRain*.5);
  float body=ramp(.17,.09,length(vec2(x,(head-.12)*3.6)))*on;
  float trail=ramp(.10,.03,abs(x))*ramp(.12,.18,head)*ramp(.85,.2,head)*on;
  return vec3(vec2(x*6.,(head-.12)*14.)*body+vec2(x*5.,0.)*trail,max(body,trail*.55));
}
void main(){
  vec3 ray=normalize(vPos-vEye);vec2 tilt=clamp(ray.xy/max(abs(ray.z),.22),-2.2,2.2)*.42;
  vec3 lens=beads(vPos.xy,17.,1.)+beads(vPos.xy+3.1,31.,2.)*.8+runner(vPos.xy);
  float cover=clamp(lens.z,0.,1.);
  vec3 c=courtyard(vPos.xy-lens.xy*.30*cover,tilt*(1.-cover*1.7));
  c*=1.+cover*(.20-.35*clamp(lens.y*.5+.5,0.,1.)+.45*ramp(.2,.9,lens.y));
  c+=cover*ramp(.72,1.,-lens.x*.45+lens.y*.62)*vec3(.13,.16,.17);
  float edge=ramp(0.,.16,min(min(vUv.x,1.-vUv.x),min(vUv.y,1.-vUv.y)));
  c=mix(vec3(.085,.110,.116),c,.72+.28*edge); // Condensation along the frame.
  gl_FragColor=vec4(c*1.25,1.);
  ${TAIL}
}`;

const PLANET_FRAGMENT=/* glsl */HEAD+`
varying vec3 vPos,vEye,vNormal2;
void main(){
  vec3 N=normalize(vPos),V=normalize(vEye-vPos);float rim=1.-max(dot(normalize(vNormal2),V),0.);
  vec3 q=N*.55+.5;float warp=texture(uNoise,q*1.7).g-.5,land=texture(uNoise,q*.72+warp*.07).r*.7+texture(uNoise,q*2.4).g*.3;
  vec3 c=mix(vec3(.020,.085,.150),vec3(.045,.165,.225),texture(uNoise,q*1.1).r);
  vec3 soil=mix(vec3(.17,.21,.13),vec3(.36,.33,.23),texture(uNoise,q*3.1).g);
  float coast=ramp(.53,.57,land);c=mix(c,soil,coast);c=mix(c,vec3(.60,.65,.66),ramp(.72,.86,abs(N.y)+warp*.35)*.85);
  vec3 s=vec3(q.x+uTime*.0009,q.y*2.6,q.z)+warp*.16;float cloud=ramp(.50,.80,texture(uNoise,s*1.05).r*.62+texture(uNoise,s*3.2).g*.38);
  c=mix(c,vec3(.68,.73,.75),cloud*.82);
  // Wide day side: the disc stays unmistakable in every weather and quality.
  float day=ramp(-.45,.55,dot(N,normalize(vec3(-.45,.45,.77))));c*=.30+1.05*day;
  c+=vec3(.10,.24,.36)*pow(rim,3.2)*(.35+.65*day);
  gl_FragColor=vec4(c,1.);
  ${TAIL}
}`;

/** Still indoor water struck by drops: refraction to a tiled floor, room light reflections, exact depth. */
const BASIN_FRAGMENT=/* glsl */HEAD+`
uniform vec2 uSize;uniform vec3 uTint,uLamp;uniform float uLampPower;
varying vec2 vUv;varying vec3 vPos,vEye;
void main(){
  vec2 p=vUv*uSize,slope=vec2(0.);float crown=0.;
  slope+=vec2(cos(p.x*5.1+uTime*.7+p.y*2.),cos(p.y*4.3-uTime*.6+p.x*1.7))*.010;
  for(int k=0;k<4;k++){
    float n=float(k);vec2 q=p*(1.15+n*.75)+n*3.7;
    for(int j=0;j<4;j++){ // Rings cross cell borders, therefore visit the four closest cells.
      vec2 cell=floor(q-.5)+vec2(float(j%2),float(j/2));float r=hash1(cell+n*17.),age=fract(uTime*(.38+.16*r)+r*5.);
      vec2 at=cell+.25+.5*vec2(hash1(cell+3.1),hash1(cell+8.6)),v=q-at;float l=length(v),ring=l-age*.95;
      float on=step(hash1(cell+floor(uTime*(.38+.16*r)+r*5.)),.22+uRain*.72);
      slope+=on*v/max(l,.02)*sin(ring*23.)*exp(-ring*ring*60.)*(1.-age)*(1.-age)*.30;
      crown+=on*ramp(.09,0.,l)*ramp(.12,0.,age);
    }
  }
  vec3 V=normalize(vEye-vPos),N=normalize(vec3(-slope.x,1.,slope.y));
  float F=.02+.98*pow(1.-max(dot(N,V),.03),5.);
  vec2 deep=p-V.xz*vec2(1.,-1.)/max(V.y,.25)*.30-slope*.9,tile=abs(fract(deep*3.1)-.5);
  float joint=ramp(.44,.48,max(tile.x,tile.y)),stain=texture(uNoise,vec3(deep*.23,.3)).r;
  // Caustics: ridges of two drifting noise fields.
  float ca=1.-abs(texture(uNoise,vec3(deep*.52+slope*.9,uTime*.045)).g*2.-1.),cb=1.-abs(texture(uNoise,vec3(deep*.47+4.,uTime*.038+.5)).g*2.-1.);
  vec3 bed=mix(vec3(.022,.055,.056),vec3(.060,.100,.092),stain)*(1.-joint*.55);
  bed+=vec3(.10,.17,.16)*pow(min(ca,cb),7.)*uLampPower;bed*=uTint*(.35+.65*uLampPower);
  vec3 R=reflect(-V,N),toLamp=normalize(uLamp-vPos);
  vec3 room=mix(vec3(.022,.032,.036),vec3(.115,.150,.160),ramp(.55,.98,R.y))*(.25+.75*uLampPower)*uTint+uFlash*.05;
  vec3 c=mix(bed,room,F)+uTint*vec3(.75,.85,.85)*pow(max(dot(R,toLamp),0.),240.)*1.6*uLampPower+crown*.22*(.3+.7*uLampPower);
  gl_FragColor=vec4(c,1.);
  ${TAIL}
}`;

/** One owner for uniforms, shaders and the noise volume used by a location. */
export function createWeatherKit(){
  const noise=noiseTexture();let weather:Weather|null=null,reduceMotion=false,disposed=false;
  const uniforms={uTime:{value:0},uCover:{value:.4},uRain:{value:0},uWind:{value:.3},uMist:{value:.1},uSwell:{value:.4},uFlash:{value:0},uPlanet:{value:0},
    uSteps:{value:28},uWaves:{value:20},uMoon:{value:new THREE.Vector3(-.60,.40,-.69).normalize()},uNoise:{value:noise}};
  function material(vertexShader:string,fragmentShader:string,extra:Record<string,THREE.IUniform>={},options:THREE.ShaderMaterialParameters={}){
    return new THREE.ShaderMaterial({vertexShader,fragmentShader,uniforms:{...uniforms,...extra},fog:false,...options});
  }
  const rains:{geometry:THREE.BufferGeometry;count:number}[]=[];
  function rain(count:number,size:[number,number,number],fall=9,opacity=1){
    const seeds=new Float32Array(count*6),tips=new Float32Array(count*2),geometry=new THREE.BufferGeometry();
    for(let i=0;i<count;i++){const s=[1,2,3].map(k=>{const v=Math.sin(i*12.9898+k*78.233)*43758.5453;return v-Math.floor(v);});seeds.set([...s,...s],i*6);tips[i*2+1]=1;}
    geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(count*6),3));
    geometry.setAttribute('seed',new THREE.BufferAttribute(seeds,3));geometry.setAttribute('tip',new THREE.BufferAttribute(tips,1));
    const lines=new THREE.LineSegments(geometry,material(RAIN_VERTEX,RAIN_FRAGMENT,{uFall:{value:fall},uOpacity:{value:opacity},uBox:{value:new THREE.Vector3(...size)}},{transparent:true,depthWrite:false}));
    lines.frustumCulled=false;lines.name='Pluie';rains.push({geometry,count});return lines;
  }
  function flat(name:string,w:number,h:number,m:THREE.Material){const o=new THREE.Mesh(new THREE.PlaneGeometry(w,h),m);o.name=name;return o;}
  return {uniforms,material,rain,
    courtyard:(w:number,h:number)=>flat('Cour de Saint-Clair — pluie en mouvement',w,h,material(FLAT_VERTEX,COURTYARD_FRAGMENT)),
    planet:(r:number)=>new THREE.Mesh(new THREE.SphereGeometry(r,64,40),material(RELIEF_VERTEX,PLANET_FRAGMENT)),
    /** Opening to the same clouds, seen from below. */
    skyPane(w:number,d:number){const o=flat('Ciel du puits',w,d,material(SKY_VERTEX,SKY_FRAGMENT,{},{side:THREE.DoubleSide,depthWrite:false}));o.geometry.rotateX(Math.PI/2);o.renderOrder=-10;return o;},
    /** Horizontal water; its geometry is already lying down so that shader space has y up. */
    basin(w:number,d:number,lamp:THREE.Vector3){
      const m=material(FLAT_VERTEX,BASIN_FRAGMENT,{uSize:{value:new THREE.Vector2(w,d)},uTint:{value:new THREE.Color(1,1,1)},uLamp:{value:lamp},uLampPower:{value:1}});
      const o=flat('Bassin du puits de pluie',w,d,m);o.geometry.rotateX(-Math.PI/2);return o;
    },
    setWeather(next:Weather|null,comfort=false){
      weather=next;reduceMotion=comfort;if(!next)return;
      uniforms.uCover.value=next.cover;uniforms.uRain.value=next.rain;uniforms.uWind.value=next.wind;uniforms.uMist.value=next.mist;uniforms.uSwell.value=next.swell;
      for(const r of rains)r.geometry.setDrawRange(0,next.rain>0?r.count*2:0);
    },
    /** Fewer samples only: clouds, waves and rain keep the same positions. */
    setQuality(q:WeatherQuality){uniforms.uSteps.value=q==='high'?30:q==='medium'?16:6;uniforms.uWaves.value=q==='high'?22:q==='medium'?15:8;},
    update(time:number){uniforms.uTime.value=(weather?.phase??0)*3+time;uniforms.uFlash.value=distantLightning(weather,time,reduceMotion);},
    seaAt:(x:number,z:number)=>weather?seaHeight(x,z,uniforms.uTime.value,weather):0,
    /** Meshes, geometries and materials belong to the location root; only the shared volume is released here. */
    dispose(){if(disposed)return;disposed=true;noise.dispose();}
  };
}
export type WeatherKit=ReturnType<typeof createWeatherKit>;

/** Fixed coastline: a headland on the left and centre, open sea to the right. */
export function reliefHeight(x:number,z:number){
  const depth=(-z-18)/27;let ridge=0,a=1,f=.085;
  for(let i=0;i<5;i++){const n=Math.sin(x*f*1.7+i*2.3+Math.sin(z*f*1.3+i)*1.4)*Math.cos(z*f*2.1-i*1.9+Math.sin(x*f*.9)*1.2);ridge+=(1-Math.abs(n))*a;a*=.48;f*=2.07;}
  ridge/=1.92;
  const along=THREE.MathUtils.smoothstep(27-x,0,24)*(.72+.28*Math.cos(x*.075+.6)),across=THREE.MathUtils.smoothstep(depth,.02,.55)*THREE.MathUtils.smoothstep(1.12-depth,0,.4);
  return SEA_LEVEL-1.6+along*across*(2.1+ridge*ridge*8.2);
}
/** Everything beyond the O9 bay, except the private planet. */
export function createCoast(kit:WeatherKit,planet:THREE.Vector4){
  const root=new THREE.Group();root.name='O9 — relief terrestre nocturne';
  const add=(name:string,g:THREE.BufferGeometry,m:THREE.Material,parent:THREE.Object3D=root)=>{const o=new THREE.Mesh(g,m);o.name=name;parent.add(o);return o;};
  // Western hemisphere only. No depth write: the planet and the relief always stand in front.
  const sky=add('O9 — ciel et nuages volumétriques',new THREE.SphereGeometry(50,40,24,0,Math.PI),kit.material(SKY_VERTEX,SKY_FRAGMENT,{},{side:THREE.BackSide,depthWrite:false}));
  sky.rotation.y=Math.PI;sky.renderOrder=-10;sky.frustumCulled=false;
  const W=124,D=27,NX=150,NZ=46,relief=new THREE.PlaneGeometry(W,D,NX,NZ);relief.rotateX(-Math.PI/2);relief.translate(0,0,-18-D/2);
  const at=relief.attributes.position;for(let i=0;i<at.count;i++)at.setY(i,reliefHeight(at.getX(i),at.getZ(i)));relief.computeVertexNormals();
  const reliefMaterial=(near:number)=>kit.material(RELIEF_VERTEX,RELIEF_FRAGMENT,{uNear:{value:near}});
  add('O9 — cap terrestre',relief,reliefMaterial(0));
  const shoreW=256,shoreD=64,shore=new Uint8Array(shoreW*shoreD);
  for(let j=0;j<shoreD;j++)for(let i=0;i<shoreW;i++)shore[j*shoreW+i]=THREE.MathUtils.clamp((reliefHeight(((i+.5)/shoreW-.5)*W,-18-(j+.5)/shoreD*D)-SEA_LEVEL+4.5)/9,0,1)*255;
  const shoreMap=new THREE.DataTexture(shore,shoreW,shoreD,THREE.RedFormat);shoreMap.minFilter=shoreMap.magFilter=THREE.LinearFilter;shoreMap.unpackAlignment=1;shoreMap.needsUpdate=true;
  const rockMaterial=reliefMaterial(1);
  ROCKS.forEach(([x,z,r],index)=>{
    const g=new THREE.SphereGeometry(r,36,24),p=g.attributes.position;
    for(let i=0;i<p.count;i++){const a=p.getX(i)/r,b=p.getY(i)/r,c=p.getZ(i)/r,k=.80+.20*Math.sin(a*4.1+index*2)*Math.cos(c*3.7-b*2.3)+.09*Math.sin(b*9+a*7+index);p.setXYZ(i,x+a*r*k*1.15,SEA_LEVEL-.10+b*r*k*.78,z+c*r*k);}
    g.computeVertexNormals();add('O9 — récif '+(index+1),g,rockMaterial);
  });
  // Columns fan out and rows stretch with distance: near-constant triangle size on screen.
  const cols=120,rows=100,v:number[]=[],indices:number[]=[];
  for(let j=0;j<=rows;j++){const d=.9+61*(j/rows)**2.1;for(let i=0;i<=cols;i++)v.push((i/cols-.5)*2*(7+d*1.75),SEA_LEVEL,-d);}
  for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){const a=j*(cols+1)+i,b=a+cols+1;indices.push(a,a+1,b,a+1,b+1,b);}
  const sea=new THREE.BufferGeometry();sea.setAttribute('position',new THREE.Float32BufferAttribute(v,3));sea.setIndex(indices);
  add('O9 — mer',sea,kit.material(SEA_VERTEX,SEA_FRAGMENT,{uRelief:{value:shoreMap},uRocks:{value:ROCKS.map(r=>new THREE.Vector3(...r))},uPlanetSphere:{value:planet}},{side:THREE.DoubleSide})).frustumCulled=false;
  // Fixed channel buoy: a steady lamp, so its light cannot be read as a signal.
  const buoy=new THREE.Group();buoy.name='O9 — bouée du chenal';root.add(buoy);
  const paint=new THREE.MeshStandardMaterial({color:0x8a4a35,roughness:.6}),lamp=new THREE.MeshBasicMaterial({color:0xffc27a,fog:false});
  add('Flotteur',new THREE.CylinderGeometry(.42,.52,.45,20),paint,buoy);
  add('Mât',new THREE.CylinderGeometry(.05,.16,1.15,10),paint,buoy).position.y=.75;
  add('Feu fixe',new THREE.SphereGeometry(.10,14,10),lamp,buoy).position.y=1.40;
  const rain=kit.rain(900,[17,9,11],8.5);rain.position.set(0,1,-6.6);root.add(rain);
  function update(){
    const x=3.4,z=-15,e=.45,h=kit.seaAt(x,z);buoy.position.set(x,SEA_LEVEL+h+.05,z);
    buoy.rotation.set((kit.seaAt(x,z+e)-kit.seaAt(x,z-e))/(2*e)*.6,0,-(kit.seaAt(x+e,z)-kit.seaAt(x-e,z))/(2*e)*.6);
  }
  return {root,update,dispose(){shoreMap.dispose();}};
}
