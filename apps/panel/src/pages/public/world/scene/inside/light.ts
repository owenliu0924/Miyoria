// The light of the room: the outside's own hour (`air.ts`), falling in through the two windows, and the stove and
// the lantern. One shader draws the room and everything in it; she is lit by `lightHer`.

import { type IUniform, ShaderMaterial, type Texture, Vector3, Vector4 } from "three";
import { AIR_GLSL, makeAir } from "../air";
import { clamp, HOUSE, lerp, smooth } from "../math";
import { hue, type Miyo } from "../miyo";

export const STOVE = new Vector3(-1.22, 0.62, -1.92);
export const LAMP = new Vector3(0, 2.48, -1.75);
/** Half of the room's length: shorter than the house, which has a store behind it. */
export const DEEP = 2.9;

const num = (value: number): IUniform<number> => ({ value });

export function makeRoomAir() {
  const air = makeAir();
  const u = {
    ...air.u,
    stars: num(0),
    fire: num(1),
    /** How much comes in through the windows. */
    beam: num(0),
    stoveAt: { value: STOVE },
    lampAt: { value: LAMP },
    /** Two balls that stand for her where she keeps the light away. */
    her: { value: [new Vector4(0, -9, 0, 0.1), new Vector4(0, -9, 0, 0.1)] as [Vector4, Vector4] },
    feet: { value: new Vector3(0, -9, 0) },
  };
  return {
    u,
    /** How bright the lantern is before it flickers. */
    lit: 0,
    /** `out`: she is away and left a light on. */
    at(hour: number, asleep: boolean, out: boolean) {
      air.at(hour);
      const night = u.night.value;
      this.lit = asleep ? 0 : out ? Math.max(0.45, u.lamp.value * 0.85) : u.lamp.value;
      u.stars.value = air.stars;
      u.beam.value = smooth(6.2, 8, hour) * smooth(17.6, 16, hour) * 0.85 + night * (asleep ? 0.6 : 0.16);
      // The sun goes round behind the two walls that stand, so its light always falls in through the windows.
      const turn = night > 0.5 ? 0.35 : (hour - 12) / 6;
      u.sun.value.set(-0.62 + turn * 0.3, night > 0.5 ? 0.8 : 0.72 - Math.abs(turn) * 0.24, -0.62 - turn * 0.3).normalize();
    },
    /** The fire and the lantern at `clock`; `still` for no flicker. */
    burn(clock: number, asleep: boolean, out: boolean, still: boolean) {
      const f = still ? 0 : Math.sin(clock * 7.1) * 0.05 + Math.sin(clock * 12.7 + 1) * 0.035 + Math.sin(clock * 3.3) * 0.05;
      u.fire.value = clamp((out ? 0.3 : asleep ? 0.62 : 0.5 + 0.5 * this.lit) + f * (0.4 + this.lit * 0.6), 0, 2);
      u.lamp.value = this.lit * (1 + f * 0.12);
    },
  };
}
export type RoomAir = ReturnType<typeof makeRoomAir>;

export const ROOM_GLSL = `${AIR_GLSL}
uniform vec3 stoveAt,lampAt,feet;uniform float stars,fire,beam;uniform vec4 her[2];
float pass(vec3 p,vec3 l,float d,vec4 s){vec3 v=s.xyz-p;float t=dot(v,l);if(t<0.||t>d)return 1.;float q=length(v-l*t);return smoothstep(s.w*.45,s.w*1.05+t*.42,q);}
float pane(vec2 h,vec2 c,float t){
  float e=.018+t*.035;vec2 q=abs(h-c);
  float a=smoothstep(.52+e,.52-e,q.x)*smoothstep(.47+e,.47-e,q.y);
  return a*mix(.25,1.,smoothstep(.02,.02+e*1.6,q.x))*mix(.25,1.,smoothstep(.02,.02+e*1.6,q.y));
}
/** The light of the two windows as it falls through the room. */
float shaft(vec3 p){
  float t=(-${DEEP.toFixed(2)}-p.z)/sun.z,s=(-${(HOUSE.broad / 2).toFixed(2)}-p.x)/sun.x,o=0.;
  if(t>0.){vec3 h=p+sun*t;o+=pane(h.xy,vec2(0.,1.3),t);}
  if(s>0.){vec3 h=p+sun*s;o+=pane(h.zy,vec2(.475,1.3),s);}
  return o;
}
/** b: how much of the sky, the stove and the lantern is seen from here. */
vec3 room(vec3 p,vec3 n,vec3 b){
  vec3 ls=stoveAt-p;float ds=length(ls);ls/=ds;vec3 ll=lampAt-p;float dl=length(ll);ll/=dl;
  float ps=min(pass(p,ls,ds,her[0]),pass(p,ls,ds,her[1])),pl=min(pass(p,ll,dl,her[0]),pass(p,ll,dl,her[1])),pw=min(pass(p,sun,9.,her[0]),pass(p,sun,9.,her[1]));
  vec3 f=p-feet;float ao=b.x*(1.-.62*exp(-dot(f,f)*13.)*step(.5,n.y));
  vec3 cold=amb*(.34+.66*pow(ao,1.15))*(.86+.14*n.y)*mix(1.34,1.42,night);
  // what the warm light gives back from the wood
  vec3 back=vec3(1.,.62,.36)*(.24*lamp+.13*fire*(1.-lamp*.75)*max(night,.35))*(.35+.65*ao);
  float fs=max(dot(n,ls)*.82+.18,0.)*b.y*ps/(1.+ds*ds*.55);
  float fl=max(dot(n,ll)*.78+.22,0.)*b.z*pl/(1.+dl*dl*.06);
  vec3 l=cold*mix(1.,.82,lamp)+back;
  l+=vec3(1.,.47,.16)*fs*fire*mix(1.3,1.8,max(lamp,night));
  l+=vec3(1.,.74,.45)*fl*lamp*.92;
  l+=sunc*shaft(p)*beam*max(dot(n,sun)*.8+.2,0.)*pw*mix(.95,.75,night)*(.4+.6*ao);
  return l;
}
vec3 tone(vec3 c){vec3 x=max(c-.82,0.);return min(c,.82)+x/(1.+x*3.4);}`;

