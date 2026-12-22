// Her figure (`miyo.glb`), the same one in the room and on the snow. This loads it, dresses it in the paint of the
// page and moves it: one clip runs into the next, and a turn of her head comes on top.

import {
  type AnimationAction, AnimationMixer, type Bone, type Box3, Color, DoubleSide, type Material, Mesh, type MeshStandardMaterial, NoColorSpace, type Object3D,
  Quaternion, ShaderMaterial, type SkinnedMesh, type Texture, TextureLoader, Vector3, Vector4,
} from "three";
import { type GLTF, GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { AIR_GLSL, type Air } from "./air";
import { clamp, lerp, TAU } from "./math";
import url from "./miyo.glb?url";
import { letGo } from "./release";

export const CLIPS = ["idle", "walk", "sit_floor", "sit_stool", "sleep", "look_around", "hop", "look_up"] as const;
export type Clip = (typeof CLIPS)[number];
/** In the order of their tiles in the picture, two beside each other. */
export const FACES = ["happy", "calm", "blink", "asleep", "glad", "surprised"] as const;
export type Face = (typeof FACES)[number];
export type Outfit = "dress" | "coat";

/** Of a figure one metre tall: one step of the walk, how high the seat of `sit_stool` is, and where her head is. */
export const PACE = 0.2;
export const SEAT = 0.2;
const HEAD = 0.21;

/** Where that face is in the picture of them all. */
export const faceAt = (name: Face): [number, number] => {
  const i = FACES.indexOf(name);
  return [(i % 2) * 0.5, (Math.floor(i / 2) * 682) / 2048];
};

/**
 * How much each clip has to say after `dt` seconds on the way to `to` alone. All of them always make one whole, so
 * she never falls back to standing with her arms out, however often she changes her mind.
 */
export function blend(weights: Record<Clip, number>, to: Clip, dt: number, pace = 9): Record<Clip, number> {
  const k = 1 - Math.exp(-dt * pace);
  const next = { ...weights };
  for (const c of CLIPS) {
    const w = lerp(weights[c], c === to ? 1 : 0, k);
    next[c] = w < 0.002 ? 0 : w;
  }
  const sum = CLIPS.reduce((s, c) => s + next[c], 0);
  for (const c of CLIPS) next[c] /= sum;
  return next;
}

/**
 * How far into the walk she is, 0..1, after `steps` of her steps: the foot on the ground at a whole number is the
 * right one at an even step, or the left one if `leftFirst`.
 */
export const stepPhase = (steps: number, leftFirst: boolean): number => {
  const k = ((steps + (leftFirst ? 1 : 0)) / 2) % 1;
  return k < 0 ? k + 1 : k;
};

/** The colour of a light without how bright it is, and only `keep` of the colour: her white stays white. */
export function hue(c: Vector3, keep: number, out = new Vector3()): Vector3 {
  const top = Math.max(c.x, c.y, c.z, 1e-4);
  return out.set(1, 1, 1).lerp(new Vector3(c.x / top, c.y / top, c.z / top), keep);
}

const LOOK = {
  face: { edge: "#e9b588", much: 0.8, shade: "#fbe0c4", least: 0.65 },
  skin: { edge: "#e6a878", much: 0.9, shade: "#fbdcbc", least: 0 },
  atlas: { edge: "#aba6b3", much: 0.7, shade: "#ffffff", least: 0 },
} as const;

const VERTEX = `#include <common>
#include <skinning_pars_vertex>
varying vec3 w,n;varying vec2 t;uniform mat3 place;
void main(){
  #include <begin_vertex>
  #ifdef INK
    vec3 objectNormal=vec3(0.,1.,0.);
  #else
    vec3 objectNormal=vec3(normal);t=(place*vec3(uv,1.)).xy;
  #endif
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <skinning_vertex>
  vec4 p=modelMatrix*vec4(transformed,1.);w=p.xyz;n=mat3(modelMatrix)*objectNormal;gl_Position=projectionMatrix*viewMatrix*p;
}`;
const FRAGMENT = `varying vec3 w,n;varying vec2 t;uniform sampler2D map;uniform vec3 key,bright,dim,ink,glow,glowFrom,edge,shaded;uniform vec4 head;uniform float much,least,open;
${AIR_GLSL}
void main(){
#ifdef INK
  vec3 o=ink;
#else
  vec3 m=normalize(n),v=normalize(eye-w),c=texture2D(map,t).rgb;m*=dot(m,v)<-.2?-1.:1.;
  float side=1.-abs(dot(m,v));c*=mix(vec3(1.),edge,much*smoothstep(.5,1.,side));
  // two steps with a soft border; her head throws its shadow on the rest of her
  float k=smoothstep(.42,.58,dot(m,key)*.5+.5);
  vec3 q=head.xyz-w;float s=dot(q,key);if(s>0.&&least==0.)k*=smoothstep(head.w*.94,head.w*1.06,length(q-key*s));
  vec3 l=mix(dim*shaded,bright,mix(least,1.,k));
  vec3 g=normalize(glowFrom-w);l+=glow*smoothstep(.0,.35,dot(m,g))*(.25+.75*smoothstep(.35,.95,side));
  // the drawn eyes keep their own blue in coloured light
  float own=least>0.?smoothstep(.02,.3,c.b-c.r)*.55:0.;
  vec3 o=min(c*mix(l,vec3(dot(l,vec3(.333))),own),vec3(1.));
#endif
  gl_FragColor=vec4(mix(o,hazed(o,w),open)+dith(gl_FragCoord.xy),1.);
}`;

/**
 * The picture of her comes with the page's own files. Its two textures are taken through `<img>`: the page's rules
 * let a picture come from a blob, and nothing else.
 */
export function loadMiyo(): Promise<GLTF> {
  const loader = new GLTFLoader();
  loader.register((parser) => {
    (parser as unknown as { textureLoader: TextureLoader }).textureLoader = new TextureLoader(loader.manager);
    return { name: "pictures" };
  });
  return loader.loadAsync(url);
}

/** How she is lit: `open` is 1 in the open air, where far things pale. */
export function makeMiyo(gltf: GLTF, air: Pick<Air, "u">, outfit: Outfit, size: number, open: 0 | 1) {
  const group = gltf.scene;
  group.scale.setScalar(size);
  const light = {
    /** Where the light comes from, its colour on her, and the colour of her shade. */
    key: { value: new Vector3(0, 1, 0) },
    bright: { value: new Vector3(1, 1, 1) },
    dim: { value: new Vector3(0.78, 0.8, 0.88) },
    ink: { value: new Vector3() },
    /** A near fire: what it adds on the side it is on. */
    glow: { value: new Vector3() },
    glowFrom: { value: new Vector3(0, -9, 0) },
    head: { value: new Vector4(0, -9, 0, 0.1) },
  };
  const made = new Map<string, ShaderMaterial>();
  function paint(from: MeshStandardMaterial): ShaderMaterial {
    const had = made.get(from.name);
    if (had) return had;
    const map: Texture | null = from.map;
    const look = LOOK[from.name as keyof typeof LOOK] ?? LOOK.atlas;
    const tint = (hex: string) => ({ value: new Vector3().fromArray(new Color(hex).toArray()) });
    if (map) {
      map.colorSpace = NoColorSpace; // drawn as it is painted
      map.anisotropy = 8;
      map.needsUpdate = true;
      map.updateMatrix();
    }
    const m = new ShaderMaterial({
      uniforms: { ...air.u, ...light, map: { value: map }, place: { value: map?.matrix }, edge: tint(look.edge), shaded: tint(look.shade), much: { value: look.much }, least: { value: look.least }, open: { value: open } },
      ...(map ? {} : { defines: { INK: "" } }),
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      shadowSide: DoubleSide,
    });
    made.set(from.name, m);
    from.dispose();
    return m;
  }

  const node = new Map<string, Object3D>();
  const meshes: Mesh[] = [];
  group.traverse((x) => {
    if (!node.has(x.name)) node.set(x.name, x);
    if ((x as Partial<Mesh>).isMesh) meshes.push(x as Mesh);
  });
  for (const m of meshes) {
    const from = m.material as Material;
    m.material = paint(from as MeshStandardMaterial);
    m.frustumCulled = false;
    m.castShadow = from.name !== "outline" && !m.name.includes("frills");
  }
  const parts = (names: readonly string[], on: boolean) => {
    for (const n of names) for (const x of [node.get(n), node.get(`${n}_outline`)]) if (x) x.visible = on;
  };
  parts(["dress", "dress_frills", "arms", "shoes"], outfit === "dress");
  parts(["coat", "suitcase"], outfit === "coat");

  // Set down beside her, it is the same suitcase without her hand.
  const stood: Object3D[] = [];
  if (outfit === "coat") {
    for (const m of meshes) {
      if (!m.name.startsWith("suitcase")) continue;
      m.geometry.computeBoundingBox();
      const s = new Mesh(m.geometry, m.material);
      const { min, max } = m.geometry.boundingBox as Box3;
      s.position.set(Math.sign(min.x + max.x) * 0.09, -min.y, 0.02);
      s.rotation.y = 0.35;
      s.castShadow = m.castShadow;
      s.frustumCulled = false;
      s.visible = false;
      group.add(s);
      stood.push(s);
    }
  }

  const mixer = new AnimationMixer(group);
  const actions = {} as Record<Clip, AnimationAction>;
  for (const name of CLIPS) {
    const clip = gltf.animations.find((c) => c.name === name);
    if (!clip) throw new Error(`her figure has no clip ${name}`);
    actions[name] = mixer.clipAction(clip).play();
  }
  let weights = Object.fromEntries(CLIPS.map((c) => [c, c === "idle" ? 1 : 0])) as Record<Clip, number>;
  const bone = (name: string) => node.get(name) as Bone;
  const head = bone("head");
  // The mixer writes only what changed, so what is put on top of it is taken off again first.
  const nape = new Quaternion();
  let topped = false;
  const more = new Quaternion();
  const axis = { x: new Vector3(1, 0, 0), y: new Vector3(0, 1, 0) };
  const at = new Vector3();
  let blink = 2;
  let bagDown = false;

  return {
    group,
    light,
    size,
    /** The middle of her head, in the scene. */
    head: (out: Vector3) => head.localToWorld(out.set(0, HEAD, 0)),
    /** Without her outline she takes half the shapes. */
    plain(on: boolean) {
      const line = made.get("outline");
      if (line) line.visible = !on;
    },
    /**
     * A moment later. `phase` drives the walk by the way she went; `turn` and `nod` are her head's own;
     * `atOnce`: nobody sees her change over.
     */
    live(o: { clip: Clip; face: Face; dt: number; phase?: number; turn?: number; nod?: number; atOnce?: boolean }) {
      if (topped) head.quaternion.copy(nape);
      const to = actions[o.clip];
      if (weights[o.clip] === 0) to.time = 0;
      weights = blend(weights, o.clip, o.atOnce ? 99 : o.dt);
      for (const c of CLIPS) actions[c].setEffectiveWeight(weights[c]);
      actions.walk.setEffectiveTimeScale(0);
      if (o.phase !== undefined) actions.walk.time = o.phase * actions.walk.getClip().duration;
      mixer.update(o.dt);
      nape.copy(head.quaternion);
      topped = true;
      head.quaternion.premultiply(more.setFromAxisAngle(axis.y, o.turn ?? 0)).multiply(more.setFromAxisAngle(axis.x, o.nod ?? 0));

      blink -= o.dt;
      if (blink < -0.13) blink = 2 + Math.random() * 3.5;
      const face = blink < 0 && o.face !== "asleep" && o.face !== "glad" ? "blink" : o.face;
      const [x, y] = faceAt(face);
      const map = made.get("face")?.uniforms.map?.value as Texture | undefined;
      if (map && (map.offset.x !== x || map.offset.y !== y)) {
        map.offset.set(x, y);
        map.updateMatrix();
      }
      const down = outfit === "coat" && o.clip === "sit_floor";
      if (down !== bagDown) {
        bagDown = down;
        parts(["suitcase"], !down);
        for (const s of stood) s.visible = down;
      }
      group.updateMatrixWorld();
      this.head(at);
      light.head.value.set(at.x, at.y, at.z, 0.27 * size);
    },
    /** The clips there are, for looking through them. */
    actions,
    dispose() {
      mixer.stopAllAction();
      mixer.uncacheRoot(group);
      for (const m of meshes) (m as Partial<SkinnedMesh>).skeleton?.dispose();
      group.removeFromParent();
      letGo(group);
    },
  };
}
export type Miyo = ReturnType<typeof makeMiyo>;

/** How far she turns her head towards `to`, seen from `yaw`: no owl. */
export const headTurn = (yaw: number, to: number, most = 1.05) => {
  const d = (((to - yaw) % TAU) + TAU + Math.PI) % TAU;
  return clamp(d - Math.PI, -most, most);
};
