// The canvas behind a draw: the snowfield at night with the stars that fall, and the card's picture over
// it. Plain WebGL, so that nobody downloads `three` for a card. It only paints the moment it is told.

import { figures } from "./figure";
import { FULL_SCREEN, MOST_STARS, NIGHT, PICTURE, PICTURE_BOX } from "./glsl";

export type Colour = readonly [number, number, number];

export interface FallingStar {
  /** In heights of the screen from the middle of the horizon, y up. */
  x: number;
  y: number;
  light: number;
  tail: number;
  colour: Colour;
  /** 0 while it falls, then up to 1 as its light runs over the snow. */
  spread: number;
}

export interface NightState {
  time: number;
  /** Where the horizon is, in heights from the middle of the screen. */
  horizon: number;
  aurora: number;
  tint: Colour;
  stars: readonly FallingStar[];
  /** Which way they fall. */
  heading: readonly [number, number];
  /** Her feet, her height, and whether she holds the star up. */
  her: { x: number; y: number; tall: number; holds: boolean } | null;
  zoom: number;
  /** The place looked at, and where it is on the screen (both from the middle of the horizon). */
  focus: readonly [number, number];
  anchor: readonly [number, number];
  /** 1: only a background. */
  dim: number;
}

export interface PictureState {
  /** The box, in CSS pixels from the top left of the canvas. */
  box: { x: number; y: number; w: number; h: number };
  /** The part of the picture in it, 0 to 1. */
  part: { x: number; y: number; w: number; h: number };
  /** Where its lines begin: her face, or the middle of what is seen. */
  from: { x: number; y: number };
  lines: number;
  sweep: number;
  corner: number;
  shown: number;
  light: Colour;
}

export interface Night {
  paint(night: NightState, picture: PictureState | null): void;
  /** The picture `paint` draws from now on. */
  load(image: HTMLImageElement): void;
  info(): { ratio: number; frames: number };
  dispose(): void;
}

function program(gl: WebGL2RenderingContext, vertex: string, fragment: string) {
  const made = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) throw new Error("no shader");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader) ?? "shader");
    gl.attachShader(made, shader);
    gl.deleteShader(shader);
  }
  gl.bindAttribLocation(made, 0, "at");
  gl.linkProgram(made);
  const places = new Map<string, WebGLUniformLocation | null>();
  const at = (name: string) => {
    let place = places.get(name);
    if (place === undefined) {
      place = gl.getUniformLocation(made, name);
      places.set(name, place);
    }
    return place;
  };
  return { made, at };
}

function texture(gl: WebGL2RenderingContext, unit: number, wrap: number): WebGLTexture | null {
  const made = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, made);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  return made;
}

/** The same grain every time. */
function grain(): Uint8Array {
  let s = 20261222;
  return Uint8Array.from({ length: 256 * 256 * 4 }, () => {
    s = (s * 48271) % 2147483647;
    return s >> 8;
  });
}

/** A frame slower than this for a while costs pixels. */
const SLOW_MS = 19;

