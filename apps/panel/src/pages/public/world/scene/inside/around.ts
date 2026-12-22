// What is around the room: the snow the house stands in, what the two windows show, the flakes, the steam, the glows.

import { CanvasTexture, CatmullRomCurve3, CustomBlending, DoubleSide, Float32BufferAttribute, BufferGeometry, Mesh, OneFactor, Points, type Scene, ShaderMaterial, SrcAlphaFactor, Vector3 } from "three";
import { hash, smooth, TAU } from "../math";
import { geo } from "./build";
import { LAMP, ROOM_GLSL, type RoomAir } from "./light";
import { BULBS, X, Z } from "./room";

const NOISE = `float h2(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5453);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){return vn(p)*.5+vn(p*2.1+7.)*.3+vn(p*4.3+3.)*.2;}`;
const HOLD = "varying vec3 w,n;void main(){w=position;n=normal;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}";

/** Her steps from the door round the corner and away, as a small picture of the ground. */
function footprints(): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1024;
  const g = canvas.getContext("2d");
  const texture = new CanvasTexture(canvas);
  texture.flipY = false;
  texture.anisotropy = 4;
  if (!g) return texture;
  g.fillRect(0, 0, 1024, 1024);
  g.filter = "blur(1.2px)";
  g.fillStyle = "#fff";
  const way = new CatmullRomCurve3(([[-3.2, 1.95], [-4.1, 2.8], [-3.9, 4.6], [-2.4, 6], [0.4, 7.2], [3.6, 9.2], [6.6, 12.5]] as const).map(([x, z]) => new Vector3(x, 0, z)));
  const long = way.getLength();
  const p = new Vector3();
  const q = new Vector3();
  const px = (v: number) => (v / 24 + 0.5) * 1024;
  for (let i = 0; i < long / 0.3; i++) {
    way.getPointAt((i * 0.3) / long, p);
    way.getTangentAt((i * 0.3) / long, q);
    const s = i % 2 ? 0.09 : -0.09;
    g.save();
    g.translate(px(p.x - q.z * s), px(p.z + q.x * s));
    g.rotate(Math.atan2(q.z, q.x));
    g.beginPath();
    g.ellipse(0, 0, 5.2, 2.9, 0, 0, TAU);
    g.fill();
    g.restore();
  }
  return texture;
}