/** The room and everything in it: one material, one mesh. `pick` is the thing that was pressed. */
export function roomPaint(air: RoomAir, sheet: Texture) {
  return new ShaderMaterial({
    uniforms: { ...air.u, sheet: { value: sheet }, pick: { value: 0 }, hop: { value: 0 } },
    vertexColors: true,
    // `centroid`: along the edge of a shape a sample outside of it would read light from nowhere
    vertexShader: `attribute vec2 info;attribute vec4 bake;uniform float pick,hop;centroid varying vec3 w,n,c,b;centroid varying vec2 t,q;
void main(){
  vec4 p=vec4(position,1.);float on=step(abs(info.x-pick),.4)*step(.5,info.x);p.y+=hop*on*.09;
  w=p.xyz;n=normal;c=color;b=bake.rgb;t=uv;q=vec2(max(info.y,0.),on);b.y*=info.y<-.5?.22:1.;gl_Position=projectionMatrix*viewMatrix*p;
}`,
    fragmentShader: `centroid varying vec3 w,n,c,b;centroid varying vec2 t,q;uniform sampler2D sheet;${ROOM_GLSL}
void main(){
  vec3 m=normalize(n);vec3 o=c*texture2D(sheet,t).rgb;vec3 l=room(w,m,b);
  l=mix(l,vec3(1.05,1.,.92),q.x*max(.35,max(lamp,.3)));l*=1.+q.y*.22;
  float rim=pow(1.-max(dot(m,normalize(eye-w)),0.),3.);
  vec3 r=o*l+(amb*.10+vec3(.10,.05,.02)*lamp)*rim*b.x*(1.-q.x);
  gl_FragColor=vec4(tone(r)+dith(gl_FragCoord.xy),1.);
}`,
  });
}

/**
 * Her in the light of the room. It comes from over the shoulder of the one who looks, a little from where the light
 * really is; nearly all of its colour is taken out, so her white stays white and her skin skin, and the fire keeps
 * an edge of its own on her.
 */
export function lightHer(air: RoomAir, l: Miyo["light"], at: Vector3): void {
  const { amb, sunc, sun, lamp, fire, eye, night } = air.u;
  const day = smooth(0.12, 0.7, amb.value.y) * (1 - night.value);
  const warm = Math.min(1, lamp.value);
  const much = Math.max(lerp(0.62, 1, day), 0.62 + 0.35 * warm);
  hue(cold.copy(sunc.value).lerp(amb.value, 0.5), 0.35, l.bright.value).lerp(LAMPLIGHT, warm * (1 - day * 0.5)).multiplyScalar(much);
  hue(amb.value, 0.4, l.dim.value).lerp(LAMPSHADE, warm * (1 - day * 0.5)).multiplyScalar(much * 0.8);
  l.ink.value.set(0.075, 0.08, 0.15).multiplyScalar(0.6 + 0.4 * much);
  l.key.value.copy(LAMP).sub(at).normalize().lerp(sun.value, 1 - warm).multiplyScalar(0.5);
  cold.copy(eye.value).sub(at).normalize();
  l.key.value.addScaledVector(cold, 0.75).setY(l.key.value.y + 0.35).normalize();
  l.glowFrom.value.copy(STOVE);
  l.glow.value.set(0.34, 0.15, 0.04).multiplyScalar((fire.value * Math.max(warm, night.value, 0.25)) / (1 + at.distanceToSquared(STOVE) * 0.5));
}
const cold = new Vector3();
const LAMPLIGHT = new Vector3(1, 0.985, 0.958);
const LAMPSHADE = new Vector3(0.97, 0.94, 0.97);
