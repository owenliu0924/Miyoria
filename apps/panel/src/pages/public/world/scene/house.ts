// Her house: plain boards, a heavy roof, the west side under the drift. What friends gave her for the road stays
// here, and the outside shows that it fills up: by count, never one model per thing.

import { BufferGeometry, ExtrudeGeometry, Float32BufferAttribute, Group, Mesh, Points, type Scene, ShaderMaterial, Shape, Vector3 } from "three";
import { AIR_GLSL, type Air } from "./air";
import type { Drifts } from "./drifts";
import type { Ground } from "./ground";
import { HOUSE, hash, lerp, path, smooth } from "./math";
import { ball, box, cyl, paint, Shapes, tube, WHITE } from "./shapes";

const { long: LONG, broad: BROAD, wall: WALL, ridge: RIDGE } = HOUSE;
const POST = "#443d49";
const TONES = ["#74676a", "#7f7173", "#6b6067", "#887a79", "#796c70"];
const tone = (i: number) => TONES[Math.floor(hash(i, 4) * 5)] ?? POST;
/** Bigger than life the farther she is, so it stays a house to look back at. */
const HOUSE_SEEN = 4600;

/** Where her shape stands in the front window. */
const HER_X = -0.68;
const HER_Z = -LONG / 2 - 0.062;

/** With how many things each sign appears outside. */
export const SIGNS = { crates: 1, lantern: 3, window: 6, more: 10 } as const;

function walls(): Shapes {
  const b = new Shapes();
  for (let i = 0; i < 11; i++) {
    for (const s of [-1, 1]) b.add(box(0.07, 0.205, LONG), tone(i + s * 20), { p: [(s * BROAD) / 2, 0.1 + i * 0.215, 0], r: [0, 0, s * -0.07] });
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 24; i++) {
      const x = -BROAD / 2 + ((i + 0.5) * BROAD) / 24;
      const h = WALL + 0.1 + (RIDGE - WALL) * (1 - Math.abs(x) / (BROAD / 2)); // up into the roof
      b.add(box(BROAD / 24 - 0.012, h, 0.07), tone(i + 40 + s * 30), { p: [x, h / 2, (s * LONG) / 2] });
    }
  }
  for (const x of [-1, 1]) for (const z of [-1, 1]) b.add(box(0.2, WALL + 0.1, 0.2), POST, { p: [(x * BROAD) / 2, WALL / 2, (z * LONG) / 2] });
  return b;
}

function roof(b: Shapes) {
  const e = BROAD / 2 + 0.5;
  const y = WALL - 0.42;
  const boards = new Shape();
  boards.moveTo(-e, y);
  boards.lineTo(0, RIDGE + 0.02);
  boards.lineTo(e, y);
  boards.lineTo(e + 0.02, y + 0.1);
  boards.lineTo(0, RIDGE + 0.16);
  boards.lineTo(-e - 0.02, y + 0.1);
  b.add(new ExtrudeGeometry(boards, { depth: LONG + 0.9, bevelEnabled: false }), "#3d3844", { p: [0, 0, -(LONG + 0.9) / 2] });
  const snow = new Shape();
  snow.moveTo(-e - 0.03, y + 0.09);
  snow.bezierCurveTo(-e - 0.2, y + 0.3, -e + 0.1, y + 0.52, -e + 0.5, y + 0.86);
  snow.lineTo(-0.55, RIDGE + 0.2);
  snow.bezierCurveTo(-0.25, RIDGE + 0.5, 0.2, RIDGE + 0.5, 0.5, RIDGE + 0.16);
  snow.lineTo(e - 0.4, y + 0.72);
  snow.bezierCurveTo(e, y + 0.42, e + 0.15, y + 0.28, e + 0.03, y + 0.09);
  snow.lineTo(0, RIDGE + 0.14);
  const thick = new ExtrudeGeometry(snow, { depth: LONG + 0.5, bevelEnabled: true, bevelSize: 0.1, bevelThickness: 0.2, bevelSegments: 4, curveSegments: 10 });
  b.add(thick, WHITE, { p: [0, 0.02, -(LONG + 0.5) / 2] });
  // the chimney
  b.add(box(0.72, 2.1, 0.72), "#5b5865", { p: [-0.75, RIDGE + 0.15, 1.5] })
    .add(box(0.88, 0.16, 0.88), "#4b4855", { p: [-0.75, RIDGE + 1.2, 1.5] })
    .add(ball(1, 16, 8), WHITE, { p: [-0.95, RIDGE + 1.3, 1.62], s: [0.33, 0.12, 0.3] });
}

