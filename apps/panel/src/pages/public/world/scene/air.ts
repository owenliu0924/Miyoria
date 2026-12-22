// The light and the air everything stands in: one set of uniforms, and the shader functions for the sky and the haze.

import { type IUniform, Vector3 } from "three";
import { daylight } from "./daylight";
import { lerp, smooth } from "./math";

const vec = (): IUniform<Vector3> => ({ value: new Vector3() });
const num = (value: number): IUniform<number> => ({ value });

export function makeAir() {
  const u = {
    zen: vec(), midc: vec(), low: vec(), warmc: vec(), lit: vec(), shade: vec(), sunc: vec(), amb: vec(),
    /** Towards the sun or the moon, and where the low sky glows. */
    sun: vec(), glowAt: vec(), eye: vec(),
    thrown: num(1), dens: num(1 / 2600), lamp: num(0), time: num(0),
    /** 0 on the open field, 1 between the trees. */
    wood: num(0),
    /** 0 beside her, 1 when the snow is the paper of the map: the marks are drawn over it, not in it. */
    paper: num(0),
    night: num(0),
  };
  const moon = new Vector3(-0.36, 0.235, -0.9).normalize();
  return {
    u,
    stars: 0,
    /** Sets the light of `hour` (0..24). */
    at(hour: number) {
      const d = daylight(hour);
      for (const k of ["zen", "midc", "low", "warmc", "lit", "shade", "sunc", "amb"] as const) u[k].value.set(...d[k]);
      this.stars = d.stars;
      u.thrown.value = d.thrown;
      u.lamp.value = d.lamp;
      u.night.value = d.night;
      const turn = ((hour - 12) / 12) * Math.PI;
      const up = (Math.max(5, (21 * (Math.cos(turn) - 0.2)) / 0.8) * Math.PI) / 180;
      const side = turn + 0.3;
      const day = new Vector3(-Math.sin(side) * Math.cos(up), Math.sin(up), Math.cos(side) * Math.cos(up));
      u.sun.value.copy(day).lerp(moon, d.night).normalize();
      u.glowAt.value.copy(day).lerp(moon, smooth(0.5, 1, d.night)).setY(0).normalize();
    },
    /** Thinner air the higher the eye is. */
    haze(above: number) {
      u.dens.value = lerp(1 / 1150, 1 / 6500, smooth(20, 500, above));
    },
  };
}
export type Air = ReturnType<typeof makeAir>;

export const AIR_GLSL = `
uniform vec3 zen,midc,low,warmc,lit,shade,sunc,amb,sun,glowAt,eye;uniform float dens,wood,time,thrown,lamp,paper,night;
vec3 sky(vec3 d){
  float h=max(d.y,0.);vec2 f=normalize(d.xz+1e-5);
  float w=pow(max(0.,dot(f,glowAt.xz))*.5+.5,3.);w=w*w;
  vec3 c=mix(mix(low,warmc,w),midc,smoothstep(0.,.24,h));c=mix(c,zen,smoothstep(.12,.85,h));
  vec3 deep=mix(shade*vec3(.50,.57,.70),shade*vec3(.80,.87,.97),smoothstep(-.12,.5,d.y));
  return mix(c,deep,wood);
}
vec3 hazed(vec3 c,vec3 p){
  vec3 v=p-eye;float d=length(v);vec3 n=v/d;
  float open=1.-exp(-d*dens);float trees=1.-exp(-pow(d*.021,1.35));
  vec3 off=mix(mix(low,warmc,pow(max(0.,dot(normalize(n.xz),glowAt.xz))*.5+.5,6.)),shade,.05);
  return mix(c,mix(off,sky(n),wood),mix(open,trees,wood));
}
float dith(vec2 p){return (fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453)-.5)/200.;}`;
