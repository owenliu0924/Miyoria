// A draw, over the whole screen. A star falls on her snowfield and its light says how good it will be;
// each card then comes by itself, the better ones later; ten end on a page of all of them. A five-star
// card does not exist yet: she takes the gold star out of the snow and draws with it, for as long as
// that really takes, and whoever has left finds the finished one waiting (`news.tsx`).
//
// The night and a card's coming are on one canvas (`night.ts`), at the times of `timeline.ts`. Without
// WebGL, or with reduced motion, the same steps are shown still and short.

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { XIcon } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CardPicture, DrawnPictures, MemberPictures } from "@miyoria/contracts/api";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { fmtInt } from "@/lib/format";
import { cn } from "@/lib/utils";
import { faceOf, isResting, pictureUrl, waitText } from "../data";
import { HandDrawing } from "../HandDrawing";
import { PictureCard, Stars as StarRow } from "../PictureCard";
import { DownloadPicture, LargeCard } from "../Viewer";
import { mountNight, type Night, type PictureState } from "./night";
import { SoundButton } from "./SoundButton";
import { sound } from "./sound";
import { type DrawnCard, fellOf, inOrder, readySteps, type Step, skipFrom, stepsOf } from "./steps";
import type { OnStage, ShownTen } from "./store";
import {
  APPEARS,
  cardAt,
  cardBox,
  cardTimes,
  fallAt,
  fallSeconds,
  frameAt,
  HOLD_SECONDS,
  holdAt,
  lightOf,
  PICK_UP_SECONDS,
  pickUpAt,
  restAt,
  type Stars,
  seedOf,
  soundsOf,
} from "./timeline";
import "./show.css";

const CALM_FALL = 1.3;
const CALM_PICK = 1.5;
/** A picture that is not here by then is shown without its lines of light. */
const IMAGE_WAIT_MS = 5_000;

const calmNow = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const css = ([r, g, b]: readonly [number, number, number]) => `rgb(${[r, g, b].map((v) => Math.round(v * 255)).join(" ")})`;

/** The images of the show, fetched while the star falls. */
function useImages(pictures: readonly CardPicture[]) {
  const images = useRef(new Map<string, HTMLImageElement | "failed">());
  useEffect(() => {
    for (const { id } of pictures) {
      if (images.current.has(id)) continue;
      const image = new Image();
      image.src = pictureUrl(id);
      image.decode?.().then(
        () => images.current.set(id, image),
        () => images.current.set(id, "failed"),
      );
    }
  }, [pictures]);
  return images.current;
}

function useSize(el: HTMLElement | null) {
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  useLayoutEffect(() => {
    const read = () => {
      const { clientWidth: w, clientHeight: h } = el ?? document.documentElement;
      if (w > 0 && h > 0) setSize((s) => (s.w === w && s.h === h ? s : { w, h }));
    };
    read();
    window.addEventListener("resize", read);
    return () => window.removeEventListener("resize", read);
  }, [el]);
  return size;
}

interface Scene {
  step: Step;
  /** The step was reached by "skip" or from a card, not by the fall going on. */
  cut: boolean;
  /** Skipped to: a card stands there at once. */
  instant: boolean;
  drawn: DrawnPictures | null;
  seed: number;
}

/**
 * Runs the scene of `step` on the canvas. `onSettled`: the card stands where the page draws it.
 * `finish()`: what is moving is shown at its end now; whether there was anything.
 */
