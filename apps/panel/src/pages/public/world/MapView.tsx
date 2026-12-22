// The map: the snow from high above as paper, and drawn on it her line from the house to where she is, with a
// small mark for each thing she found. The edge of the trees is there because it can be seen from her door on;
// what she has not found is nowhere on it.

import { useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Journey } from "@miyoria/contracts/api";
import { WORLD } from "@/lib/world";
import { isOut, mapAside, mapHeight, metresAt, spread } from "./journey";
import { FindMark, HouseMark } from "./Marks";
import { hash } from "./scene/math";

/** The part of the picture the map keeps clear, in pixels: the words at the foot, the header above. */
const FOOT = 112;
const TOP = 34;
const LABEL = 26;

/** A scatter of small spruces from the forest's edge up, thicker towards the back; the nearer ones last. */
function trees(width: number, edgeY: number): { x: number; y: number; s: number }[] {
  const out: { x: number; y: number; s: number }[] = [];
  const many = Math.round((width * (edgeY + 14)) / 330);
  for (let i = 0; i < many; i++) {
    const up = hash(i, 1) ** 0.8;
    // the edge itself is not a ruler's
    const shore = 9 * Math.sin(i * 7.1) + 7 * Math.sin((hash(i, 2) * width) / 90);
    out.push({ x: hash(i, 2) * (width + 20) - 10, y: edgeY + shore * (1 - up) - up * (edgeY + 14), s: 0.7 + hash(i, 3) * 0.7 });
  }
  return out.sort((p, q) => p.y - q.y);
}

export function MapView({ journey, now, onEnter }: { journey: Journey; now: number; onEnter: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    const o = new ResizeObserver(read);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  const { w, h } = size;
  const sway = Math.min(70, w * 0.09);
  const tall = Math.max(1, h - FOOT - TOP);
  const at = (km: number) => ({ x: w / 2 + mapAside(km) * sway, y: h - FOOT - mapHeight(km, journey.forest_km) * tall });

  const km = metresAt(journey, now) / 1000;
  const been = Math.max(km, ...journey.finds.map((f) => f.km));
  const line = (a: number, b: number) => {
    const n = Math.max(2, Math.ceil((b - a) * 6));
    return Array.from({ length: n + 1 }, (_, i) => {
      const p = at(a + ((b - a) * i) / n);
      return `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
    }).join("");
  };
  const edge = at(journey.forest_km).y;
  const wood = useMemo(() => trees(w, edge), [w, edge]);
  const heights = spread(journey.finds.map((f) => h - at(f.km).y), LABEL, h - 14);
  const her = at(km);

  return (
    <div ref={box} className="world-map">
      <svg aria-hidden width={w} height={h} className="absolute inset-0">
        <g fill="currentColor" opacity={0.42}>
          {wood.map((t, i) => (
            <path key={i} transform={`translate(${t.x.toFixed(1)} ${t.y.toFixed(1)}) scale(${t.s.toFixed(2)})`} d="M0-13 3-6H1.6L4.6 0H-4.6L-1.6-6H-3Z" />
          ))}
        </g>
        <g fill="none" stroke="currentColor" strokeLinecap="round">
          {been > km && <path d={line(km, been)} strokeWidth={1.25} opacity={0.35} strokeDasharray="1 5" />}
          {km > 0 && <path d={line(0, km)} strokeWidth={1.75} strokeDasharray="5 4" opacity={0.85} />}
        </g>
        {journey.finds.map((f, i) => {
          const p = at(f.km);
          const y = h - (heights[i] ?? 0);
          return Math.abs(y - p.y) < 3 ? null : (
            <path key={f.id} d={`M${p.x} ${p.y}L${p.x + (i % 2 ? -12 : 12)} ${y}`} stroke="currentColor" strokeWidth={1} opacity={0.4} />
          );
        })}
      </svg>
      <HouseMark onEnter={onEnter} named style={{ left: at(0).x, top: at(0).y }} />
      {journey.finds.map((f, i) => (
        <FindMark key={f.id} find={f} named side={i % 2 ? "left" : "right"} style={{ left: at(f.km).x, top: h - (heights[i] ?? 0) }} />
      ))}
      {isOut(journey) && (
        <p className="world-her" style={{ left: her.x, top: her.y }}>
          <span>{WORLD.pronoun}</span>
        </p>
      )}
    </div>
  );
}