function door(b: Shapes) {
  const x = BROAD / 2;
  b.add(box(0.09, 1.95, 1), "#3c3440", { p: [x + 0.05, 0.98, 1.35] })
    .add(box(0.05, 1.84, 0.86), "#5d4238", { p: [x + 0.09, 0.95, 1.35] })
    .add(ball(0.045, 8, 6), "#302b36", { p: [x + 0.15, 0.95, 1.03] })
    .add(box(0.55, 0.16, 1.3), "#6a5f63", { p: [x + 0.4, 0.06, 1.35] });
  // a stack of cut wood beside it
  for (let r = 0; r < 4; r++) {
    for (let i = 0; i < 6 - (r % 2); i++) {
      b.add(cyl(0.1, 0.1, 0.5, 9).rotateZ(Math.PI / 2), r % 2 ? "#75665f" : "#6a5c58", { p: [x + 0.34, 0.1 + r * 0.175, 2.35 + i * 0.2 + (r % 2) * 0.1] });
    }
  }
}

/** One window: its frame goes with the walls, the glass is its own mesh so it can be lit alone. */
function pane(b: Shapes, x: number, z: number, turn: number): Shapes {
  const glass = new Shapes();
  const put = (into: Shapes, g: BufferGeometry, color: string, px: number, py: number, pz: number) => {
    const v = new Vector3(px, py, pz).applyAxisAngle(new Vector3(0, 1, 0), turn);
    into.add(g, color, { p: [x + v.x, 1.3 + v.y, z + v.z], r: [0, turn, 0] });
  };
  put(glass, box(1.02, 0.92, 0.02), WHITE, 0, 0, 0.045);
  for (const s of [-1, 1]) {
    put(b, box(0.1, 1.12, 0.1), POST, s * 0.56, 0, 0.05);
    put(b, box(1.22, 0.1, 0.12), POST, 0, s * 0.51, 0.05);
  }
  put(b, box(0.045, 0.92, 0.05), POST, 0, 0, 0.06);
  put(b, box(1.02, 0.045, 0.05), POST, 0, 0.06, 0.06);
  put(b, box(1.16, 0.07, 0.16), WHITE, 0, -0.47, 0.11);
  return glass;
}

/** Things that came home and did not all fit: a low stack against the wall under the window. */
function crates(many: boolean): Shapes {
  const s = new Shapes();
  const z = -LONG / 2 - 0.36;
  const crate = (x: number, y: number, w: number, h: number, color: string, turn: number) =>
    s
      .add(box(w, h, 0.5), color, { p: [x, y + h / 2, z], r: [0, turn, 0] })
      .add(box(w + 0.03, 0.05, 0.53), POST, { p: [x, y + h * 0.72, z], r: [0, turn, 0] });
  crate(1.35, 0, 0.72, 0.46, "#8a7566", 0.08);
  crate(1.28, 0.46, 0.5, 0.32, "#6f7486", -0.16);
  s.add(ball(1, 14, 8), WHITE, { p: [1.28, 0.79, z], s: [0.26, 0.07, 0.25] });
  if (many) {
    crate(2.02, 0, 0.5, 0.62, "#7c6a63", -0.05);
    s.add(cyl(0.2, 0.17, 0.4, 14), "#8d6a55", { p: [0.68, 0.2, z] }).add(ball(1, 14, 8), WHITE, { p: [2.02, 0.63, z], s: [0.27, 0.08, 0.26] });
  }
  return s;
}

