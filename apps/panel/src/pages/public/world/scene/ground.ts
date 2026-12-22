// The snow under everything: drifts, her footprints (worked out in the shader from the way she took), the light
// from a window or from her snow hole, the frozen crack, and thin snow blowing over it.

import {
  BufferGeometry, DoubleSide, Float32BufferAttribute, type IUniform, Mesh, type Scene, ShaderMaterial, UniformsLib, UniformsUtils, Vector2, Vector3,
} from "three";
import { AIR_GLSL, type Air } from "./air";
import { type Drifts, LAND_GLSL, TILT_GLSL } from "./drifts";
import { STEP, TAU, WAY_GLSL } from "./math";

const FAR_AWAY = 1e6;

/** Rings that widen outwards: small triangles at her feet, large ones at the horizon. */
function rounds(rings: number, segs: number, reach: number): BufferGeometry {
  const pos = [0, 0, 0];
  const idx: number[] = [];
  const k = Math.log(reach / 0.8 + 1) / rings;
  for (let i = 1; i <= rings; i++) {
    const r = 0.8 * (Math.exp(i * k) - 1);
    for (let j = 0; j < segs; j++) {
      const a = ((j + (i % 2) * 0.5) / segs) * TAU;
      pos.push(Math.cos(a) * r, 0, Math.sin(a) * r);
    }
  }
  for (let j = 0; j < segs; j++) idx.push(0, 1 + ((j + 1) % segs), 1 + j);
  for (let i = 1; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const next = (j + 1) % segs;
      const a = 1 + (i - 1) * segs + j;
      const b = 1 + (i - 1) * segs + next;
      const c = a + segs;
      const d = b + segs;
      if (i % 2) idx.push(a, b, d, a, d, c);
      else idx.push(a, b, c, b, d, c);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx);
  return g;
}

