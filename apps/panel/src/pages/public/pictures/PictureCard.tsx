// A card of hers that is a picture. In a grid it lies still; `live` turns it with the pointer and,
// left alone, slowly by itself, so the light on it shows on a phone too.

import { type PointerEvent, type ReactNode, useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import "./picture-card.css";

export interface PictureCardFace {
  stars: number;
  title: string;
  /** Under the title: 她的日常, the day it happened, or who it was drawn for. */
  note: string;
  /** "No.03" or "1 / 1". */
  number: string;
  /** Where her face is in the picture (0 to 1), kept clear of the foil. */
  face_x: number;
  face_y: number;
}

const IDLE_MS = 1800;

export function Stars({ n, className }: { n: number; className?: string }) {
  if (n === 0) return null;
  return (
    <span className={className} role="img" aria-label={`${n} 星`}>
      {Array.from({ length: n }, (_, i) => (
        <svg key={i} viewBox="0 0 24 24" aria-hidden="true" style={{ "--i": i } as React.CSSProperties}>
          <path fill="currentColor" d="M12 2.2l2.9 6.3 6.9.8-5.1 4.7 1.4 6.8L12 17.4l-6.1 3.4 1.4-6.8L2.2 9.3l6.9-.8z" />
        </svg>
      ))}
    </span>
  );
}

/** Turns the card so that the light falls as if from (x, y), 0 to 1 across it. */
function tilt(el: HTMLElement, x: number, y: number) {
  const set = (name: string, value: string) => el.style.setProperty(name, value);
  set("--ry", `${(x - 0.5) * 22}deg`);
  set("--rx", `${(0.5 - y) * 18}deg`);
  set("--x", `${100 - x * 100}%`);
  set("--y", `${y * 100}%`);
  set("--gx", `${x * 100}%`);
  set("--gy", `${y * 100}%`);
  set("--h", String(Math.min(1, Math.hypot(x - 0.5, y - 0.5) * 1.8)));
}

export function PictureCard({
  face,
  src,
  live = false,
  words = true,
  landing = false,
  className,
  children,
}: {
  face: PictureCardFace;
  src: string;
  live?: boolean;
  /** Without them only the picture shows. */
  words?: boolean;
  /** Its stars land one by one, then its words come. */
  landing?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  const card = useRef<HTMLDivElement>(null);
  const held = useRef(Number.NEGATIVE_INFINITY);

  useEffect(() => {
    if (!live || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let frame = requestAnimationFrame(function turn(t) {
      if (card.current && t - held.current > IDLE_MS) {
        tilt(card.current, 0.5 + 0.42 * Math.sin(t / 1500), 0.5 + 0.25 * Math.cos(t / 1900));
      }
      frame = requestAnimationFrame(turn);
    });
    return () => cancelAnimationFrame(frame);
  }, [live]);

  const follow = (e: PointerEvent<HTMLDivElement>) => {
    if (!card.current) return;
    // The box around the card, which does not turn with it.
    const box = e.currentTarget.getBoundingClientRect();
    const part = (v: number) => Math.min(1, Math.max(0, v));
    tilt(card.current, part((e.clientX - box.left) / box.width), part((e.clientY - box.top) / box.height));
    held.current = performance.now();
  };

  return (
    <div className={cn(live && "[perspective:1100px]", className)} onPointerMove={live ? follow : undefined}>
      <div
        ref={card}
        className="pcard"
        data-stars={face.stars}
        data-live={live || undefined}
        data-landing={landing || undefined}
        style={{ "--n": face.stars, "--fx": `${face.face_x * 100}%`, "--fy": `${face.face_y * 100}%` } as React.CSSProperties}
      >
        <img src={src} alt={face.title} loading="lazy" draggable={false} />
        {words && (
          <>
            <span className="pcard-shade" />
            <Stars n={face.stars} className="pcard-stars" />
            <b className="pcard-title">{face.title}</b>
            <span className="pcard-note">{face.note}</span>
            <span className="pcard-number">{face.number}</span>
          </>
        )}
        {face.stars >= 4 && <span className="pcard-light" />}
        {live && <span className="pcard-glare" />}
        {children}
      </div>
    </div>
  );
}
