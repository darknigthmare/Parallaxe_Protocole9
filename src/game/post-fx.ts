import * as THREE from 'three';

export type PostQuality = 'low' | 'medium' | 'high';
/** Vignette never removes more than this share of light: a clue in a corner stays readable. */
export const MAX_VIGNETTE = .16;
const VERTEX = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
const BRIGHT = `uniform sampler2D uImage;uniform vec2 uTexel;varying vec2 vUv;
void main(){vec3 c=vec3(0.);for(int i=0;i<4;i++){vec2 o=vec2(float(i&1)*2.-1.,float(i>>1)*2.-1.);c+=min(texture2D(uImage,vUv+o*uTexel).rgb,vec3(6.));}
c*=.25;float l=max(c.r,max(c.g,c.b));gl_FragColor=vec4(c*smoothstep(1.0,2.2,l),1.);}`;
const BLUR = `uniform sampler2D uImage;uniform vec2 uTexel;varying vec2 vUv;
void main(){vec3 c=texture2D(uImage,vUv).rgb*.227;
c+=(texture2D(uImage,vUv+uTexel*1.385).rgb+texture2D(uImage,vUv-uTexel*1.385).rgb)*.316;
c+=(texture2D(uImage,vUv+uTexel*3.231).rgb+texture2D(uImage,vUv-uTexel*3.231).rgb)*.0703;gl_FragColor=vec4(c,1.);}`;
/** Contact shading from depth: ten taps, 35 cm radius, fading out before the far wall. */
const OCCLUSION = `uniform sampler2D uDepth;uniform mat4 uInverse;uniform vec2 uProjection;uniform vec2 uTexel;varying vec2 vUv;
vec3 at(vec2 uv){vec4 p=uInverse*vec4(uv*2.-1.,texture2D(uDepth,uv).r*2.-1.,1.);return p.xyz/p.w;}
void main(){vec2 uv=(floor(vUv/uTexel)+.5)*uTexel;vec3 p=at(uv);float depth=-p.z;if(depth>16.){gl_FragColor=vec4(1.);return;}
vec3 r=at(uv+vec2(uTexel.x,0.))-p,l=p-at(uv-vec2(uTexel.x,0.)),u=at(uv+vec2(0.,uTexel.y))-p,d=p-at(uv-vec2(0.,uTexel.y));
vec3 n=normalize(cross(abs(r.z)<abs(l.z)?r:l,abs(u.z)<abs(d.z)?u:d));
float turn=fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))*6.2832,sum=0.;
for(int i=0;i<10;i++){float f=(float(i)+.5)/10.,a=turn+float(i)*2.39996;
vec2 o=vec2(cos(a),sin(a))*sqrt(f)*.35/max(depth,.35)*uProjection*.5;
vec3 v=at(uv+o)-p;float q=dot(v,v);sum+=max(0.,dot(v,n)-.015*depth*.35-.006)/(q+.012)*step(q,.36);}
gl_FragColor=vec4(vec3(mix(clamp(1.-sum*.060,.42,1.),1.,smoothstep(9.,16.,depth))),1.);}`;
const COMPOSITE = `uniform sampler2D uImage;uniform sampler2D uBloom;uniform sampler2D uOcclusion;uniform vec2 uHalf;uniform float uAmount;uniform float uUseOcclusion;uniform float uAspect;varying vec2 vUv;
void main(){vec3 c=texture2D(uImage,vUv).rgb;
if(uUseOcclusion>0.){float ao=0.;for(int i=0;i<4;i++)ao+=texture2D(uOcclusion,vUv+(vec2(float(i&1),float(i>>1))*2.-1.)*uHalf).r;
c*=mix(1.,ao*.25,uAmount*(1.-smoothstep(.9,2.2,max(c.r,max(c.g,c.b)))));}
c+=texture2D(uBloom,vUv).rgb*.16*uAmount;
c=mix(c,.18*pow(max(c,0.)/.18,vec3(1.06)),uAmount);
vec2 q=(vUv-.5)*vec2(min(uAspect,1.6),1.);c*=1.-${MAX_VIGNETTE.toFixed(2)}*uAmount*smoothstep(.16,.86,dot(q,q));
gl_FragColor=vec4(c,1.);
#include <tonemapping_fragment>
#include <colorspace_fragment>
gl_FragColor.rgb+=(fract(52.9829189*fract(dot(floor(gl_FragCoord.xy),vec2(.06711056,.00583715))))-.5)/255.;}`;