const lanternPost = () =>
  new Shapes()
    .add(cyl(0.03, 0.035, 1.5, 8), POST, { p: [3.5, 0.75, 0.35] })
    .add(box(0.36, 0.035, 0.035), POST, { p: [3.64, 1.48, 0.35] })
    .add(cyl(0.02, 0.11, 0.07, 10), POST, { p: [3.78, 1.42, 0.35] })
    .add(cyl(0.08, 0.08, 0.03, 10), POST, { p: [3.78, 1.17, 0.35] });

function smokeOf(air: Air) {
  const n = 90;
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute(new Float32Array(n * 3), 3));
  g.setAttribute("k", new Float32BufferAttribute(Array.from({ length: n }, (_, i) => i / n), 1));
  const uniforms = { ...air.u, scale: { value: 1 }, big: { value: 1 } };
  const smoke = new Points(
    g,
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms,
      vertexShader: `attribute float k;uniform float time,scale,big;varying float a;varying vec3 w;
void main(){
  float t=fract(k+time*.018);
  vec3 p=vec3(-.75,5.8,1.5)+vec3(t*t*13.+t*2.+sin(t*9.+time*.3)*.45*t,t*13.-t*t*4.,sin(t*7.-time*.22)*.7*t);
  vec4 q=modelMatrix*vec4(p,1.);w=q.xyz;vec4 m=viewMatrix*q;a=smoothstep(0.,.05,t)*pow(1.-t,1.6);
  gl_PointSize=clamp(scale*big*(.5+t*3.2)/-m.z,1.,190.);gl_Position=projectionMatrix*m;
}`,
      fragmentShader: `varying float a;varying vec3 w;${AIR_GLSL}
void main(){float d=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(hazed(mix(shade,low,.55),w),a*.30*pow(max(0.,1.-d*d),1.5));}`,
    }),
  );
  smoke.frustumCulled = false;
  smoke.renderOrder = 5;
  return { smoke, uniforms };
}

/** The window as a point of light, for when the house is too far to have one. */
function spark() {
  const g = new BufferGeometry();
  g.setAttribute("position", new Float32BufferAttribute([-0.9, 1.3, -LONG / 2 - 0.1], 3));
  const uniforms = { on: { value: 0 }, ratio: { value: 1 } };
  const dot = new Points(
    g,
    new ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms,
      vertexShader: "uniform float ratio;void main(){gl_PointSize=5.6*ratio;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader: "uniform float on;void main(){gl_FragColor=vec4(1.,.76,.46,on*smoothstep(.5,.2,length(gl_PointCoord-.5)));}",
    }),
  );
  dot.frustumCulled = false;
  dot.renderOrder = 6;
  return { dot, uniforms };
}

