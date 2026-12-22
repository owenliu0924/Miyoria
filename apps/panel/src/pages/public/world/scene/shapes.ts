// Plain shapes with a colour at every corner, joined into one mesh, lit by the same evening as the snow.

import {
  BoxGeometry, BufferAttribute, type BufferGeometry, CapsuleGeometry, CatmullRomCurve3, CylinderGeometry, Euler, LatheGeometry, Matrix4, Mesh,
  Quaternion, ShaderMaterial, SphereGeometry, TubeGeometry, Vector2, Vector3,
} from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { AIR_GLSL, type Air } from "./air";
import { lerp, rgb, smooth } from "./math";

type Triple = readonly [number, number, number];
export const WHITE = "#f5f7fc";

export interface Put {
  /** The colour at the top; `from`..`to` is where along the height it changes. */
  top?: string;
  from?: number;
  to?: number;
  /** Place, turn and size. */
  p?: Triple;
  r?: Triple;
  s?: Triple;
}

/**
 * `lift` is how much light of its own the material gets when it is dark: she would be a black shape on the
 * snow at night, so the moon is kinder to her.
 */
export function paint(air: Air, lift = 0): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: { ...air.u, lift: { value: lift } },
    vertexColors: true,
    vertexShader:
      "varying vec3 w,n,c;void main(){vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;n=mat3(modelMatrix)*normal;c=color;gl_Position=projectionMatrix*viewMatrix*p;}",
    fragmentShader: `varying vec3 w,n,c;uniform float lift;${AIR_GLSL}
void main(){
  vec3 m=normalize(n);float k=smoothstep(-.25,.85,dot(m,sun))*(1.-wood*.8);
  vec3 l=mix(amb*(.98+.32*m.y),sunc*1.04,k);l+=amb*.22*max(-m.y,0.);l*=mix(1.,.72,wood);
  float dark=lift*clamp(1.15-dot(amb,vec3(.62)),0.,1.);
  l=mix(l,vec3(.92,1.,1.22)*(.78+.42*k+.14*m.y),dark);
  float rim=pow(1.-max(dot(m,normalize(eye-w)),0.),3.);vec3 o=c*l;float white=step(.93,min(c.r,c.g));
  o=mix(o,mix(shade,lit,k*.75+.18*max(m.y,0.)),white);
  o+=low*rim*.12*(1.-white)+lit*rim*dark*.55;
  gl_FragColor=vec4(hazed(o,w),1.);
}`,
  });
}

export class Shapes {
  readonly #list: BufferGeometry[] = [];

  add(geo: BufferGeometry, color: string, o: Put = {}): this {
    const g = geo.index ? geo.toNonIndexed() : geo;
    const pos = g.getAttribute("position");
    const colors = new Float32Array(pos.count * 3);
    const a = rgb(color);
    const b = o.top ? rgb(o.top) : a;
    for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
    g.computeBoundingBox();
    const low = g.boundingBox?.min.y ?? 0;
    const tall = (g.boundingBox?.max.y ?? 0) - low || 1;
    for (let i = 0; i < pos.count; i++) {
      const k = smooth(o.from ?? 0, o.to ?? 1, (pos.getY(i) - low) / tall);
      colors.set([lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)], i * 3);
    }
    g.setAttribute("color", new BufferAttribute(colors, 3));
    const turn = new Quaternion().setFromEuler(new Euler(...(o.r ?? [0, 0, 0])));
    g.applyMatrix4(new Matrix4().compose(new Vector3(...(o.p ?? [0, 0, 0])), turn, new Vector3(...(o.s ?? [1, 1, 1]))));
    this.#list.push(g);
    return this;
  }

  geometry(): BufferGeometry {
    return mergeGeometries(this.#list);
  }

  mesh(material: ShaderMaterial): Mesh {
    const m = new Mesh(this.geometry(), material);
    m.castShadow = true;
    return m;
  }
}

export const ball = (r: number, a = 18, b = 14) => new SphereGeometry(r, a, b);
export const cyl = (top: number, bottom: number, h: number, n = 12) => new CylinderGeometry(top, bottom, h, n);
export const box = (x: number, y: number, z: number) => new BoxGeometry(x, y, z);
export const pill = (r: number, h: number) => new CapsuleGeometry(r, h, 5, 12);
export const lathe = (pts: readonly (readonly [number, number])[]) => new LatheGeometry(pts.map((p) => new Vector2(...p)), 22);

/** A tube through `points`, as thick as `radius(0..1)` along it. */
export function tube(points: readonly Triple[], radius: (k: number) => number, seg = 24, sides = 9): BufferGeometry {
  const curve = new CatmullRomCurve3(points.map((p) => new Vector3(...p)));
  const g = new TubeGeometry(curve, seg, 1, sides, false);
  const pos = g.getAttribute("position");
  const c = new Vector3();
  const v = new Vector3();
  for (let i = 0; i <= seg; i++) {
    curve.getPointAt(i / seg, c);
    const r = radius(i / seg);
    for (let j = 0; j <= sides; j++) {
      const k = i * (sides + 1) + j;
      v.fromBufferAttribute(pos, k).sub(c).multiplyScalar(r).add(c);
      pos.setXYZ(k, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  return g;
}