/** Rings of snow around the house, high against the sills, flat far off. */
export function makeSnow(scene: Scene, air: RoomAir): void {
  const pos: number[] = [];
  const idx: number[] = [];
  const many = 168;
  const loops = [-0.12, 0, 0.05, 0.12, 0.22, 0.36, 0.54, 0.76, 1.02, 1.35, 1.75, 2.25, 2.9, 3.7, 4.8, 6.4, 8.8, 12, 18, 30, 60];
  const w = X + 0.14;
  const d = Z + 0.14;
  for (const o of loops) {
    for (let i = 0; i <= many; i++) {
      const a = (i / many) * TAU;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const k = 1 / Math.max(Math.abs(c) / w, Math.abs(s) / d);
      const n = Math.hypot(c / w, s / d);
      const lump = 1 + 0.35 * Math.sin(a * 5 + 1) + 0.22 * Math.sin(a * 11 + 2.2) + 0.1 * Math.sin(a * 23);
      let x = c * k;
      let z = s * k;
      if (o < 0) {
        x *= 1 - 0.12 / w;
        z *= 1 - 0.12 / d;
      } else {
        x += o * (Math.abs(x) > w - 0.01 ? Math.sign(c) : (c / w / n) * 0.6) + o * c * 0.25;
        z += o * (Math.abs(z) > d - 0.01 ? Math.sign(s) : (s / d / n) * 0.6) + o * s * 0.25;
      }
      const behind = x < -X || z < -Z;
      const heap = -0.3 + 0.4 * Math.exp(-((o / (0.55 * lump + 0.1)) ** 2)) * (0.86 + 0.14 * lump) + 0.1 * smooth(1, 4, o) * Math.sin(x * 0.7 + 1) * Math.cos(z * 0.6);
      const y = o < 0 ? (behind ? -0.1 : 0.05 + 0.04 * (lump - 1)) : o === 0 ? (behind ? -0.04 : 0.062 + 0.045 * (lump - 1)) : heap;
      pos.push(x, y, z);
    }
  }
  for (let j = 0; j < loops.length - 1; j++) {
    for (let i = 0; i < many; i++) {
      const a = j * (many + 1) + i;
      const c = a + many + 1;
      idx.push(a, a + 1, c, a + 1, c + 1, c);
    }
  }
  const g = geo(pos, idx);
  const N = g.getAttribute("normal");
  for (let i = 0; i < N.count; i++) if (N.getY(i) < 0) N.setXYZ(i, -N.getX(i), -N.getY(i), -N.getZ(i));
  const snow = new Mesh(
    g,
    new ShaderMaterial({
      side: DoubleSide,
      uniforms: { ...air.u, marks: { value: footprints() } },
      vertexShader: HOLD,
      fragmentShader: `varying vec3 w,n;uniform sampler2D marks;${ROOM_GLSL}${NOISE}
float off(vec2 p,vec2 c,vec2 h,float r){vec2 q=abs(p-c)-h;return length(max(q,0.))-r;}
void main(){
  vec2 p=w.xz;float a=fbm(vec2(p.x*.8+p.y*.5,p.y*.8-p.x*.5)*vec2(.22,.62)+3.),r=fbm(p*vec2(1.6,4.2));vec3 m=normalize(normalize(n)+vec3((r-.5)*.34,0.,(a-.5)*.5));
  float k=clamp(dot(m,normalize(sun+vec3(0.,.35,0.)))*1.15-.22+1.0*(a-.5),0.,1.);
  // the shadow the two walls throw over the snow in front
  vec2 to=-sun.xz/sun.y*1.7;float dd=min(off(p,to,vec2(2.4,2.9),.1),off(p,to*.5,vec2(2.4,2.9),.1));float under=smoothstep(.55,-.35,dd)*mix(.72,.35,night);
  float near=max(off(p,vec2(0.),vec2(2.5,3.),0.),0.);
  k*=1.-under;float crest=smoothstep(-.22,.08,w.y);k=mix(k*(1.-.45*exp(-pow((near-.62)/.34,2.))),max(k,.5),crest*.7);
  vec2 u=p/24.+.5;float foot=0.,edge=0.;if(u.x>0.&&u.x<1.&&u.y>0.&&u.y<1.){foot=texture2D(marks,u).r;edge=texture2D(marks,u+vec2(-.0016,-.0016)).r;}
  k=k*(1.-.75*foot)+.22*edge*(1.-foot);
  vec3 c=mix(shade,lit,k);
  // warm light out of the open sides
  c+=vec3(1.,.55,.25)*lamp*crest*.10;float side=smoothstep(-1.2,2.2,max(p.x-2.2,p.y-2.7)+.6);
  float warm=(.95*lamp+.12*fire*max(lamp,night))*exp(-near*.62)*side*(.7+.3*a);
  c+=vec3(1.,.56,.24)*warm*mix(.55,.8,night)*(1.-.5*foot);
  vec2 gc=floor(p*30.);float g=h2(gc);c+=step(.988,g)*smoothstep(.16,.05,length(fract(p*30.)-vec2(h2(gc+3.),h2(gc+8.))*.7-.15))*step(.45,vn(p*2.3))*(.06+.22*lamp*exp(-near*.5))*smoothstep(16.,4.,length(p));
  float far=length(w-eye);c=mix(c,mix(low,warmc,.35),1.-exp(-pow(max(far-11.,0.)*.026,1.5)));
  gl_FragColor=vec4(min(c,1.)+dith(gl_FragCoord.xy),1.);
}`,
    }),
  );
  snow.frustumCulled = false;
  scene.add(snow);
}