export function makeHouse(scene: Scene, air: Air, drifts: Drifts, ground: Ground, from: number) {
  const at = new Vector3(path(0) + 1.5, 0, from + 10.5);
  drifts.heap(at.x - 4, at.z + 2, 2.6, 60);
  drifts.heap(at.x - 4.9, at.z + 0.6, 1.75, 3.1);
  ground.own.home.value.set(at.x, at.z);

  const wood = paint(air);
  const b = walls();
  roof(b);
  door(b);
  /** `on` 0..1: a window is lit by the hour, and only while there is somebody or something to light it for. */
  const glassOf = (shapes: Shapes, on: number) => {
    const uniforms = { ...air.u, on: { value: on } };
    const mesh = new Mesh(
      shapes.geometry(),
      new ShaderMaterial({
        uniforms,
        vertexShader:
          "varying vec3 w;varying float y;void main(){vec4 p=modelMatrix*vec4(position,1.);y=position.y;w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}",
        fragmentShader: `varying vec3 w;varying float y;uniform float on;${AIR_GLSL}
void main(){vec3 c=mix(amb*vec3(.55,.5,.5),mix(vec3(.90,.52,.26),vec3(1.,.80,.52),smoothstep(.9,1.6,y)),(.25+.75*lamp)*on);gl_FragColor=vec4(mix(c,hazed(c,w),.45),1.);}`,
      }),
    );
    return { mesh, uniforms };
  };
  const front = glassOf(pane(b, -0.9, -LONG / 2, Math.PI), 1);
  const side = glassOf(pane(b, BROAD / 2, -1.2, Math.PI / 2), 0);
  const light = glassOf(new Shapes().add(cyl(0.075, 0.075, 0.2, 12), WHITE, { p: [3.78, 1.29, 0.35] }), 1);
  const lantern = new Group();
  lantern.add(lanternPost().mesh(wood), light.mesh);
  const few = crates(false).mesh(wood);
  const many = crates(true).mesh(wood);

  // Her shape against the light while she is in and awake.
  const inside = new Mesh(
    new Shapes()
      .add(ball(1), "#3a2830", { p: [HER_X, 1.2, HER_Z], s: [0.135, 0.145, 0.006] })
      .add(ball(1), "#3a2830", { p: [HER_X, 1.0, HER_Z], s: [0.18, 0.15, 0.006] })
      .add(ball(1), "#3a2830", { p: [HER_X + 0.17, 1.22, HER_Z], r: [0, 0, 0.3], s: [0.075, 0.024, 0.006] })
      .add(ball(1), "#3a2830", { p: [HER_X - 0.17, 1.22, HER_Z], r: [0, 0, -0.3], s: [0.075, 0.024, 0.006] })
      .add(tube([[HER_X, 1.33, HER_Z], [HER_X + 0.01, 1.4, HER_Z], [HER_X - 0.06, 1.43, HER_Z], [HER_X - 0.1, 1.39, HER_Z]], () => 0.009, 8, 5), "#3a2830")
      .geometry(),
    new ShaderMaterial({
      uniforms: air.u,
      transparent: true,
      vertexShader: "void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader: "uniform float lamp;void main(){gl_FragColor=vec4(.30,.17,.13,.35+.5*lamp);}",
    }),
  );
  const { smoke, uniforms: smokeU } = smokeOf(air);
  const { dot, uniforms: dotU } = spark();

  const house = new Group();
  house.add(b.mesh(wood), front.mesh, side.mesh, inside, few, many, lantern, smoke, dot);
  house.position.copy(at);
  scene.add(house);
  const rest = drifts.height(at.x + 1.5, at.z) - 0.15;

  return {
    group: house,
    /** `count`: how many things came home; `inside`: she is in, `asleep` or not. */
    show(count: number, home: boolean, asleep: boolean) {
      inside.visible = home && !asleep;
      front.uniforms.on.value = home && asleep ? 0.3 : 1;
      const second = count >= SIGNS.window ? (home && asleep ? 0.2 : 1) : 0;
      side.uniforms.on.value = second;
      ground.own.windows.value.set(front.uniforms.on.value, second);
      few.visible = count >= SIGNS.crates && count < SIGNS.more;
      many.visible = count >= SIGNS.more;
      lantern.visible = count >= SIGNS.lantern;
    },
    size(scale: number, ratio: number) {
      smokeU.scale.value = scale;
      dotU.ratio.value = ratio;
    },
    /** `away`: how far she is from it, in metres. */
    frame(away: number) {
      const k = 1 + Math.min(away, 2000) / 720;
      house.scale.setScalar(k);
      house.position.y = rest + (k - 1) * 1.1;
      house.visible = away < HOUSE_SEEN && air.u.paper.value < 0.6;
      dotU.on.value = smooth(120, 500, away) * smooth(3600, 2300, away) * lerp(0, 1, air.u.lamp.value);
      smokeU.big.value = k;
      const shine = lantern.visible ? air.u.lamp.value * 0.8 * smooth(120, 30, away) : 0;
      ground.own.porch.value.set(at.x + 3.78, at.z + 0.35, shine);
    },
  };
}
export type House = ReturnType<typeof makeHouse>;
