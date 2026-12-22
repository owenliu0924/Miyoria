// The picture being drawn: pencil tries while `src` is null, then the finished picture drawn by hand
// once (`hand-drawing.ts`). With reduced motion there is one still sketch, then the picture.

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { CANVAS, DRAWING_SECONDS, type Drawing, handDrawing, rough } from "./hand-drawing";

/** The paper by the light of the star: evening away from it, and gold where it is. */
function shine(page: CanvasRenderingContext2D, at: readonly [number, number] | null) {
  const { width, height } = page.canvas;
  const [x, y] = at ?? [width * 0.72, height * 0.9];
  const evening = page.createRadialGradient(x, y, 0, x, y, height * 0.85);
  evening.addColorStop(0, "#fff3d2");
  evening.addColorStop(0.3, "#e6d3ae");
  evening.addColorStop(1, "#6f7596");
  page.globalCompositeOperation = "multiply";
  page.fillStyle = evening;
  page.fillRect(0, 0, width, height);
  const glow = page.createRadialGradient(x, y, 0, x, y, 74);
  glow.addColorStop(0, "#fffbe8");
  glow.addColorStop(0.09, "#ffe6a3");
  glow.addColorStop(0.3, "#ffc65566");
  glow.addColorStop(1, "#ffb02000");
  page.globalCompositeOperation = "source-over";
  page.fillStyle = glow;
  page.fillRect(x - 74, y - 74, 148, 148);
}

export function HandDrawing({
  src,
  face = { x: 0.5, y: 0.35 },
  label,
  onDone,
  star = false,
  resting = false,
  className,
}: {
  /** The finished picture; null while she is still at it. */
  src: string | null;
  face?: { x: number; y: number };
  label: string;
  onDone?: () => void;
  /** She draws with the star she picked up: its light is where the pencil is. */
  star?: boolean;
  /** Nobody draws now: one sketch lies there. */
  resting?: boolean;
  className?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const done = useRef(onDone);
  done.current = onDone;
  const { x, y } = face;

  useEffect(() => {
    const el = canvas.current;
    // Without a canvas there is nothing to animate: the picture simply comes.
    if (!el?.getContext("2d")) {
      if (src !== null) done.current?.();
      return;
    }
    let frame = 0;
    let gone = false;
    const still = resting || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const page = el.getContext("2d");
    const play = (drawing: Drawing, seconds: number, end?: () => void) => {
      let t = 0;
      let last = performance.now();
      const tick = () => {
        // Behind another tab there are no frames, and no time passes either.
        const now = performance.now();
        t = still ? seconds : Math.min(seconds, t + Math.min(0.1, (now - last) / 1000));
        last = now;
        const at = drawing.at(t);
        if (star && page) shine(page, at);
        if (t < seconds) frame = requestAnimationFrame(tick);
        else end?.();
      };
      tick();
    };
    if (src === null) {
      if (still) {
        rough(el).at(5.7);
        if (star && page) shine(page, null);
      }
      else play(rough(el), Number.POSITIVE_INFINITY);
    } else {
      const picture = new Image();
      picture.src = src;
      picture.decode().then(
        () => {
          if (!gone) play(handDrawing(el, picture, { x, y }), DRAWING_SECONDS, () => done.current?.());
        },
        () => {
          if (!gone) done.current?.();
        },
      );
    }
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
    };
  }, [src, x, y, star, resting]);

  return <canvas ref={canvas} {...CANVAS} role="img" aria-label={label} className={cn("block aspect-[5/7] w-full rounded-[3px]", className)} />;
}