/** The snowfield through her windows: a far line, the sky of the hour, a moon, frost in the corners. */
export function makePanes(scene: Scene, air: RoomAir): void {
  const pos: number[] = [];
  const uv: number[] = [];
  const side: number[] = [];
  const idx: number[] = [];
  const walls: ((u: number, v: number) => [number, number, number])[] = [
    (u, v) => [u * 1.04 - 0.52, 0.83 + v * 0.94, -Z - 0.02],
    (u, v) => [-X - 0.02, 0.83 + v * 0.94, 0.995 - u * 1.04],
  ];
  walls.forEach((at, k) => {
    const b = pos.length / 3;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]] as const) {
      pos.push(...at(u, v));
      uv.push(u, v);
      side.push(k);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  });
  const g = geo(pos, idx, null, uv);
  g.setAttribute("side", new Float32BufferAttribute(side, 1));
  scene.add(
    new Mesh(
      g,
      new ShaderMaterial({
        side: DoubleSide,
        uniforms: air.u,
        vertexShader: "attribute float side;varying vec2 t;varying vec3 w;varying float s;void main(){t=uv;s=side;w=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}",
        fragmentShader: `varying vec2 t;varying vec3 w;varying float s;${ROOM_GLSL}${NOISE}
void main(){
  vec3 d=normalize(w-eye);float across=s<.5?d.x/-d.z:-d.z/-d.x;vec2 p=vec2((t.x-.5)*1.04+across*.30,t.y+(d.y+.5)*.35);
  float line=.40+.018*sin(p.x*3.+s*2.)+.008*sin(p.x*9.);
  float h=(p.y-line)/.6;vec3 air_=mix(mix(low,warmc,.55),midc,smoothstep(0.,.42,h));air_=mix(air_,zen,smoothstep(.25,1.05,h));
  float cl=fbm(p*vec2(2.2,7.)+s*5.);air_=mix(air_,mix(low,warmc,.5),smoothstep(.52,.8,cl)*.35*(1.-night*.7));
  vec2 c=floor(p*46.);float st=h2(c+s*9.);air_+=vec3(.8,.88,1.)*stars*step(.965,st)*smoothstep(.34,.05,length(fract(p*46.)-.5))*smoothstep(.05,.4,h);
  vec2 mo=p-vec2(.10,.80);if(s<.5)air_=mix(air_,vec3(.90,.93,1.),night*(smoothstep(.062,.056,length(mo))+.22*exp(-dot(mo,mo)*26.)));
  float e=(line-p.y)/.45;float dr=fbm(vec2(p.x*2.2+s*3.,p.y*13.));vec3 snow=mix(mix(low,shade,.35),mix(shade,lit,.12+.75*dr),smoothstep(0.,.35,e));
  // the edge of the trees, a thread on the horizon
  vec3 o=mix(air_,snow,smoothstep(-.004,.004,line-p.y));float tr=line+.030*fbm(vec2(p.x*26.,1.))+.006;if(s<.5)o=mix(o,mix(shade*.55,low,.45),step(line,p.y)*step(p.y,tr)*smoothstep(-.7,-.1,p.x));
  // the room in the glass when it is dark out, and the frost
  o+=vec3(1.,.62,.30)*lamp*.10*smoothstep(1.,.0,t.y)+vec3(1.,.7,.4)*lamp*.07*smoothstep(.02,.0,abs(fract(t.x+t.y*.55)-.62)-.05);
  vec2 q=abs(t-.5)*2.;float fr=pow(max(q.x,q.y),5.)*.7+pow(q.x*q.y,2.2);fr=smoothstep(.45,1.15,fr+.55*fbm(t*22.)*fr+.12*smoothstep(.35,0.,t.y));
  o=mix(o,mix(vec3(.93,.96,1.)*max(amb,vec3(.34,.38,.52)),vec3(1.,.86,.72),lamp*.25),fr*.72);
  gl_FragColor=vec4(tone(o)+dith(gl_FragCoord.xy),1.);
}`,
      }),
    ),
  );
}

