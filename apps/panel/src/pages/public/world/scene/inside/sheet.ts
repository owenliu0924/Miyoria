// Every picture in the room on one sheet: the rug, the quilt, the drawings some presents are, the paper tags.

import { CanvasTexture } from "three";
import { hash, TAU } from "../math";
import type { Rect } from "./build";

const SIDE = 2048;
const CELL = 128;
const FONT = '"Klee One","jf-openhuninn-2.0","GenSenRounded TW","Noto Sans TC","Microsoft JhengHei",sans-serif';
type Pen = CanvasRenderingContext2D;

export const hashText = (s: string) => {
  let h = 7;
  for (const c of s) h = (Math.imul(h, 31) + (c.codePointAt(0) ?? 0)) | 0;
  return h;
};
/** One of `list`, always the same for `h` and `k`. */
export const pickOf = <T>(list: readonly [T, ...T[]], h: number, k: number): T => list[Math.floor(hash(h, k) * list.length)] ?? list[0];

const rectOf = (x: number, y: number, w: number, h: number): Rect => [(x + 1.5) / SIDE, 1 - (y + h - 1.5) / SIDE, (x + w - 1.5) / SIDE, 1 - (y + 1.5) / SIDE];

function rug(g: Pen) {
  const bands = ["#8f4a3f", "#d9ccb4", "#3f5686", "#d9ccb4", "#5e7eae", "#c9b897", "#8f4a3f", "#d9ccb4", "#34497a", "#cdbd9f", "#6d8fb8", "#d9ccb4"] as const;
  g.save();
  g.translate(256, 256);
  g.fillStyle = "#6b3a34";
  g.fillRect(-256, -256, 512, 512);
  for (let i = 0; i < 25; i++) {
    const r = 254 - i * 9.8;
    g.fillStyle = bands[Math.floor(i / 2) % bands.length] ?? bands[0];
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.fill();
    const n = Math.max(8, Math.round(r * 0.42));
    g.lineWidth = 3;
    for (let k = 0; k < n; k++) {
      const a = ((k + (i % 2) / 2) / n) * TAU;
      g.strokeStyle = k % 2 ? "rgba(255,250,235,.20)" : "rgba(30,20,40,.20)";
      g.beginPath();
      g.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      g.lineTo(Math.cos(a + 5 / r) * (r - 9), Math.sin(a + 5 / r) * (r - 9));
      g.stroke();
    }
    g.strokeStyle = "rgba(30,20,40,.28)";
    g.lineWidth = 1.4;
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.stroke();
  }
  g.restore();
}

function quilt(g: Pen) {
  const cloth = ["#34497a", "#e2d8c4", "#6f93ba", "#a4544a", "#46629a", "#d8c7a6", "#8fb6c6", "#2b3b66"] as const;
  g.save();
  g.translate(512, 0);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 6; x++) {
      const w = 512 / 6;
      const px = x * w;
      const py = y * 64;
      g.fillStyle = cloth[Math.floor(hash(x * 3 + 1, y * 5 + 2) * 8)] ?? cloth[0];
      g.fillRect(px, py, w + 1, 65);
      const k = Math.floor(hash(x + 9, y + 4) * 5);
      g.fillStyle = "rgba(255,250,240,.34)";
      if (k === 0) {
        for (let i = 0; i < 9; i++) {
          g.beginPath();
          g.arc(px + 14 + (i % 3) * 28, py + 12 + Math.floor(i / 3) * 20, 4, 0, TAU);
          g.fill();
        }
      }
      if (k === 1) for (let i = 0; i < 5; i++) g.fillRect(px, py + 5 + i * 13, w, 4);
      if (k === 2) {
        g.beginPath();
        g.moveTo(px + 22, py + 36);
        g.quadraticCurveTo(px + 42, py + 12, px + 62, py + 34);
        g.quadraticCurveTo(px + 44, py + 48, px + 22, py + 36);
        g.moveTo(px + 60, py + 34);
        g.lineTo(px + 74, py + 22);
        g.lineTo(px + 74, py + 44);
        g.fill();
      }
      g.strokeStyle = "rgba(20,20,40,.30)";
      g.lineWidth = 2;
      g.strokeRect(px, py, w, 64);
      g.setLineDash([5, 5]);
      g.strokeStyle = "rgba(255,255,255,.35)";
      g.strokeRect(px + 5, py + 5, w - 10, 54);
      g.setLineDash([]);
    }
  }
  g.restore();
}

function rice(c: Pen) {
  c.fillStyle = "#f6f2ea";
  c.fillRect(0, 0, CELL, CELL);
  for (let i = 0; i < 900; i++) {
    c.save();
    c.translate(hash(i, 1) * CELL, hash(i, 2) * CELL);
    c.rotate(hash(i, 3) * 3.2);
    c.fillStyle = "rgba(140,140,165,.20)";
    c.beginPath();
    c.ellipse(0.8, 1.4, 3.6, 3, 0, 0, TAU);
    c.fill();
    c.fillStyle = hash(i, 4) > 0.3 ? "#fffdf8" : "#faf6ee";
    c.beginPath();
    c.ellipse(0, 0, 3.2, 2.6, 0, 0, TAU);
    c.fill();
    c.restore();
  }
}

