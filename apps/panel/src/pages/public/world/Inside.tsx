// Inside her house (`/world?in`): the room as a picture, a word on what she does, the list of what friends gave her
// and the way out. The room is the chunk `scene/inside`, loaded here only.

import { DoorOpen, Gift } from "lucide-react";
import { type RefObject, useEffect, useMemo, useRef, useState } from "react";
import type { Journey } from "@miyoria/contracts/api";
import { EmptyLine } from "@/components/query-state";
import { Button } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { Sheet, SheetBody, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useIsMobile } from "@/hooks/use-mobile";
import { WORLD } from "@/lib/world";
import { dayLabel, insideLine } from "./journey";
import { giverOf, HomeThings } from "./Parts";
import type { RoomScene } from "./scene/inside";

const HER = WORLD.pronoun;
/** `CHEST_MARK` of the scene, which is not loaded yet when this is. */
const CHEST = "chest";

interface InsideProps {
  journey: Journey;
  /** Milliseconds before the room may be shown. */
  after: number;
  /** On the way out: it fades. */
  leaving: boolean;
  /** The room covers the page: what is behind it can stand still. */
  onShown: () => void;
  onOut: () => void;
  failed: () => void;
}

export function Inside({ journey, after, leaving, onShown, onOut, failed }: InsideProps) {
  const frame = useRef<HTMLDivElement>(null);
  const out = useRef<HTMLButtonElement>(null);
  const scene = useRef<RoomScene | null>(null);
  const [ready, setReady] = useState(false);
  const [near, setNear] = useState(false);
  const [doing, setDoing] = useState(() => insideLine(journey));
  const [picked, setPicked] = useState<string | null>(null);
  const [list, setList] = useState(false);
  const mobile = useIsMobile();
  const latest = useRef({ journey, onShown, failed });
  latest.current = { journey, onShown, failed };
  const [wait] = useState(after);

  useEffect(() => {
    let gone = false;
    let shown = 0;
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    frame.current?.append(canvas);
    // The look closer runs smoothly: building the room, a good part of a second, comes after it.
    const looked = new Promise((done) => setTimeout(done, wait));
    Promise.all([import("./scene/inside"), looked]).then(
      ([{ mountRoom }]) => {
        if (gone) return;
        try {
          scene.current = mountRoom(canvas, latest.current.journey, {
            small: Math.min(window.innerWidth, window.innerHeight) < 600,
            onDoing: setDoing,
            onPick: (id) => setPicked((was) => (was === id ? null : id)),
            onNear: setNear,
            onLost: () => latest.current.failed(),
          });
          if (import.meta.env.DEV) (window as { worldInside?: RoomScene }).worldInside = scene.current;
          scene.current.whole.then(() => {
            if (gone) return;
            setReady(true);
            shown = window.setTimeout(() => latest.current.onShown(), 450);
          });
        } catch (e) {
          console.warn("her room cannot be drawn here", e);
          latest.current.failed();
        }
      },
      () => !gone && latest.current.failed(),
    );
    out.current?.focus({ preventScroll: true });
    return () => {
      gone = true;
      window.clearTimeout(shown);
      scene.current?.dispose();
      scene.current = null;
      canvas.remove();
    };
  }, [wait]);

  useEffect(() => scene.current?.update(journey), [journey]);
  useEffect(() => scene.current?.hold(picked), [picked]);

  const thing = journey.home.find((t) => t.id === picked);
  const stowed = picked === null ? [] : (scene.current?.stowed() ?? []);
  // Follows the thing while the room is turned; `Popover` asks on every frame.
  const anchor = useMemo(
    () => ({
      current: {
        getBoundingClientRect: () => {
          const p = picked === null ? null : scene.current?.placeOf(picked);
          return new DOMRect(p?.x, p?.y, p?.width, p?.height);
        },
      },
    }),
    [picked],
  ) as RefObject<{ getBoundingClientRect: () => DOMRect }>;
  const open = !leaving && (thing !== undefined || picked === CHEST);

  return (
    <div className="world-inside" data-ready={(ready && !leaving) || undefined} data-near={near || undefined} inert={leaving}>
      <div ref={frame} className="world-view" data-ready={ready || undefined} />
      <div className="world-say">
        <p className="world-place">{HER}家</p>
        <p aria-live="polite">{doing}</p>
      </div>
      <div className="world-do">
        <Button variant="ghost" onClick={() => setList(true)}>
          <Gift aria-hidden />
          家裡的東西
        </Button>
        <Button ref={out} variant="ghost" onClick={onOut}>
          <DoorOpen aria-hidden />
          出去
        </Button>
      </div>

      <Popover open={open} onOpenChange={(on) => !on && setPicked(null)}>
        <PopoverAnchor virtualRef={anchor} />
        <PopoverContent
          align="center"
          side={mobile ? "top" : "right"}
          sideOffset={8}
          collisionPadding={16}
          updatePositionStrategy="always"
          aria-label={thing?.name ?? `${HER}的箱子`}
          className="w-auto max-w-[min(20rem,calc(100vw-2rem))] min-w-36 px-3.5 py-3"
          // a press on the room says itself what is next
          onInteractOutside={(e) => e.target instanceof Node && frame.current?.contains(e.target) && e.preventDefault()}
        >
          {thing ? (
            <>
              <p className="text-sm font-semibold">{thing.name}</p>
              <p className="mt-0.5 flex gap-3 text-xs text-muted-foreground">
                <span className={thing.yours ? "text-primary-text" : undefined}>{thing.yours ? "你送的" : `${giverOf(thing)}送的`}</span>
                <span>{dayLabel(thing.at)}</span>
                {stowed.includes(thing.id) && <span>收在箱子裡</span>}
              </p>
            </>
          ) : (
            <>
              <p className="text-sm font-semibold">{HER}的箱子</p>
              <div className="max-h-56 min-w-64 overflow-y-auto">
                {stowed.length === 0 ? <EmptyLine>還是空的</EmptyLine> : <HomeThings titled={false} things={journey.home.filter((t) => stowed.includes(t.id))} />}
              </div>
            </>
          )}
        </PopoverContent>
      </Popover>

      <Sheet open={list} onOpenChange={setList}>
        <SheetContent side={mobile ? "bottom" : "right"} className={mobile ? "max-h-[85svh]" : "sm:max-w-md"}>
          <SheetHeader>
            <SheetTitle>家裡的東西</SheetTitle>
          </SheetHeader>
          <SheetBody>
            <HomeThings
              titled={false}
              things={journey.home}
              onPick={(id) => {
                setList(false);
                setPicked(id);
              }}
            />
          </SheetBody>
        </SheetContent>
      </Sheet>
    </div>
  );
}
