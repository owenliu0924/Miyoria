// The picture of this moment she offers to draw now and then (`RoomState.moment`): a quiet line under
// her words with the button that pays; then the stage is the sheet of paper she draws on, and the
// picture stays there with its title until it is put away. The Core keeps the state, so a reload finds
// it again; what was dismissed, put away or already watched being drawn is this browser's own.

import { Download, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { RoomMoment } from "@miyoria/contracts/api";
import { isApiError } from "@/api/http";
import { WORLD } from "@/lib/world";
import { HandDrawing } from "../pictures/HandDrawing";
import { problemOf } from "./room-text";

/** The newest moment this browser closed, and the newest it saw drawn to the end. */
const CLOSED = "miyoria.room.moment.closed";
const WATCHED = "miyoria.room.moment.watched";

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function keep(key: string, id: string): void {
  try {
    localStorage.setItem(key, id);
  } catch {
    // A browser that keeps nothing: this page still remembers it.
  }
}

/** The moment whose sheet is on the stage: paid, or its picture there. */
export const momentOnStage = (m: RoomMoment | null): RoomMoment | null =>
  m?.state === "drawing" || m?.state === "ready" ? m : null;

/** The moment as this page shows it, and what can be done with it. `problem` hears why a press failed. */
export function useMoment(moment: RoomMoment | null, pay: (id: string) => Promise<void>, problem: (text: string) => void) {
  const [closed, setClosed] = useState(() => read(CLOSED));
  const [watched, setWatched] = useState(() => read(WATCHED));
  const [paying, setPaying] = useState<string | null>(null);
  const [ended, setEnded] = useState<string | null>(null);
  const id = moment?.id ?? null;
  const until = moment?.state === "offered" ? Date.parse(moment.until) : null;

  // The offer leaves when its time is up, also when nothing comes from the Core.
  useEffect(() => {
    if (id === null || until === null) return;
    const timer = setTimeout(() => setEnded(id), Math.max(0, until - Date.now()));
    return () => clearTimeout(timer);
  }, [id, until]);

  const gone = id === null || id === closed || (moment?.state === "offered" && id === ended && id !== paying);
  const finish = useCallback(() => {
    if (id === null) return;
    keep(WATCHED, id);
    setWatched(id);
  }, [id]);
  return {
    shown: gone ? null : moment,
    paying: id !== null && id === paying,
    /** The picture has been drawn to its end here. */
    done: moment?.state === "ready" && id === watched,
    finish,
    close: () => {
      if (id === null) return;
      keep(CLOSED, id);
      setClosed(id);
    },
    buy: async () => {
      if (id === null || paying !== null) return;
      setPaying(id);
      try {
        await pay(id);
      } catch (error) {
        setPaying(null);
        problem(isApiError(error) && error.kind !== "network" ? problemOf(error) : "沒有連上,再按一次");
      }
    },
  };
}

/** Under her words: the offer, then how it goes, then the picture's title and what to do with it. */
export function MomentBar({
  moment,
  done,
  paying,
  onBuy,
  onClose,
}: {
  moment: RoomMoment;
  done: boolean;
  paying: boolean;
  onBuy: () => void;
  onClose: () => void;
}) {
  if (moment.state === "offered" && !paying) {
    return (
      <div className="hr-moment" role="group" aria-label="她想把這一刻畫下來">
        <button type="button" className="hr-moment-go" onClick={onBuy}>
          畫下這一刻 · {moment.price} {WORLD.currency}
        </button>
        <button type="button" className="hr-btn" data-ghost="" onClick={onClose}>
          不用
        </button>
      </div>
    );
  }
  if (moment.state === "refunded") {
    return (
      <div className="hr-moment">
        <p role="status">這張沒畫成,{WORLD.currency}退給你了</p>
        <button type="button" className="hr-btn" data-ghost="" onClick={onClose}>
          知道了
        </button>
      </div>
    );
  }
  if (moment.picture === null || !done) {
    return (
      <div className="hr-moment">
        <p role="status">{moment.picture === null ? "她正在畫,要幾分鐘" : "快畫好了"}</p>
      </div>
    );
  }
  return (
    <div className="hr-moment">
      <p role="status">{moment.picture.title}</p>
      <a className="hr-btn" href={`${moment.picture.image}?download=1`} download>
        <Download aria-hidden="true" />
        下載
      </a>
      <button type="button" className="hr-btn" onClick={onClose}>
        <X aria-hidden="true" />
        收起來
      </button>
    </div>
  );
}

/** The sheet of paper on the stage: she draws on it, and the finished picture stays. */
export function MomentSheet({ moment, done, onDone }: { moment: RoomMoment; done: boolean; onDone: () => void }) {
  const { picture } = moment;
  return (
    <div className="hr-sheet-space">
      <div className="hr-sheet" data-done={done ? "" : undefined}>
        {picture !== null && done ? (
          <img src={picture.image} alt={`她畫的圖:${picture.title}`} />
        ) : (
          <HandDrawing
            src={picture?.image ?? null}
            face={picture === null ? undefined : { x: picture.face_x, y: picture.face_y }}
            label="她正在畫的圖"
            onDone={onDone}
          />
        )}
      </div>
    </div>
  );
}