export function makeGround(scene: Scene, air: Air, drifts: Drifts, from: number, edge: number, small: boolean) {
  const own = {
    her: { value: new Vector3() } as IUniform<Vector3>,
    from: { value: from },
    /** How far north her footprints go (scene z), and the house (or nowhere). */
    north: { value: 0 },
    home: { value: new Vector2(FAR_AWAY, FAR_AWAY) },
    /** Which of the windows are lit: the one to the north, the one beside the door. */
    windows: { value: new Vector2(1, 0) },
    crackZ: { value: FAR_AWAY },
    edgeZ: { value: edge },
    /** A small warm light on the snow: x, z and how strong. */
    glow: { value: new Vector3(0, 0, 0) },
    porch: { value: new Vector3(0, 0, 0) },
    /** Somebody's line of steps to a tree: where it starts (x, z) and how long it is (0: none). */
    strange: { value: new Vector3(0, 0, 0) },
  };
  const uniforms = { ...UniformsUtils.clone(UniformsLib.lights), ...air.u, ...drifts.uniforms, ...own };

  const ground = new Mesh(
    rounds(150, small ? 120 : 176, 14000),
    new ShaderMaterial({
      lights: true,
      side: DoubleSide,
      uniforms,
      vertexShader: `#include <common>
#include <shadowmap_pars_vertex>
varying vec3 w;uniform vec3 her;${LAND_GLSL}
void main(){
  vec3 p=position;p.xz+=her.xz;p.y=land(p.xz);w=p;
  vec3 transformedNormal=normalMatrix*vec3(0.,1.,0.);vec4 worldPosition=vec4(p,1.);
  #include <shadowmap_vertex>
  gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
}`,
      fragmentShader: `#include <common>
#include <packing>
#include <lights_pars_begin>
#include <shadowmap_pars_fragment>
#include <shadowmask_pars_fragment>
varying vec3 w;uniform sampler2D fine,grains;uniform vec3 her,glow,porch,strange;uniform vec2 home,windows;uniform float north,crackZ,edgeZ;
${AIR_GLSL}${WAY_GLSL}${LAND_GLSL}${TILT_GLSL}
// One foot after the other: q.x across the line, q.y along it in steps.
// foot: how far beside the line, half as broad, half as long, and the length of a step.
float tread(vec2 q,vec2 rough,vec4 foot){
  float i=floor(q.y+.5),side=mod(i,2.)*2.-1.;vec2 f=vec2((q.x-side*foot.x)/(foot.y*(1.+.15*step(0.,q.y-i))),(q.y-i)*foot.w/foot.z);
  float r=length(f)+(texture2D(fine,rough*.9).b-.5)*.35;
  return -(1.-smoothstep(.45,1.05,r))*.062+.014*smoothstep(.95,1.2,r)*(1.-smoothstep(1.2,1.75,r));
}
// Her own: the tail drags now and then.
float press(vec2 p){
  float s=-p.y,x=p.x-way(p.y);
  float drag=(1.-smoothstep(.0,.05,abs(x-.03*sin(p.y*2.1))))*smoothstep(.45,.6,texture2D(fine,vec2(.3,p.y*.021)).b)*step(s,-north-.45)*.014;
  if(floor(s/${STEP}+.5)*${STEP}>-north+${STEP}*.5)return -drag;
  return tread(vec2(x,s/${STEP}),p,vec4(.074,.062,.112,${STEP}))-drag;
}
float foreign(vec2 p){
  vec2 q=vec2(p.y-strange.y,(p.x-strange.x)/.62);
  if(q.y<.5||q.y*.62>strange.z)return 0.;
  return tread(q,p,vec4(.095,.078,.15,.44));
}
void main(){
  vec3 v=w-eye;float d=length(v);vec2 px=fwidth(w.xz);float size=max(px.x,px.y);
  vec2 g=tilt(w.xz,w.y);
  vec2 r1=texture2D(fine,w.xz/vec2(7.3,5.1)).rg-.5,r2=texture2D(fine,vec2(w.x*.93+w.z*.2,w.z)/vec2(41.,23.)).rg-.5;
  float calmer=clamp(sun.y*3.4,.4,1.);g+=(r1*.15*exp(-d/26.)+r2*.05*exp(-d/200.))*calmer;
  // her line, step by step near the eye and one thin line far away
  float gap=abs(w.z-her.z),line=0.,deep=0.,across=w.x-way(w.z),wide=max(.2,fwidth(across)*1.4),see=1.-smoothstep(.05,.24,size),e=.012+size*.4;
  if(w.z>north-.6&&w.z<home.y-6.&&abs(across)<3.+size*3.){
    float keep=exp(-gap/750.)*mix(1.,smoothstep(.25,.6,texture2D(fine,vec2(w.z*.006,.7)).b),smoothstep(30.,400.,gap));
    if(see>0.&&abs(across)<.6){
      float c=press(w.xz);g+=vec2(press(w.xz+vec2(e,0.))-c,press(w.xz+vec2(0.,e))-c)/e*keep*see*.8;deep=clamp(-c/.06,0.,1.)*keep*see;
    }
    line=(1.-smoothstep(wide*.45,wide,abs(across)))*clamp(.34/wide+.3,0.,1.)*exp(-gap/3200.)*(1.-see)*step(north,w.z)*(1.-paper);
  }
  if(strange.z>0.&&see>0.&&abs(w.z-strange.y)<.6){
    float c=foreign(w.xz);g+=vec2(foreign(w.xz+vec2(e,0.))-c,foreign(w.xz+vec2(0.,e))-c)/e*see*.6;deep=max(deep,clamp(-c/.06,0.,1.)*see*.8);
  }
  vec3 n=normalize(vec3(-g.x,1.,-g.y));float el=max(sun.y,.08);
  float k=smoothstep(-.1,1.9,1.+(dot(n,sun)/el-1.)*mix(.62,1.5,smoothstep(.09,.33,sun.y)));
  // drifts throw long soft shadows of their own
  float hid=0.;vec2 sd=normalize(sun.xz);float tn=sun.y/length(sun.xz);
  for(int i=0;i<4;i++){float s=7.*pow(2.1,float(i));hid=max(hid,(drift(w.xz+sd*s)-w.y-s*tn)/(s*.05+.12));}
  float cover=1.-clamp(hid,0.,1.)*.75;float mask=mix(1.,getShadowMask(),smoothstep(21.,13.,length(w.xz-her.xz)));
  float inside=smoothstep(edgeZ+30.,edgeZ-40.,w.z)*(1.-paper);cover=mix(cover*mix(1.,mask,min(1.,thrown*1.15)),.55,inside);
  k*=cover;float thrownOn=(1.-mask)*thrown*(1.-inside);float hollow=texture2D(grads,tileA(w.xz)).b-.5;
  vec3 c=mix(shade,lit,clamp(k*1.26-max(hollow,0.)*.7,0.,1.));
  c=mix(c,shade*.96,thrownOn*.9);c=mix(c,shade*.93,deep*.45);c=mix(c,shade*.80,line*.8);
  float graze=pow(1.-clamp(dot(n,-v/d),0.,1.),5.);c=mix(c,mix(low,lit,.4),graze*.22*(1.-wood));
  float toward=pow(max(0.,dot(normalize(v.xz),normalize(sun.xz))),14.);
  c=mix(c,lit*1.08+.03,toward*.34*smoothstep(3.,60.,d)*(1.-wood)*cover*(1.-line));
  // a few grains catch the light
  vec4 gr=texture2D(grains,w.xz*3.1);float tw=fract(gr.a*7.3+dot(v/d,vec3(3.1,5.7,4.3))*2.6);
  c+=(lit*.25+.1)*step(.992,gr.a)*smoothstep(.86,1.,tw)*exp(-d/16.)*cover*(1.-inside)*1.2;
  // light from her windows lies on the snow
  vec2 hp=w.xz-home,wa=(hp-vec2(-.9,-5.6))/vec2(1.5,2.6),wb=(hp-vec2(4.4,-1.2))/vec2(2.4,1.5);
  float warm=windows.x*smoothstep(3.6,5.5,-hp.y)*exp(-dot(wa,wa))+windows.y*smoothstep(2.3,3.8,hp.x)*exp(-dot(wb,wb));
  c=mix(c,c*.55+vec3(.93,.62,.34)*(.35+.65*c.b),clamp(warm,0.,1.)*.62*lamp);
  vec2 gp=w.xz-glow.xy,gq=w.xz-porch.xy;float small=exp(-dot(gp,gp)/1.9)*glow.z+exp(-dot(gq,gq)/2.6)*porch.z;
  c=mix(c,c*.6+vec3(.93,.60,.32)*(.3+.7*c.b),clamp(small,0.,1.)*.75);
  // the frozen crack
  float cz=w.z-crackZ-7.*sin(w.x*.031)-2.2*sin(w.x*.13+1.);
  float ice=(1.-smoothstep(1.1,1.5+size,abs(cz)+(texture2D(fine,w.xz*.05).b-.5)*2.2))*(1.-paper);
  if(ice>0.){
    vec3 rf=reflect(v/d,normalize(vec3(-g.x*.1,1.,-g.y*.1)));float fr=.12+.88*pow(1.-max(rf.y,0.),4.);
    vec3 ic=mix(shade*vec3(.30,.42,.55),sky(rf),fr*.75);ic+=.09*smoothstep(.93,1.,1.-abs(texture2D(fine,w.xz*.11).b-.5)*6.);c=mix(c,ic,ice*.92);
  }
  c=mix(c,c*vec3(.60,.69,.82),inside*.75);
  // thin snow running over the ground
  float run=texture2D(fine,vec2(w.x*.012-time*.11,w.z*.075)).b*texture2D(fine,vec2(w.x*.031-time*.2,w.z*.19+.4)).b;
  c=mix(c,mix(lit,low,.3),smoothstep(.29,.5,run)*.38*(1.-inside)*exp(-d/500.));
  gl_FragColor=vec4(hazed(c,w)+dith(gl_FragCoord.xy),1.);
}`,
    }),
  );
  ground.frustumCulled = false;
  ground.receiveShadow = true;
  scene.add(ground);

  // Two thin sheets of blown snow just above it.
  const sheets = [0.16, 0.42].map((lift, turn) => {
    const m = new Mesh(
      rounds(46, 72, 170),
      new ShaderMaterial({
        side: DoubleSide,
        transparent: true,
        depthWrite: false,
        uniforms: { ...air.u, ...drifts.uniforms, her: own.her, lift: { value: lift }, turn: { value: turn } },
        vertexShader: `varying vec3 w;uniform vec3 her;uniform float lift;${LAND_GLSL}
void main(){vec3 p=position;p.xz+=her.xz;p.y=land(p.xz)+lift;w=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
        fragmentShader: `varying vec3 w;uniform sampler2D fine;uniform vec3 her;uniform float turn;${AIR_GLSL}
void main(){
  float d=distance(w,eye);float a=texture2D(fine,vec2(w.x*.021-time*(.2+turn*.07),w.z*.13+turn*.37)).b;
  float b=texture2D(fine,vec2(w.x*.06-time*.42,w.z*.42+turn*.2)).b,g=texture2D(fine,vec2(w.x*.004-time*.02,w.z*.011)).b;
  float k=smoothstep(.5,.86,a*.62+b*.45)*smoothstep(.42,.66,g);
  k*=smoothstep(1.5,9.,d)*(1.-smoothstep(80.,165.,length(w.xz-her.xz)))*(1.-wood);
  gl_FragColor=vec4(hazed(mix(lit,low,.25),w),k*(.42-turn*.12));
}`,
      }),
    );
    m.frustumCulled = false;
    m.renderOrder = 3 + turn;
    scene.add(m);
    return m;
  });

  return {
    own,
    /** The blown snow is only worth drawing near the ground, in the open. */
    blow(on: boolean) {
      for (const s of sheets) s.visible = on;
    },
  };
}
export type Ground = ReturnType<typeof makeGround>;
