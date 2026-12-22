// Snow in the air around her: most of it runs low with the wind, some falls.

import { BufferAttribute, BufferGeometry, Points, type Scene, ShaderMaterial, Vector3 } from "three";
import type { Air } from "./air";

export function makeFlakes(scene: Scene, air: Air, small: boolean, rnd: () => number) {
  const count = small ? 420 : 760;
  const pos = new Float32Array(count * 3);
  const kind = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos.set([rnd() * 60, i % 3 ? rnd() ** 3 * 3 : rnd() * 14, rnd() * 60], i * 3);
    kind[i] = rnd();
  }
  const g = new BufferGeometry();
  g.setAttribute("position", new BufferAttribute(pos, 3));
  g.setAttribute("k", new BufferAttribute(kind, 1));
  /** How many pixels a metre is at one metre: also what the other points are sized by. */
  const scale = { value: 1 };
  const mid = { value: new Vector3() };
  const points = new Points(
    g,
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { ...air.u, scale, mid },
      vertexShader: `attribute float k;uniform float time,scale,wood;uniform vec3 mid;varying float a;
void main(){
  vec3 p=position;float lo=step(p.y,3.);p.x+=time*mix(1.1,5.5,lo)*(1.-wood*.85)*(.6+k*.8);
  p.y=mix(mod(p.y-time*(.35+.3*k),14.),p.y+.12*sin(time*2.+k*40.),lo*(1.-wood));p.z+=sin(time*.5+k*30.)*.5;
  p.xz=mod(p.xz-mid.xz+30.,60.)-30.;vec3 q=vec3(p.x+mid.x,mid.y+p.y-.6,p.z+mid.z);vec4 m=viewMatrix*vec4(q,1.);float d=max(-m.z,.1);
  a=smoothstep(30.,18.,length(p.xz))*smoothstep(1.,4.,d)*mix(.55,.8,wood);
  gl_PointSize=clamp(scale*(.012+.014*k)/d,1.,7.);a*=clamp(scale*.02/d,.25,1.);gl_Position=projectionMatrix*m;
}`,
      fragmentShader:
        "varying float a;uniform vec3 lit,shade;void main(){float d=length(gl_PointCoord-.5);gl_FragColor=vec4(mix(shade,lit,.85)+.03,a*smoothstep(.5,.15,d));}",
    }),
  );
  points.frustumCulled = false;
  points.renderOrder = 6;
  scene.add(points);
  return { points, scale, mid };
}