/** Throws where there is no WebGL 2. `onLost`: the browser took the graphics away. */
export function mountNight(canvas: HTMLCanvasElement, onLost?: () => void): Night {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "high-performance" });
  if (!gl) throw new Error("no WebGL 2");
  const night = program(gl, FULL_SCREEN, NIGHT);
  const picture = program(gl, PICTURE_BOX, PICTURE);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

  texture(gl, 0, gl.REPEAT);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, grain());
  texture(gl, 1, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, figures());
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  let loaded: WebGLTexture | null = null;

  // A full-screen shader over every pixel of a phone is a waste: the night is soft anyway.
  let ratio = Math.min(window.devicePixelRatio || 1, Math.min(window.innerWidth, window.innerHeight) < 600 ? 1.6 : 1.5);
  const least = 0.75;
  let frames = 0;
  let last = 0;
  let slow = 0;
  let counted = 0;

  const places = new Float32Array(MOST_STARS * 4);
  const shines = new Float32Array(MOST_STARS * 4);
  const lost = (e: Event) => {
    e.preventDefault();
    onLost?.();
  };
  canvas.addEventListener("webglcontextlost", lost);

  function resize() {
    const w = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const h = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    gl?.viewport(0, 0, w, h);
  }

  function pace() {
    const now = performance.now();
    const took = now - last;
    last = now;
    frames += 1;
    if (took > 250 || frames < 20) return;
    slow += took;
    counted += 1;
    if (counted < 40) return;
    if (slow / counted > SLOW_MS && ratio > least) ratio = Math.max(least, ratio * 0.82);
    slow = counted = 0;
  }

  return {
    paint(s, p) {
      if (gl.isContextLost()) return;
      pace();
      resize();
      const [w, h] = [canvas.width, canvas.height];
      gl.disable(gl.BLEND);
      // biome-ignore lint/correctness/useHookAtTopLevel: WebGL's own method, not a hook.
      gl.useProgram(night.made);
      const u = night.at;
      gl.uniform2f(u("size"), w, h);
      gl.uniform1f(u("time"), s.time);
      gl.uniform1f(u("horizon"), s.horizon);
      gl.uniform1f(u("aurora"), s.aurora);
      gl.uniform1f(u("dim"), s.dim);
      gl.uniform1f(u("zoom"), s.zoom);
      gl.uniform2f(u("focus"), ...s.focus);
      gl.uniform2f(u("anchor"), ...s.anchor);
      gl.uniform3f(u("tint"), ...s.tint);
      gl.uniform2f(u("heading"), ...s.heading);
      const stars = s.stars.slice(0, MOST_STARS);
      stars.forEach((star, i) => {
        places.set([star.x, star.y, star.light, star.tail], i * 4);
        shines.set([...star.colour, star.spread], i * 4);
      });
      gl.uniform1f(u("count"), stars.length);
      gl.uniform4fv(u("place"), places);
      gl.uniform4fv(u("shine"), shines);
      gl.uniform4f(u("her"), s.her?.x ?? 0, s.her?.y ?? 0, s.her?.tall ?? 0, s.her?.holds ? 1 : 0);
      gl.uniform1i(u("grain"), 0);
      gl.uniform1i(u("figure"), 1);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      if (!p || !loaded || p.shown <= 0) return;
      gl.enable(gl.BLEND);
      // biome-ignore lint/correctness/useHookAtTopLevel: WebGL's own method, not a hook.
      gl.useProgram(picture.made);
      const v = picture.at;
      const [cw, ch] = [canvas.clientWidth || 1, canvas.clientHeight || 1];
      const { box, part } = p;
      gl.uniform4f(v("box"), (box.x / cw) * 2 - 1, 1 - ((box.y + box.h) / ch) * 2, (box.w / cw) * 2, (box.h / ch) * 2);
      gl.uniform2f(v("pixels"), (box.w / cw) * w, (box.h / ch) * h);
      gl.uniform4f(v("part"), part.x, part.y, part.w, part.h);
      gl.uniform2f(v("face"), p.from.x, p.from.y);
      gl.uniform1f(v("lines"), p.lines);
      gl.uniform1f(v("sweep"), p.sweep);
      gl.uniform1f(v("corner"), (p.corner / cw) * w);
      gl.uniform1f(v("time"), s.time);
      gl.uniform1f(v("shown"), p.shown);
      gl.uniform3f(v("light"), ...p.light);
      gl.uniform1i(v("picture"), 2);
      gl.uniform1i(v("grain"), 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    },
    load(image) {
      if (loaded) gl.deleteTexture(loaded);
      loaded = texture(gl, 2, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    },
    info: () => ({ ratio, frames }),
    dispose() {
      canvas.removeEventListener("webglcontextlost", lost);
      // Given back once the canvas has left the page; one still in it may be mounted again.
      setTimeout(() => {
        if (!canvas.isConnected) gl.getExtension("WEBGL_lose_context")?.loseContext();
      }, 1_000);
    },
  };
}