function useScene(
  canvas: HTMLCanvasElement | null,
  scene: Scene,
  images: Map<string, HTMLImageElement | "failed">,
  { onSettled, onNext }: { onSettled: () => void; onNext: () => void },
) {
  const night = useRef<Night | null>(null);
  /** There is no WebGL, or the browser took it back. */
  const [plain, setPlain] = useState(false);
  const latest = useRef({ scene, onSettled, onNext });
  latest.current = { scene, onSettled, onNext };
  const clock = useRef({ t: 0, step: scene.step, settled: false, waited: 0, heard: 0 });
  const all = useRef(20);

  useEffect(() => {
    if (!canvas) return;
    try {
      night.current = mountNight(canvas, () => {
        night.current = null;
        setPlain(true);
      });
    } catch {
      setPlain(true);
    }
    return () => {
      night.current?.dispose();
      night.current = null;
    };
  }, [canvas]);

  useEffect(() => {
    let frame = 0;
    let last = performance.now();
    const calm = plain || calmNow();
    const tick = () => {
      frame = requestAnimationFrame(tick);
      const now = performance.now();
      // No frames come behind another tab: the show waits for them.
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      all.current += dt;
      const { scene: s, onSettled: settled, onNext: next } = latest.current;
      const c = clock.current;
      if (c.step !== s.step) clock.current = { t: 0, step: s.step, settled: false, waited: 0, heard: 0 };
      const at = clock.current;
      at.t += dt;
      const w = canvas?.clientWidth || window.innerWidth;
      const h = canvas?.clientHeight || window.innerHeight;
      const aspect = w / h;
      const paint = (state: Parameters<Night["paint"]>[0], picture: PictureState | null = null) => night.current?.paint(state, picture);
      const { step } = s;

      if (step.at === "fall") {
        const fall = { stars: s.drawn ? fellOf(s.drawn) : ([3] as Stars[]), seed: s.seed };
        // The sky is there at once; the star waits for the Core's answer.
        if (!s.drawn) at.t = Math.min(at.t, APPEARS);
        const end = fallSeconds(fall.stars);
        if (calm) {
          paint({ ...fallAt(end, fall, aspect), dim: 1 - Math.min(1, at.t / 0.6) });
          if (s.drawn && at.t > CALM_FALL) next();
          return;
        }
        const cues = soundsOf(fall);
        const cue = cues[at.heard];
        if (cue && at.t >= cue.at) {
          at.heard += 1;
          if (cue.turn) sound.turns();
          else sound.lands();
        }
        const state = fallAt(at.t, fall, aspect);
        const goesOn = s.drawn?.cards.every((k) => k.stars === 5) ?? false;
        paint(goesOn ? state : { ...state, dim: Math.max(state.dim, (at.t - end + 0.3) / 0.3) });
        if (at.t >= end) next();
      } else if (step.at === "pick") {
        const fall = { stars: [5] as Stars[], seed: s.seed };
        if (calm) {
          paint({ ...pickUpAt(1.9, fall, aspect), dim: 1 - Math.min(1, at.t / 0.6) });
          if (at.t > CALM_PICK) next();
          return;
        }
        const state = pickUpAt(at.t, fall, aspect);
        paint(s.cut ? { ...state, dim: Math.max(state.dim, 1 - at.t / 0.45) } : state);
        if (at.t >= PICK_UP_SECONDS) next();
      } else if (step.at === "hold") {
        paint(calm ? { ...holdAt(0.9, s.seed, aspect), dim: 1 - Math.min(1, at.t / 0.6) } : holdAt(at.t, s.seed, aspect));
        if (at.t >= (calm ? CALM_PICK : HOLD_SECONDS)) next();
      } else if (step.at === "card") {
        const { picture } = step;
        const stars = step.card.stars as Stars;
        const light = lightOf(stars);
        const image = images.get(picture.id);
        if (s.instant && !at.settled) {
          at.settled = true;
          settled();
        }
        if (!at.settled && !calm && !(image instanceof HTMLImageElement)) {
          at.waited += dt * 1000;
          at.t = 0;
          if (image === "failed" || at.waited > IMAGE_WAIT_MS) {
            at.settled = true;
            settled();
          }
        }
        if (!at.settled && image instanceof HTMLImageElement && !calm) {
          if (at.heard === 0) {
            night.current?.load(image);
            at.heard = 1;
          }
          const m = cardAt(at.t, stars);
          // The night is gone behind the lines, and comes back around the card.
          paint(restAt(all.current, aspect, light, 1 - 0.38 * m.settle), {
            ...frameAt(m, w, h, { x: picture.face_x, y: picture.face_y }),
            lines: m.lines,
            sweep: m.sweep,
            shown: m.shown,
            light,
          });
          if (at.t < cardTimes(stars).settle) return;
        }
        if (!at.settled) {
          at.settled = true;
          settled();
          if (!calm) sound.stars(stars);
        }
        paint(restAt(all.current, aspect, light, 0.62));
      } else {
        const gold = step.at === "wait" || step.at === "drawn" || step.at === "own";
        paint(restAt(calm ? 20 : all.current, aspect, gold ? lightOf(5) : null, gold ? 0.7 : 0.8));
      }
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [canvas, plain, images]);

  /** Shows what is moving at its end; whether anything was. */
  const finish = (): boolean => {
    const { step } = latest.current.scene;
    const c = clock.current;
    if (step.at !== "card" || c.step !== step || c.settled) return false;
    c.settled = true;
    latest.current.onSettled();
    return true;
  };
  return { plain, finish };
}

/** Without WebGL: the light of the star alone. */
function PlainLight({ stars }: { stars: Stars }) {
  return <span aria-hidden className="show-light" style={{ "--light": css(lightOf(stars)) } as CSSProperties} />;
}

function Tile({ card, i, onOpen }: { card: DrawnCard; i: number; onOpen: () => void }) {
  const { picture, stars, is_new } = card;
  return (
    <li className="show-tile" style={{ "--at": i } as CSSProperties}>
      <button
        type="button"
        onClick={onOpen}
        aria-label={picture ? `${picture.title},${stars} 星${is_new ? ",新的" : ""}` : "五星,她正在畫"}
        className="block w-full rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {picture ? <PictureCard face={faceOf(picture)} src={pictureUrl(picture.id)} words={false} /> : <HandDrawing src={null} star label="她正在畫" className="rounded-md" />}
        <span className="show-tile-foot" data-stars={stars}>
          <StarRow n={stars} className="flex [&_svg]:size-[1.05em]" />
          {(is_new || !picture) && <b>{picture ? "新" : "正在畫"}</b>}
        </span>
      </button>
    </li>
  );
}

/** All ten: 5 by 2, or on a phone in rows of 2, 3, 2 and 3. */
function Result({ drawn, onOpen }: { drawn: DrawnPictures; onOpen: (card: DrawnCard) => void }) {
  const cards = useMemo(() => inOrder(drawn.cards).reverse(), [drawn]);
  return (
    <ul aria-label="這次抽到的" className="show-result">
      {cards.map((card, i) => (
        <Tile key={card.serial} card={card} i={i} onOpen={() => onOpen(card)} />
      ))}
    </ul>
  );
}

/** How many of the picture of step `i` they had by then: of the same one, some may still come. */
function countAt(steps: readonly Step[], i: number, mine: MemberPictures): number {
  const at = steps[i];
  if (at?.at !== "card") return 1;
  const later = steps.slice(i + 1).filter((s) => s.at === "card" && s.picture.id === at.picture.id).length;
  return Math.max(1, (mine.pictures.find((p) => p.id === at.picture.id)?.count ?? 1) - later);
}

export interface ShowProps {
  show: OnStage;
  mine: MemberPictures;
  currency: string;
  onClose: () => void;
  /** Draws as many again. */
  onAgain: (count: 1 | 10) => void;
  /** The finished picture of `serial` is on the screen now. */
  onSeen: (serial: string) => void;
  /** Shows the finished picture of `serial`, which came in `ten`. */
  onReveal: (serial: string, ten?: ShownTen) => void;
  /** Goes back to all of `ten`, the picture of `serial` with them. */
  onBack: (ten: ShownTen, serial: string, picture: CardPicture) => void;
}

export default function Show({ show, mine, currency, onClose, onAgain, onSeen, onReveal, onBack }: ShowProps) {
  // State, not refs: the dialog puts them on the page after this has first run.
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const size = useSize(root);
  const drawn = show.kind === "draw" ? show.drawn : null;
  const shown = show.kind === "draw" && show.shown === true;
  /** The ten a five-star picture belongs to, while they are at it. */
  const ten = useMemo<ShownTen | undefined>(
    () => (show.kind === "ready" ? show.ten : show.kind === "draw" && show.count === 10 && show.drawn ? { key: show.key, drawn: show.drawn } : undefined),
    [show],
  );
  const steps = useMemo<Step[]>(() => {
    if (show.kind === "ready") return readySteps(show.key);
    if (show.kind === "wait") return [{ at: "wait", serial: show.key }];
    if (shown) return [{ at: "result" }];
    return drawn ? stepsOf(drawn) : [{ at: "fall" }];
  }, [show.kind, show.key, drawn, shown]);
  const [i, setI] = useState(0);
  const [cut, setCut] = useState(false);
  const [instant, setInstant] = useState(false);
  const [settled, setSettled] = useState(false);
  const [looking, setLooking] = useState<DrawnCard | null>(null);
  // The first step stays the same one while the Core answers, so that its clock goes on.
  const first = useRef<Step>(steps[0] as Step);
  const step = i === 0 ? first.current : ((steps[i] ?? steps.at(-1)) as Step);

  const go = (to: number, jumped = false) => {
    if (to >= steps.length) return;
    setSettled(false);
    setCut(jumped || step.at === "card");
    setInstant(jumped && to === steps.length - 1);
    setI(to);
  };

  const waiting = "serial" in step ? mine.drawing.find((d) => d.serial === step.serial) : undefined;
  const ready = "serial" in step ? mine.ready.find((r) => r.serial === step.serial) : undefined;
  // Kept, since it is no longer among the unseen ones once they have seen it.
  const own = useRef<CardPicture | null>(null);
  if (ready) own.current = ready.picture;
  const finished = own.current;

  const pictures = useMemo(() => (drawn ? drawn.cards.flatMap((c) => (c.picture ? [c.picture] : [])) : ready ? [ready.picture] : []), [drawn, ready]);
  const images = useImages(pictures);
  const { plain, finish } = useScene(canvas, { step, cut, instant, drawn, seed: seedOf(show.key) }, images, {
    onSettled: () => setSettled(true),
    onNext: () => go(i + 1),
  });

  useEffect(() => {
    sound.stage(true);
    return () => sound.stage(false);
  }, []);

  // She finished it while they were watching her draw.
  const drawing = step.at === "wait" && ready !== undefined ? step.serial : null;
  useEffect(() => {
    if (drawing) onReveal(drawing, ten);
  }, [drawing, ten, onReveal]);

  const seen = step.at === "own" ? step.serial : null;
  useEffect(() => {
    if (seen) onSeen(seen);
  }, [seen, onSeen]);

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (step.at !== "wait") return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 5_000);
    return () => clearInterval(timer);
  }, [step.at]);

  const last = i === steps.length - 1 && show.kind !== "ready" ? true : step.at === "own";
  const still = step.at === "wait" || step.at === "result" || step.at === "own";
  const canSkip = drawn !== null && !still && step.at !== "pick" && !(last && settled);
  const skip = () => {
    const to = skipFrom(steps, i);
    if (to !== i) go(to, true);
    if (steps[to]?.at === "card" && to === i) finish();
  };
  const onTap = () => {
    if (step.at === "card") {
      if (!finish() && settled && !last) go(i + 1);
    } else if (step.at === "pick" || step.at === "hold") go(i + 1);
    else if (step.at === "drawn") go(i + 1);
    else if (step.at === "fall" && drawn) {
      go(i + 1, true);
      setInstant(false);
    }
  };

  const short = mine.balance !== null && mine.balance < mine.price;
  const count = show.kind === "draw" ? show.count : 1;
  const enough = !mine.paused && mine.open && (mine.left === null || mine.left >= count) && (mine.balance === null || mine.balance >= mine.price * count);
  const again = show.kind === "draw" && enough && (
    <Button variant="outline" className="h-11 px-5" onClick={() => onAgain(count)}>
      再抽{count === 10 ? "十" : "一"}張 · {fmtInt(mine.price * count)} {currency}
    </Button>
  );
  const close = (label = "完成") => (
    <Button className="h-11 px-6" onClick={onClose}>
      {label}
    </Button>
  );

  const box = cardBox(size.w, size.h);
  const place = { left: box.x, top: box.y, width: box.w } satisfies CSSProperties;
  const under = { top: box.y + box.h } satisfies CSSProperties;

  let title = "抽卡";
  let body: ReactNode = null;
  let foot: ReactNode = null;
  if (step.at === "fall" || step.at === "pick" || step.at === "hold") {
    title = step.at === "fall" ? "一顆星星掉下來" : "她撿起了金色的星星";
    if (plain) body = <PlainLight stars={step.at === "fall" ? ((drawn && fellOf(drawn).at(-1)) ?? 3) : 5} />;
  } else if (step.at === "card" && settled) {
    const { picture, card } = step;
    title = picture.title;
    const alone = last && steps.length === 2;
    body = (
      <div className="absolute" style={place} key={card.serial}>
        {alone ? <LargeCard picture={picture} landing /> : <PictureCard face={faceOf(picture)} src={pictureUrl(picture.id)} live landing />}
      </div>
    );
    foot = (
      <>
        <p className="text-sm text-white/80">{card.is_new ? "第一次抽到" : `你有 ${countAt(steps, i, mine)} 張了`}</p>
        {i === 1 && !last && <p className="text-xs text-white/60">按一下看下一張</p>}
        {alone && (
          <div className="flex flex-wrap items-center justify-center gap-2">
            {again}
            <DownloadPicture id={picture.id} className="h-11 px-5" />
            {close()}
          </div>
        )}
      </>
    );
  } else if (step.at === "wait") {
    const resting = isResting(waiting, mine.paused);
    title = resting ? "你的五星在等她" : "她正在畫你的五星";
    body = (
      <div className="absolute" style={place}>
        <HandDrawing src={null} star resting={resting} label={resting ? "一張草稿" : "她用星星的光在打草稿"} className="rounded-lg" />
      </div>
    );
    foot = (
      <>
        <div className="grid justify-items-center gap-1 text-center" role="status">
          <p className="font-medium text-white">{title}</p>
          <p className="text-sm text-white/80 tabular-nums">{waiting ? waitText(waiting, mine.paused, now) : "只有你會有這張"}</p>
        </div>
        <Button variant="outline" className="h-11 px-5" onClick={() => (last ? onClose() : go(i + 1))}>
          {last ? "先離開,畫好會告訴我" : "看這次抽到的"}
        </Button>
      </>
    );
  } else if (step.at === "drawn" && finished) {
    title = "她在畫給你看";
    body = (
      <div className="absolute" style={place}>
        <HandDrawing src={pictureUrl(finished.id)} face={{ x: finished.face_x, y: finished.face_y }} label="她把圖畫完" onDone={() => go(i + 1)} className="rounded-lg" />
      </div>
    );
    foot = <p className="text-sm text-white/80">畫好了,給你</p>;
  } else if (step.at === "own" && finished) {
    title = finished.title;
    const more = mine.ready.find((r) => r.serial !== step.serial);
    body = (
      <div className="absolute" style={place}>
        <LargeCard picture={finished} landing />
      </div>
    );
    foot = (
      <>
        <p className="text-sm text-white/80">只畫給你的,別人不會有</p>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <DownloadPicture id={finished.id} className="h-11 px-5" />
          {ten ? (
            <Button className="h-11 px-6" onClick={() => onBack(ten, step.serial, finished)}>
              看這次抽到的
            </Button>
          ) : more ? (
            <Button className="h-11 px-6" onClick={() => onReveal(more.serial)}>
              還有一張畫好了
            </Button>
          ) : (
            close()
          )}
        </div>
      </>
    );
  } else if (step.at === "result" && drawn) {
    title = "這次抽到的";
    const came = mine.ready.find((r) => drawn.cards.some((c) => c.serial === r.serial));
    body = (
      <div className="absolute inset-0 grid content-center justify-items-center gap-5 overflow-y-auto px-3 py-6">
        <Result drawn={drawn} onOpen={setLooking} />
        <div className="flex flex-wrap items-center justify-center gap-2">
          {again}
          {came ? (
            <Button className="h-11 px-6" onClick={() => onReveal(came.serial, ten)}>
              你的五星畫好了,打開看
            </Button>
          ) : (
            close()
          )}
        </div>
        {!again && short && <p className="text-xs text-white/70">{currency}不夠再抽了</p>}
      </div>
    );
  }

  const looked = looking?.picture;
  return (
    <Dialog open onOpenChange={(open) => !open && (looking ? setLooking(null) : canSkip ? skip() : onClose())}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content ref={setRoot} aria-describedby={undefined} data-plain={plain || undefined} className="show" onOpenAutoFocus={(e) => e.preventDefault()}>
          <DialogPrimitive.Title className="sr-only" aria-live="polite">
            {title}
          </DialogPrimitive.Title>
          <canvas ref={setCanvas} aria-hidden className={cn("absolute inset-0 size-full", plain && "hidden")} />
          {!still && !(step.at === "card" && last && settled) && (
            <button type="button" aria-label={step.at === "card" && settled ? "下一張" : "快一點"} className="absolute inset-0 cursor-pointer outline-none" onClick={onTap} />
          )}
          <div className={cn("absolute inset-0", !still && step.at !== "card" && "pointer-events-none", step.at === "card" && !last && "pointer-events-none")}>{body}</div>
          {foot && (
            <div style={under} className={cn("absolute inset-x-0 grid justify-items-center gap-3 px-4 pt-4", step.at === "card" && !last && "pointer-events-none")}>
              {foot}
            </div>
          )}
          <div className="absolute inset-x-0 top-0 flex items-center justify-between p-3">
            <SoundButton />
            {step.at === "card" && show.kind === "draw" && show.count > 1 && (
              <span className="text-xs text-white/60 tabular-nums">
                {i} / {show.count}
              </span>
            )}
            {canSkip ? (
              <Button variant="ghost" className="h-11 px-4 text-white/85" onClick={skip}>
                跳過
              </Button>
            ) : (
              still && (
                <DialogPrimitive.Close className="grid size-11 place-items-center rounded-md text-white/75 outline-none hover:text-white focus-visible:ring-2 focus-visible:ring-ring">
                  <XIcon className="size-5" />
                  <span className="sr-only">關閉</span>
                </DialogPrimitive.Close>
              )
            )}
          </div>
          {looking && (
            <div className="absolute inset-0 bg-[#04060c]/96">
              <div className="absolute" style={place}>
                {looked ? <LargeCard picture={looked} /> : <HandDrawing src={null} star label="她正在畫" className="rounded-lg" />}
              </div>
              <div style={under} className="absolute inset-x-0 flex justify-center gap-2 pt-4">
                {looked ? <DownloadPicture id={looked.id} className="h-11 px-5" /> : null}
                <Button className="h-11 px-6" onClick={() => setLooking(null)}>
                  回去
                </Button>
              </div>
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </Dialog>
  );
}
