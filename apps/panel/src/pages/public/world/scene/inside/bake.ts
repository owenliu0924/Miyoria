// The soft light, worked out once when the room is built: for every corner of the mesh, how much sky it sees and how
// much of the stove and of the lantern. The graphics card does it: a depth picture from each of some 200 places, added up.

import {
  AddEquation, BufferAttribute, type BufferGeometry, type Camera, CustomBlending, DataTexture, DepthTexture, DoubleSide, FloatType, HalfFloatType, Matrix4, Mesh, NearestFilter,
  OneFactor, OrthographicCamera, PerspectiveCamera, PlaneGeometry, RGBAFormat, Scene, ShaderMaterial, UnsignedIntType, Vector3, type WebGLRenderer, WebGLRenderTarget,
} from "three";
import { seeded } from "../math";
import { LAMP, STOVE } from "./light";

/** The corners lie in a square of this side, the depth pictures have that one. */
const SIDE = 512;
const DEPTH = 768;
const SKY = 110;
const SPOTS = 7;
const FLAT = "void main(){gl_Position=vec4(position.xy,0.,1.);}";

export function bake(renderer: WebGLRenderer, g: BufferGeometry): void {
  const P = g.getAttribute("position");
  const N = g.getAttribute("normal");
  if (P.count > SIDE * SIDE) throw new Error("the room has too many corners");
  const at = new Float32Array(SIDE * SIDE * 4);
  const to = new Float32Array(SIDE * SIDE * 4);
  for (let i = 0; i < P.count; i++) {
    at.set([P.getX(i), P.getY(i), P.getZ(i), 1], i * 4);
    to.set([N.getX(i), N.getY(i), N.getZ(i), 0], i * 4);
  }
  const table = (d: Float32Array<ArrayBuffer>) => {
    const t = new DataTexture(d, SIDE, SIDE, RGBAFormat, FloatType);
    t.needsUpdate = true;
    return t;
  };
  const pt = table(at);
  const nt = table(to);
  const near = { minFilter: NearestFilter, magFilter: NearestFilter } as const;
  const map = new DepthTexture(DEPTH, DEPTH, UnsignedIntType);
  const depth = new WebGLRenderTarget(DEPTH, DEPTH, { depthTexture: map, ...near });
  const sum = new WebGLRenderTarget(SIDE, SIDE, { type: HalfFloatType, depthBuffer: false, ...near });
  const out = new WebGLRenderTarget(SIDE, SIDE, { depthBuffer: false, ...near });

  const solid = new ShaderMaterial({
    side: DoubleSide,
    colorWrite: false,
    vertexShader: "attribute vec2 info;void main(){gl_Position=info.x<-.5?vec4(2.,2.,2.,1.):projectionMatrix*viewMatrix*vec4(position,1.);}",
    fragmentShader: "void main(){gl_FragColor=vec4(1.);}",
  });
  const world = new Scene();
  const mesh = new Mesh(g, solid);
  mesh.frustumCulled = false;
  world.add(mesh);

  const u = { pt: { value: pt }, nt: { value: nt }, dm: { value: map }, vp: { value: new Matrix4() }, from: { value: new Vector3() }, kind: { value: 0 } };
  const add = new ShaderMaterial({
    depthTest: false, depthWrite: false, transparent: true, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneFactor, blendEquation: AddEquation,
    uniforms: u,
    vertexShader: FLAT,
    fragmentShader: `uniform highp sampler2D pt,nt,dm;uniform mat4 vp;uniform vec3 from;uniform float kind;
void main(){
  ivec2 i=ivec2(gl_FragCoord.xy);vec4 p=texelFetch(pt,i,0);if(p.w<.5)discard;vec3 n=texelFetch(nt,i,0).xyz;
  vec3 l=kind<.5?from:normalize(from-p.xyz);vec4 c=vp*vec4(p.xyz+n*.022+l*.012,1.);if(c.w<=0.)discard;vec3 q=c.xyz/c.w;
  bool inside=abs(q.x)<1.&&abs(q.y)<1.;if(kind>.5&&!inside)discard;
  float seen=inside?step(q.z*.5+.5,texture(dm,q.xy*.5+.5).r+.00002):1.;
  float k=max(dot(n,l),0.);gl_FragColor=kind<.5?vec4(seen*k,0.,0.,k):kind<1.5?vec4(0.,seen,0.,0.):vec4(0.,0.,seen,0.);
}`,
  });
  const end = new ShaderMaterial({
    depthTest: false,
    uniforms: { s: { value: sum.texture }, k: { value: SPOTS } },
    vertexShader: FLAT,
    fragmentShader: "uniform highp sampler2D s;uniform float k;void main(){vec4 v=texelFetch(s,ivec2(gl_FragCoord.xy),0);gl_FragColor=vec4(v.r/max(v.a,.001),v.g/k,v.b/k,1.);}",
  });
  const quad = new Mesh(new PlaneGeometry(2, 2), add);
  quad.frustumCulled = false;
  const stage = new Scene();
  stage.add(quad);
  const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const auto = renderer.autoClear;
  renderer.autoClear = false;
  renderer.setRenderTarget(sum);
  renderer.setClearColor(0, 0);
  renderer.clear();
  const once = (camera: Camera, from: Vector3, kind: number) => {
    camera.updateMatrixWorld();
    renderer.setRenderTarget(depth);
    renderer.clear();
    renderer.render(world, camera);
    u.vp.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.from.value.copy(from);
    u.kind.value = kind;
    renderer.setRenderTarget(sum);
    renderer.render(stage, flat);
  };

  const above = new OrthographicCamera(-5.6, 5.6, 5.6, -5.6, 0.1, 26);
  const mid = new Vector3(0, 1.7, 0);
  const v = new Vector3();
  for (let i = 0; i < SKY; i++) {
    const y = 0.04 + (0.96 * (i + 0.5)) / SKY;
    const r = Math.sqrt(1 - y * y);
    v.set(Math.cos(i * 2.39996) * r, y, Math.sin(i * 2.39996) * r);
    above.position.copy(mid).addScaledVector(v, 13);
    above.lookAt(mid);
    once(above, v, 0);
  }
  const around = new PerspectiveCamera(90, 1, 0.05, 14);
  const rnd = seeded(5);
  const spot = new Vector3();
  for (const [kind, light, wide] of [[1, STOVE, 0.17], [2, LAMP, 0.2]] as const) {
    for (let i = 0; i < SPOTS; i++) {
      spot.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(2 * wide).add(light);
      for (const [x, y, z] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]] as const) {
        around.position.copy(spot);
        around.up.set(0, y ? 0 : 1, y ? 1 : 0);
        around.lookAt(spot.x + x, spot.y + y, spot.z + z);
        once(around, spot, kind);
      }
    }
  }
  quad.material = end;
  renderer.setRenderTarget(out);
  renderer.render(stage, flat);
  const px = new Uint8Array(SIDE * SIDE * 4);
  renderer.readRenderTargetPixels(out, 0, 0, SIDE, SIDE, px);
  g.setAttribute("bake", new BufferAttribute(px.slice(0, P.count * 4), 4, true));
  renderer.setRenderTarget(null);
  renderer.autoClear = auto;
  for (const x of [pt, nt, map, depth, sum, out, add, end, solid, quad.geometry]) x.dispose();
}
