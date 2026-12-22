// The scene in the page: the canvas (three.js, loaded here and in `Inside.tsx`, nowhere else), the marks over the
// things in it, the map, and the two lines and one button around it. Inside her house the snowfield stands still
// behind the room.

import { Footprints, Map as MapIcon, NotebookPen } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Journey } from "@miyoria/contracts/api";
import { Button } from "@/components/ui/button";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { WORLD } from "@/lib/world";
import { foundLine, metresAt, stateLine, whereLine } from "./journey";
import { MapView } from "./MapView";
import { Inside } from "./Inside";
import { FindMark, HouseMark } from "./Marks";
import { Bag } from "./Parts";
import { inkFor, taipeiHour } from "./scene/daylight";
import type { WorldScene } from "./scene";
import { useNow } from "./use-journey";

const HER = WORLD.pronoun;
/** How long the look closer at her window takes, and the room to come and go. */
const LOOK_MS = 720;
const FADE_MS = 400;
/** `HOUSE_MARK` of the scene, which is not loaded yet when this is. */
const HOUSE = "house";

/** The picture itself. `failed` when it cannot be drawn here: the page then reads as a still one. */
function useScene(on: boolean, journey: Journey, onMap: (on: boolean) => void, failed: () => void) {
  const frame = useRef<HTMLDivElement>(null);
  const marks = useRef(new Map<string, HTMLButtonElement>());
  const scene = useRef<WorldScene | null>(null);
  const [ready, setReady] = useState(false);
  // Built again where she is now when she is far from where this one was.
  const [round, setRound] = useState(0);
  const latest = useRef({ journey, onMap, failed });
  latest.current = { journey, onMap, failed };

  useEffect(() => {
    if (!on) return;
    let gone = false;
    let stale = false;
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    frame.current?.append(canvas);
    import("./scene").then(
      ({ mountScene }) => {
        if (gone) return;
        try {
          scene.current = mountScene(canvas, latest.current.journey, {
            small: Math.min(window.innerWidth, window.innerHeight) < 600,
            onMark: (id, at) => {
              const el = marks.current.get(id);
              if (!el) return;
              el.dataset.shown = at ? "" : "no";
              if (at) el.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px) translate(-50%, -50%)`;
            },
            onPick: (id) => marks.current.get(id)?.click(),
            onMap: (on) => latest.current.onMap(on),
            onStale: () => {
              if (stale) return;
              stale = true;
              setRound((n) => n + 1);
            },
            onLost: () => latest.current.failed(),
          });
          if (import.meta.env.DEV) (window as { worldScene?: WorldScene }).worldScene = scene.current;
          // the plain colour of the hour until she stands in the picture
          scene.current.whole.then(() => !gone && setReady(true));
        } catch (e) {
          console.warn("her world cannot be drawn here", e);
          latest.current.failed();
        }
      },
      () => !gone && latest.current.failed(),
    );
    return () => {
      gone = true;
      setReady(false);
      scene.current?.dispose();
      scene.current = null;
      canvas.remove();
    };
  }, [on, round]);

  useEffect(() => scene.current?.update(journey), [journey]);
  const mark = (id: string) => (el: HTMLButtonElement | null) => {
    if (el) marks.current.set(id, el);
    else marks.current.delete(id);
  };
  return { frame, scene, ready, mark };
}

interface StageProps {
  journey: Journey;
  member: boolean;
  loginUrl: string | null;
  failed: () => void;
  /** Inside her house, by the address. */
  inside: boolean;
  onInside: (on: boolean) => void;
}

export function Stage({ journey, member, loginUrl, failed, inside, onInside }: StageProps) {
  const now = useNow();
  const mobile = useIsMobile();
  const [map, setMap] = useState(false);
  const [open, setOpen] = useState(false);
  // Opened inside, the snow is only made once one goes out.
  const [outside, setOutside] = useState(!inside);
  const { frame, scene, ready, mark } = useScene(outside, journey, setMap, failed);
  // The room stays until it has faded; `after`: it waits for the look closer at her window.
  const [room, setRoom] = useState<{ after: number } | null>(inside ? { after: 0 } : null);
  useEffect(() => {
    if (inside) {
      setRoom((r) => r ?? { after: scene.current?.visit(true) ? LOOK_MS : 0 });
      return;
    }
    setOutside(true);
    scene.current?.rest(false);
    scene.current?.visit(false);
    // The way out goes with the room: the keyboard goes on at the way in.
    if (document.activeElement?.closest(".world-inside")) frame.current?.parentElement?.querySelector<HTMLElement>(".world-marks > :first-child")?.focus({ preventScroll: true });
    const t = setTimeout(() => setRoom(null), FADE_MS);
    return () => clearTimeout(t);
  }, [inside, scene, frame]);
  const inForest = !map && metresAt(journey, now) >= journey.forest_km * 1000;

  return (
    <div className="world" data-ink={inkFor(taipeiHour(now), inForest)} data-map={map || undefined} data-inside={inside || undefined}>
      <div ref={frame} className="world-view" data-ready={ready || undefined} />
      {room && <Inside journey={journey} after={room.after} leaving={!inside} onShown={() => scene.current?.rest(true)} onOut={() => onInside(false)} failed={failed} />}
      <div className="world-out" inert={inside}>
        <div className="world-marks" inert={map}>
          <HouseMark ref={mark(HOUSE)} onEnter={() => onInside(true)} />
          {journey.finds.map((f) => (
            <FindMark key={f.id} ref={mark(f.id)} find={f} />
          ))}
        </div>
        {map && <MapView journey={journey} now={now} onEnter={() => onInside(true)} />}
        <div className="world-say">
          <button type="button" aria-pressed={map} aria-label={`${whereLine(journey, now)},${map ? `回到${HER}身邊` : "看地圖"}`} onClick={() => scene.current?.setMap(!map)}>
            <span>{whereLine(journey, now)}</span>
            {map ? <Footprints aria-hidden /> : <MapIcon aria-hidden />}
          </button>
          <p>{map ? foundLine(journey) : stateLine(journey, now)}</p>
        </div>
        <Button variant="ghost" className="world-more" onClick={() => setOpen(true)}>
          <NotebookPen aria-hidden />
          日記和行李
        </Button>
      </div>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side={mobile ? "bottom" : "right"} className={mobile ? "max-h-[85svh]" : "sm:max-w-md"}>
          <SheetHeader>
            <SheetTitle>日記和行李</SheetTitle>
          </SheetHeader>
          <SheetBody>
            <Bag journey={journey} member={member} loginUrl={loginUrl} />
          </SheetBody>
        </SheetContent>
      </Sheet>
    </div>
  );
}