/** A few strokes: what a thing looks like when it is only a word. */
function doodle(c: Pen, name: string) {
  const h = hashText(name);
  const r = (i: number) => hash(h, i);
  const ink = pickOf(["#34497a", "#a4544a", "#4b7f8a", "#7a5a86"], h, 2);
  const line = (...pts: readonly (readonly [number, number])[]) => {
    c.beginPath();
    for (const [x, y] of pts) c.lineTo(x, y); // the first one only starts the line
  };
  const both = () => {
    c.fill();
    c.stroke();
  };
  const dot = (x: number, y: number, s: number) => {
    c.beginPath();
    c.arc(x, y, s, 0, TAU);
  };
  c.fillStyle = pickOf(["#f6f0e0", "#e9eef2", "#f3e8dc", "#e6efe8"], h, 1);
  c.fillRect(0, 0, CELL, CELL);
  c.strokeStyle = ink;
  c.fillStyle = pickOf(["#e0a04e", "#7fb6cf", "#d98a86", "#86a878"], h, 3);
  c.lineWidth = 5;
  const kind = /[海魚鯨貝]/.test(name) ? 0 : /[星月夜天]/.test(name) ? 1 : /[飯麵茶糖餅]/.test(name) ? 2 : /[雪冬山]/.test(name) ? 3 : 4 + Math.floor(r(4) * 3);
  if (kind === 0) {
    c.beginPath();
    c.moveTo(22, 68);
    c.bezierCurveTo(30, 28, 80, 30, 96, 64);
    c.bezierCurveTo(80, 92, 34, 94, 22, 68);
    both();
    line([114, 46], [94, 64], [114, 80]);
    c.stroke();
    c.fillStyle = ink;
    dot(42, 60, 4);
    c.fill();
  } else if (kind === 1) {
    c.beginPath();
    c.arc(60, 60, 30, 0.6, 5.2);
    c.quadraticCurveTo(52, 60, 84, 78);
    both();
    for (let i = 0; i < 5; i++) {
      const x = 18 + r(i + 10) * 92;
      const y = 14 + r(i + 20) * 96;
      line([x - 5, y], [x + 5, y]);
      c.stroke();
      line([x, y - 5], [x, y + 5]);
      c.stroke();
    }
  } else if (kind === 2) {
    c.beginPath();
    c.arc(64, 66, 34, 0, Math.PI);
    c.closePath();
    both();
    c.fillStyle = "#fff";
    c.beginPath();
    c.arc(64, 64, 27, Math.PI, 0);
    both();
    for (let i = 0; i < 3; i++) {
      c.beginPath();
      c.moveTo(46 + i * 18, 26);
      c.quadraticCurveTo(52 + i * 18, 20, 46 + i * 18, 12);
      c.stroke();
    }
  } else if (kind === 3) {
    line([10, 100], [46, 40], [66, 74], [82, 52], [118, 100]);
    c.closePath();
    both();
    dot(96, 28, 10);
    c.stroke();
  } else if (kind === 4) {
    line([34, 104], [34, 62], [64, 34], [94, 62], [94, 104]);
    c.closePath();
    both();
    c.strokeRect(54, 74, 20, 30);
    c.beginPath();
    c.moveTo(80, 40);
    c.quadraticCurveTo(90, 24, 82, 12);
    c.stroke();
  } else if (kind === 5) {
    dot(64, 58, 30);
    both();
    line([44, 34], [40, 12], [58, 28]);
    c.stroke();
    line([84, 34], [90, 12], [70, 28]);
    c.stroke();
    c.fillStyle = ink;
    for (const x of [53, 75]) {
      dot(x, 56, 4);
      c.fill();
    }
    c.beginPath();
    c.arc(64, 64, 9, 0.3, 2.8);
    c.stroke();
  } else {
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU;
      c.beginPath();
      c.ellipse(64 + Math.cos(a) * 20, 50 + Math.sin(a) * 20, 14, 11, a, 0, TAU);
      both();
    }
    c.fillStyle = "#f6f0e0";
    dot(64, 50, 9);
    both();
    line([64, 82], [62, 118]);
    c.stroke();
    c.beginPath();
    c.moveTo(63, 104);
    c.quadraticCurveTo(84, 102, 88, 88);
    c.stroke();
  }
}

function tag(c: Pen, name: string) {
  const word = [...name.replace(/[^\p{L}\p{N}]/gu, "")].slice(0, [...name].length < 3 ? 2 : 1).join("");
  c.fillStyle = "#efe6d2";
  c.fillRect(0, 0, CELL, CELL);
  c.strokeStyle = "#a4544a";
  c.lineWidth = 5;
  c.strokeRect(9, 9, 110, 110);
  c.fillStyle = "#2f3f6e";
  c.textAlign = "center";
  c.textBaseline = "middle";
  c.font = `700 ${word.length > 1 ? 50 : 80}px ${FONT}`;
  c.fillText(word, 64, 68);
}

export function makeSheet() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIDE;
  const g = canvas.getContext("2d");
  if (!g) throw new Error("no canvas to draw on");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, SIDE, SIDE);
  rug(g);
  quilt(g);
  const per = SIDE / CELL;
  let used = 0;
  /** The next free square, from 512 down; the last row stays white. */
  const cell = (draw: (c: Pen) => void): Rect => {
    const x = (used % per) * CELL;
    const y = 512 + Math.floor(used / per) * CELL;
    if (y + CELL > SIDE - CELL) return rectOf(SIDE - 8, SIDE - 8, 4, 4);
    used += 1;
    g.save();
    g.beginPath();
    g.rect(x, y, CELL, CELL);
    g.clip();
    g.translate(x, y);
    g.lineCap = g.lineJoin = "round";
    draw(g);
    g.restore();
    return rectOf(x, y, CELL, CELL);
  };
  const texture = new CanvasTexture(canvas);
  texture.anisotropy = 4;
  return {
    texture,
    rug: rectOf(0, 0, 512, 512),
    quilt: rectOf(512, 0, 512, 512),
    rice: cell(rice),
    tag: (name: string) => cell((c) => tag(c, name)),
    drawing: (name: string) => cell((c) => doodle(c, name)),
  };
}
export type PictureSheet = ReturnType<typeof makeSheet>;