/**
 * Bounded grading. Exposure is fixed on purpose: an adaptive exposure would hide a power cut.
 * No grain, aberration, motion blur, or time-dependent term — nothing can flash.
 */
export function createPostFx(renderer: THREE.WebGLRenderer) {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), stage = new THREE.Scene(), size = new THREE.Vector2();
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
  const quad = new THREE.Mesh(geometry); quad.frustumCulled = false; stage.add(quad);
  const pass = (fragmentShader: string, names: Record<string, unknown>) => new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, depthTest: false, depthWrite: false,
    uniforms: Object.fromEntries(Object.entries(names).map(([k, value]) => [k, { value }])) });
  const bright = pass(BRIGHT, { uImage: null, uTexel: new THREE.Vector2() }), blur = pass(BLUR, { uImage: null, uTexel: new THREE.Vector2() });
  const occlusion = pass(OCCLUSION, { uDepth: null, uInverse: new THREE.Matrix4(), uProjection: new THREE.Vector2(), uTexel: new THREE.Vector2() });
  const composite = pass(COMPOSITE, { uImage: null, uBloom: null, uOcclusion: null, uHalf: new THREE.Vector2(), uAmount: 1, uUseOcclusion: 0, uAspect: 1 });
  let intensity = 0, quality: PostQuality = 'high';
  let targets: { image: THREE.WebGLRenderTarget; a: THREE.WebGLRenderTarget; b: THREE.WebGLRenderTarget; ao: THREE.WebGLRenderTarget | null } | null = null, key = '';
  function release() { if (targets) for (const t of [targets.image, targets.a, targets.b, targets.ao]) { t?.depthTexture?.dispose(); t?.dispose(); } targets = null; key = ''; }
  function prepare() {
    renderer.getDrawingBufferSize(size); const w = Math.max(1, size.x), h = Math.max(1, size.y), next = `${w}x${h}:${quality}`;
    if (targets && next === key) return targets;
    release(); key = next;
    const small = (d: number) => new THREE.WebGLRenderTarget(Math.max(1, Math.round(w / d)), Math.max(1, Math.round(h / d)), { type: THREE.HalfFloatType, depthBuffer: false });
    const image = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: quality === 'high' ? 4 : 2 });
    if (quality === 'high') image.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    return targets = { image, a: small(4), b: small(4), ao: quality === 'high' ? small(2) : null };
  }
  function draw(material: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null) { quad.material = material; renderer.setRenderTarget(target); renderer.render(stage, camera); }
  return {
    get active() { return intensity > 0 && quality !== 'low'; },
    set(next: { intensity?: number; quality?: PostQuality }) {
      if (next.intensity !== undefined) intensity = THREE.MathUtils.clamp(Number.isFinite(next.intensity) ? next.intensity : 0, 0, 1);
      if (next.quality) quality = next.quality;
      if (intensity <= 0 || quality === 'low') release();
    },
    render(scene: THREE.Scene, view: THREE.PerspectiveCamera) {
      const t = prepare();
      try {
        renderer.setRenderTarget(t.image); renderer.render(scene, view);
        bright.uniforms.uImage.value = t.image.texture; bright.uniforms.uTexel.value.set(1 / t.image.width, 1 / t.image.height); draw(bright, t.a);
        for (const spread of [1, 2.2]) {
          blur.uniforms.uImage.value = t.a.texture; blur.uniforms.uTexel.value.set(spread / t.a.width, 0); draw(blur, t.b);
          blur.uniforms.uImage.value = t.b.texture; blur.uniforms.uTexel.value.set(0, spread / t.a.height); draw(blur, t.a);
        }
        if (t.ao) {
          const u = occlusion.uniforms; u.uDepth.value = t.image.depthTexture; u.uInverse.value.copy(view.projectionMatrixInverse);
          u.uProjection.value.set(view.projectionMatrix.elements[0], view.projectionMatrix.elements[5]); u.uTexel.value.set(1 / t.image.width, 1 / t.image.height); draw(occlusion, t.ao);
          composite.uniforms.uOcclusion.value = t.ao.texture; composite.uniforms.uHalf.value.set(1 / t.ao.width, 1 / t.ao.height);
        }
        const u = composite.uniforms; u.uImage.value = t.image.texture; u.uBloom.value = t.a.texture; u.uAmount.value = intensity; u.uUseOcclusion.value = t.ao ? 1 : 0; u.uAspect.value = view.aspect;
        draw(composite, null);
      } finally { renderer.setRenderTarget(null); }
    },
    release,
    dispose() { release(); geometry.dispose(); for (const m of [bright, blur, occlusion, composite]) m.dispose(); },
  };
}
