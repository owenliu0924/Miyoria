// The snowfield at night behind the banner: her, the aurora, and a star now and then. It rests while
// nobody can see it, and is one still picture with reduced motion.

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import type { Night, NightState } from "./night";
import { restAt } from "./timeline";

/** Calm enough for half the frames, and half the battery. */
const FRAME_MS = 1000 / 31;
const STAR_EVERY = 11;

/** A faint star crosses the sky now and then. */
function withStar(s: NightState, t: number, aspect: number): NightState {
  const n = Math.floor(t / STAR_EVERY);
  const u = (t - n * STAR_EVERY - 6) / 1.5;
  if (u < 0 || u > 1) return s;
  const side = ((n * 0.618) % 1) - 0.5;
  return {
    ...s,
    heading: [-0.8, -0.6],
    stars: [
      { x: side * aspect * 0.8 + 0.3 - u * 0.5, y: 0.72 - u * 0.37, light: 0.24 * Math.sin(Math.PI * u), tail: 0.3 * Math.sin(Math.PI * u) + 0.001, colour: [0.6, 0.8, 1], spread: 0 },
    ],
  };
}

export function NightBack({ resting, className }: { resting: boolean; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const rest = useRef(resting);
  rest.current = resting;

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    let night: Night | null = null;
    let frame = 0;
    let gone = false;
    let seen = true;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const watch = typeof IntersectionObserver === "undefined" ? null : new IntersectionObserver(([e]) => {
      seen = e?.isIntersecting ?? true;
    });
    watch?.observe(el);
    let last = 0;
    let t = 20;
    const paint = () => {
      const aspect = el.clientWidth / Math.max(1, el.clientHeight);
      night?.paint(still ? restAt(t, aspect, null, 0) : withStar(restAt(t, aspect, null, 0), t, aspect), null);
    };
    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (!seen || rest.current || now - last < FRAME_MS - 4) return;
      t += Math.min(0.1, (now - last) / 1000);
      last = now;
      paint();
    };
    // Its own chunk: the page is there before the snow is.
    import("./night").then(({ mountNight }) => {
      if (gone) return;
      try {
        night = mountNight(el, () => el.removeAttribute("data-on"));
      } catch {
        return;
      }
      paint();
      el.dataset.on = "";
      if (still) window.addEventListener("resize", paint);
      else frame = requestAnimationFrame(tick);
    }, () => undefined);
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", paint);
      watch?.disconnect();
      night?.dispose();
    };
  }, []);

  return <canvas ref={canvas} aria-hidden className={cn("night-back", className)} />;
}