/** Steam from the pot and snow in the air around the house: one set of dots. Returns their scale. */
export function makeDots(scene: Scene, air: RoomAir, small: boolean) {
  const pos: number[] = [];
  const seed: number[] = [];
  for (let i = 0; i < 12; i++) {
    pos.push(-1.6, 1.04, -2.06);
    seed.push(i / 12, 1);
  }
  for (let i = 0; i < (small ? 200 : 340); i++) {
    pos.push((hash(i, 1) - 0.5) * 20, hash(i, 2) * 7, (hash(i, 3) - 0.5) * 20);
    seed.push(hash(i, 4), 0);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("seed", new Float32BufferAttribute(seed, 2));
  const scale = { value: 800 };
  const dots = new Points(
    g,
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { ...air.u, scale },
      vertexShader: `attribute vec2 seed;uniform float time,scale,fire;varying float a,s;
void main(){
  vec3 p=position;s=seed.y;float size;
  if(s>.5){float k=fract(seed.x+time*.11);p+=vec3(sin(time*.7+seed.x*20.)*.05*k+.05*k,k*.62,cos(time*.6+seed.x*13.)*.04*k);a=.30*sin(3.14*pow(k,.6))*(1.-k*.4)*smoothstep(.3,.55,fire);size=.07+.24*k;}
  else{p.y=mod(p.y-time*(.16+.16*seed.x),7.)-.3;p.x+=sin(time*.3+seed.x*40.)*.35;p.z+=cos(time*.25+seed.x*31.)*.3;bool in_=abs(p.x)<2.7&&abs(p.z)<3.2;a=in_?0.:(.35+.45*seed.x);size=.022+.022*seed.x;}
  vec4 q=viewMatrix*vec4(p,1.);gl_PointSize=max(1.4,scale*size/-q.z);gl_Position=projectionMatrix*q;
}`,
      fragmentShader: `varying float a,s;${ROOM_GLSL}void main(){float d=length(gl_PointCoord-.5)*2.;vec3 c=mix(mix(lit,vec3(1.),.4),mix(vec3(.9,.93,1.),vec3(1.,.82,.62),lamp*.7),s);gl_FragColor=vec4(c,a*(s>.5?pow(max(0.,1.-d*d),1.6):smoothstep(1.,.35,d)));}`,
    }),
  );
  dots.frustumCulled = false;
  dots.renderOrder = 6;
  scene.add(dots);
  return scale;
}

/** The glow around what burns; the small bulbs only once they hang there. */
export function makeGlows(scene: Scene, air: RoomAir) {
  const pos: number[] = [-1.36, 0.52, -1.86, LAMP.x, LAMP.y + 0.02, LAMP.z];
  const k: number[] = [1.5, 0, 1.45, 1];
  for (const [x, y, z] of BULBS) {
    pos.push(x, y, z + 0.05);
    k.push(0.26, 2);
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(pos, 3));
  g.setAttribute("k", new Float32BufferAttribute(k, 2));
  const scale = { value: 800 };
  const glows = new Points(
    g,
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: CustomBlending,
      blendSrc: SrcAlphaFactor,
      blendDst: OneFactor,
      uniforms: { ...air.u, scale },
      vertexShader:
        "attribute vec2 k;uniform float scale,fire,lamp,night;varying float a,t;void main(){t=k.y;a=t<.5?.40*fire*mix(.55,1.,max(lamp,night)):t<1.5?.42*lamp:(.16+.5*lamp)*step(.02,lamp+.02);vec4 q=viewMatrix*vec4(position,1.);q.xyz+=normalize(-q.xyz)*(t<1.5?.45:.05);gl_PointSize=scale*k.x/-q.z;gl_Position=projectionMatrix*q;}",
      fragmentShader:
        "varying float a,t;void main(){float d=length(gl_PointCoord-.5)*2.;float f=max(0.,1.-d);gl_FragColor=vec4(t<.5?vec3(1.,.46,.15):vec3(1.,.72,.40),a*f*f*f*1.1);}",
    }),
  );
  glows.frustumCulled = false;
  glows.renderOrder = 7;
  scene.add(glows);
  return { scale, bulbs: (on: boolean) => g.setDrawRange(0, on ? pos.length / 3 : 2) };
}
