// Two things of hers that stand without her: her suitcase, and the fin that did not fit into the snow hole.

import { TorusGeometry } from "three";
import { ball, box, type Shapes } from "./shapes";

const C = { back: "#1c5687", belly: "#bfe6ec", red: "#a4402f", dark: "#2b2c40" } as const;

export const fluke = (s: Shapes, side: number, y = -0.15, z = -0.88) =>
  s.add(ball(1), C.belly, { top: C.back, from: 0.25, to: 0.6, p: [side * 0.115, y, z], r: [0.35, side * 0.55, side * 0.1], s: [0.15, 0.022, 0.07] });

export const suitcase = (s: Shapes, x: number, y: number) =>
  s
    .add(box(0.075, 0.22, 0.32), C.red, { p: [x, y, 0] })
    .add(box(0.079, 0.026, 0.325), "#6d2b26", { p: [x, y + 0.05, 0] })
    .add(new TorusGeometry(0.04, 0.009, 5, 10, Math.PI).rotateY(Math.PI / 2), C.dark, { p: [x, y + 0.11, 0] });
