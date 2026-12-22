// The scene in the page: the canvas (three.js, loaded here and nowhere else), the marks over the things in it, the
// map, and the two lines and one button around it.

import { Footprints, Map as MapIcon, NotebookPen } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Journey, JourneyGift } from "@miyoria/contracts/api";
import { Button } from "@/components/ui/button";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { WORLD } from "@/lib/world";
import { foundLine, metresAt, stateLine, whereLine } from "./journey";
import { MapView } from "./MapView";
import { FindMark, HouseMark } from "./Marks";
import { Bag } from "./Parts";
import { inkFor, taipeiHour } from "./scene/daylight";
import type { WorldScene } from "./scene";
import { useNow } from "./use-journey";

const HER = WORLD.pronoun;
/** `HOUSE_MARK` of the scene, which is not loaded yet when this is. */
const HOUSE = "house";

/** The picture itself. `failed` when it cannot be drawn here: the page then reads as a still one. */
function useScene(journey: Journey, onMap: (on: boolean) => void, failed: () => void) {
  const frame = useRef<HTMLDivElement>(null);
  const marks = useRef(new Map<string, HTMLButtonElement>());
  const scene = useRef<WorldScene | null>(null);
  const [ready, setReady] = useState(false);
  // Built again where she is now when she is far from where this one was.
  const [round, setRound] = useState(0);
  const latest = useRef({ journey, onMap, failed });
  latest.current = { journey, onMap, failed };

  useEffect(() => {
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
          setReady(true);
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
  }, [round]);

  useEffect(() => scene.current?.update(journey), [journey]);
  const mark = (id: string) => (el: HTMLButtonElement | null) => {
    if (el) marks.current.set(id, el);
    else marks.current.delete(id);
  };
  return { frame, scene, ready, mark };
}

export function Stage({ journey, gift, loginUrl, failed }: { journey: Journey; gift: JourneyGift | null; loginUrl: string | null; failed: () => void }) {
  const now = useNow();
  const mobile = useIsMobile();
  const [map, setMap] = useState(false);
  const [open, setOpen] = useState(false);
  const { frame, scene, ready, mark } = useScene(journey, setMap, failed);
  const inForest = !map && metresAt(journey, now) >= journey.forest_km * 1000;

  return (
    <div className="world" data-ink={inkFor(taipeiHour(now), inForest)} data-map={map || undefined}>
      <div ref={frame} className="world-view" data-ready={ready || undefined} />
      <div className="world-marks" inert={map}>
        <HouseMark ref={mark(HOUSE)} things={journey.home} />
        {journey.finds.map((f) => (
          <FindMark key={f.id} ref={mark(f.id)} find={f} />
        ))}
      </div>
      {map && <MapView journey={journey} now={now} />}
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
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side={mobile ? "bottom" : "right"} className={mobile ? "max-h-[85svh]" : "sm:max-w-md"}>
          <SheetHeader>
            <SheetTitle>日記和行李</SheetTitle>
          </SheetHeader>
          <SheetBody>
            <Bag journey={journey} gift={gift} loginUrl={loginUrl} />
          </SheetBody>
        </SheetContent>
      </Sheet>
    </div>
  );
}
