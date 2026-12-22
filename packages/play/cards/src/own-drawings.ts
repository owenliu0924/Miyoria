// The pictures she draws for the pool herself: `own_drawings_per_day` a day, each at a time of her
// day that differs from day to day, and only while nobody who paid waits for a picture. She thinks
// of something from her own days (`PictureArtist.thinkOfDay`), it is drawn, and it can be drawn
// as a card at once (with `own_drawings_review` it waits for the owner's look first). Only the day's count is kept, so a restart draws none twice.

import { errorMessage, getLogger } from "@miyoria/runtime/kernel";
import { type Clock, newId } from "@miyoria/types";
import type { CardsConfig } from "./config.js";
import { rolled } from "./moments.js";
import { type Draw, paint, retryWait } from "./paint.js";
import type { DayIdea, PictureArtist } from "./picture-artist.js";
import type { PictureFiles } from "./picture-files.js";
import type { PictureStore } from "./picture-store.js";
import { dayStart } from "./service.js";

const log = getLogger("cards");

const HOUR_MS = 3_600_000;
/** The hours of her day she draws in: from this one to midnight. */
const FIRST_HOUR = 8;
/** Failures in a day after which it is left for the next. */
export const OWN_TRIES = 3;

export interface OwnDrawingsOptions {
  config: Pick<CardsConfig, "own_drawings_per_day" | "own_drawings_review" | "utc_offset_minutes">;
  clock: Clock;
  files: PictureFiles;
  artist: () => PictureArtist | null;
  draw: Draw;
}

export class OwnDrawings {
  /** What today's tries came to so far. */
  #today: { start: number; idea: DayIdea | null; failures: number; next: number } = {
    start: 0,
    idea: null,
    failures: 0,
    next: 0,
  };

  constructor(
    private readonly pictures: PictureStore,
    private readonly o: OwnDrawingsOptions,
  ) {}

  /** Draws one if it is time for it; whether a picture was added. */
  async next(signal: AbortSignal): Promise<boolean> {
    const { config, clock, files } = this.o;
    const now = clock.now();
    const start = dayStart(now, config.utc_offset_minutes);
    if (this.#today.start !== start) {
      this.#today = { start, idea: null, failures: 0, next: 0 };
    }
    const today = this.#today;
    if (today.failures >= OWN_TRIES || now < today.next) return false;
    if (this.pictures.ownDrawnSince(start) >= this.#due(start, now)) return false;
    if (this.pictures.waiting() > 0) return false;
    const artist = this.o.artist();
    if (artist === null) return false;
    try {
      today.idea ??= await artist.thinkOfDay({ signal });
      const { idea } = today;
      if (idea === null) {
        // Nothing worth drawing: this one is done with.
        this.pictures.ownDrawn(now);
        return false;
      }
      const { image, form } = await paint(this.o.draw, idea.form, signal);
      const id = newId();
      const file = await files.save(id, image);
      const moment = idea.kind === "moment";
      const day = new Date(now + config.utc_offset_minutes * 60_000).toISOString().slice(0, 10);
      try {
        this.pictures.addOwnDrawn(
          {
            id,
            file,
            person: null,
            stars: moment ? 4 : 3,
            title: idea.title,
            kind: idea.kind === "own" ? "daily" : idea.kind,
            happened_at: moment ? (idea.happened_at ?? day) : null,
            face_x: 0.5,
            face_y: 0.35,
            state: config.own_drawings_review ? "review" : "approved",
            form,
            about: idea.about ?? null,
          },
          clock.now(),
        );
      } catch (error) {
        await files.remove(file);
        throw error;
      }
      this.#today = { start, idea: null, failures: 0, next: 0 };
      log.info({ picture: id, kind: idea.kind }, "cards: she drew a picture of her day");
      return true;
    } catch (error) {
      if (signal.aborted) return false;
      today.next = clock.now() + retryWait(today.failures);
      today.failures += 1;
      log.warn(
        { err: errorMessage(error), failures: today.failures },
        "cards: a picture of her day could not be drawn",
      );
      return false;
    }
  }

  /** How many of the day's times have come. */
  #due(start: number, now: number): number {
    let due = 0;
    for (let i = 0; i < this.o.config.own_drawings_per_day; i++) {
      const hour = FIRST_HOUR + rolled(`own:${start}:${i}`) * (24 - FIRST_HOUR);
      if (start + hour * HOUR_MS <= now) due += 1;
    }
    return due;
  }
}
