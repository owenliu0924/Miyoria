// The sky over her: the dome with its thin cloud, sun or moon, the stars, and the forest far away as a dark
// line that grows as she walks.

import {
  BackSide, BufferGeometry, CylinderGeometry, DoubleSide, Float32BufferAttribute, Mesh, type PerspectiveCamera, Points, type Scene, ShaderMaterial,
  SphereGeometry, Vector3,
} from "three";
import { AIR_GLSL, type Air } from "./air";
import type { Drifts } from "./drifts";
import { lerp, smooth } from "./math";

function starField(rnd: () => number): BufferGeometry {
  const pos: number[] = [];
  const bright: number[] = [];
  const v = new Vector3();
  const axis = new Vector3(0.75, 0.5, 0.42).normalize();
  while (bright.length < 4200) {
    v.set(rnd() * 2 - 1, rnd(), rnd() * 2 - 1);
    if (v.length() > 1 || v.length() < 0.05) continue;
    v.normalize();
    const band = Math.exp(-(v.dot(axis) ** 2) * 34);
    if (rnd() > 0.34 + 0.66 * band) continue;
    pos.push(v.x * 18000, v.y * 18000, v.z * 18000);
    bright.push(0.2 + 0.8 * rnd() ** 3.4 + 0.1 * band * rnd());
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("m", new Float32BufferAttribute(bright, 1));
  return g;
}

export function makeSky(scene: Scene, air: Air, drifts: Drifts, rnd: () => number) {
  const fine = drifts.uniforms.fine;
  const dome = new Mesh(
    new SphereGeometry(20000, 48, 32),
    new ShaderMaterial({
      side: BackSide,
      depthWrite: false,
      uniforms: { ...air.u, fine },
      vertexShader: "varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader: `varying vec3 d;uniform sampler2D fine;${AIR_GLSL}
void main(){
  vec3 n=normalize(d);vec3 c=sky(n);
  if(n.y>.004){
    vec2 p=n.xz/(n.y+.11);float a=texture2D(fine,p*vec2(.055,.14)+vec2(time*.0006,0.)).b,b=texture2D(fine,p*vec2(.17,.5)+.3).b;
    float veil=smoothstep(.47,.86,a*.75+b*.3)*smoothstep(.01,.12,n.y)*(1.-smoothstep(.35,.9,n.y));
    c=mix(c,mix(low,warmc,.5),veil*.42*(1.-wood)*(1.-night*.6));
  }
  float s=distance(n,sun);
  float disc=1.-smoothstep(mix(.0085,.0058,night),mix(.0098,.0068,night),s);
  c=mix(c,mix(vec3(1.,.985,.96),vec3(.86,.89,.95),night),disc*(1.-wood)*mix(.85,.95,night));
  gl_FragColor=vec4(c+dith(gl_FragCoord.xy),1.);
}`,
    }),
  );
  dome.renderOrder = -5;

  const starU = { on: { value: 0 }, ratio: { value: 1 }, time: air.u.time };
  const starMat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: starU,
    vertexShader: `attribute float m;uniform float on,ratio,time;varying float a;
void main(){a=on*m*(.86+.14*sin(time*1.3+position.x))*smoothstep(.02,.2,normalize(position).y);gl_PointSize=ratio*(1.25+m*1.7);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:
      "varying float a;void main(){float d=length(gl_PointCoord-.5);gl_FragColor=vec4(.88,.92,1.,a*smoothstep(.5,.22,d));}",
  });
  const stars = new Points(starField(rnd), starMat);
  stars.renderOrder = -4;

  const lineU = { ...air.u, ang: { value: 0.01 }, dim: { value: 0.6 }, fine };
  const treeLine = new Mesh(
    new CylinderGeometry(9000, 9000, 1, 160, 1, true, Math.PI - 1.75, 3.5),
    new ShaderMaterial({
      side: DoubleSide,
      transparent: true,
      depthWrite: false,
      uniforms: lineU,
      vertexShader: `varying vec2 q;uniform float ang;
void main(){q=vec2(atan(position.x,-position.z),position.y+.5);vec3 p=position;p.y=(position.y+.5)*ang*9000.*1.45-14.;p.xz+=cameraPosition.xz;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
      // Two rows, one behind the other. Trees stand in clumps of a height, with gaps and a few that stick out.
      fragmentShader: `varying vec2 q;uniform float ang,dim;uniform sampler2D fine;${AIR_GLSL}
float h1(float n){return fract(sin(n*127.1)*43758.5453);}
float soft(float x,float r){return texture2D(fine,vec2(x,r)).b;}
float row(float x,float s){
  float t=0.;
  for(int k=-2;k<=2;k++){
    float i=floor(x)+float(k),c=i+.5+(h1(i+s)-.5)*1.3,a=h1(i*1.7+s);
    float tall=.50+.24*a+.38*smoothstep(.86,1.,a)-.30*step(h1(i*3.1+s),.16);
    float slim=.30+.42*h1(i+s*3.),y=abs(x-c);
    t=max(t,tall-y*slim-.05*step(.12,y)*abs(fract(y*5.+a)-.5));
  }
  return t;
}
float ridge(float s){return .62+.62*(soft(q.x*.31+s,.31)-.26)+.55*(soft(q.x*1.7+s,.63)-.5)+.30*(soft(q.x*6.1+s,.17)-.5);}
void main(){
  float c=ang*.16,x=q.x/c,far=smoothstep(.35,1.1,fwidth(x));
  float wide=.35+min(ang*22.,1.2),end=1.-smoothstep(wide*.5,wide,abs(q.x+.04));
  float y=q.y*1.45,e=fwidth(y)*.75+.001;
  float front=mix(row(x,1.),.56,far)*1.18*ridge(.0)*end,back=mix(row(x*1.55+7.,5.),.6,far)*1.32*ridge(.47)*end;
  // the wood between the tips is never see-through near the ground
  front=max(front,.40*ridge(.0)*end);back=max(back,.46*ridge(.47)*end);
  float af=1.-smoothstep(front-e,front+e,y),ab=1.-smoothstep(back-e,back+e,y),a=max(af,ab);
  if(a<.01||max(front,back)<.02)discard;
  vec3 n=normalize(vec3(sin(q.x),0.,-cos(q.x)));vec3 dark=shade*vec3(.30,.38,.47);
  vec3 haze=mix(mix(low,warmc,pow(max(0.,dot(n.xz,glowAt.xz))*.5+.5,6.)),shade,.25);
  float mist=dim+(1.-dim)*(.36*smoothstep(.5,0.,y)+.34*(1.-af)+.16*(soft(q.x*2.3,.8)-.5));
  gl_FragColor=vec4(mix(dark,haze,clamp(mist,0.,1.))+dith(gl_FragCoord.xy),a*(1.-wood));
}`,
    }),
  );
  treeLine.renderOrder = -1;
  for (const m of [dome, stars, treeLine]) m.frustumCulled = false;
  scene.add(dome, stars, treeLine);

  return {
    ratio(r: number) {
      starU.ratio.value = r;
    },
    /** `m`: how far she is; `edge`: where the forest begins, both in metres from the house. */
    frame(camera: PerspectiveCamera, m: number, edge: number) {
      dome.position.copy(camera.position);
      stars.position.copy(camera.position);
      starU.on.value = air.stars * (1 - air.u.wood.value);
      const left = Math.max(28, edge - m);
      lineU.ang.value = Math.min(0.15, Math.max((28 / left) * 0.9, 0.0034 * Math.exp((m / edge) * 2.75)));
      lineU.dim.value = lerp(0.72, 0.26, smooth(0.2, 1, m / edge));
      treeLine.visible = air.u.wood.value < 0.98;
    },
  };
}
