// The picture being drawn: pencil tries while `src` is null, then the finished picture drawn by hand
// once (`hand-drawing.ts`). With reduced motion there is one still sketch, then the picture.

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { CANVAS, DRAWING_SECONDS, type Drawing, handDrawing, rough } from "./hand-drawing";

export function HandDrawing({
  src,
  face = { x: 0.5, y: 0.35 },
  label,
  onDone,
  className,
}: {
  /** The finished picture; null while she is still at it. */
  src: string | null;
  face?: { x: number; y: number };
  label: string;
  onDone?: () => void;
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
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const play = (drawing: Drawing, seconds: number, end?: () => void) => {
      const start = performance.now();
      const tick = () => {
        const t = still ? seconds : Math.min(seconds, (performance.now() - start) / 1000);
        drawing.at(t);
        if (t < seconds) frame = requestAnimationFrame(tick);
        else end?.();
      };
      tick();
    };
    if (src === null) {
      if (still) rough(el).at(3.4);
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
  }, [src, x, y]);

  return <canvas ref={canvas} {...CANVAS} role="img" aria-label={label} className={cn("block aspect-[5/7] w-full rounded-[3px]", className)} />;
}
