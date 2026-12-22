// How she offers someone a picture of this moment (`MomentDesk`). Only she starts one: her tool
// `draw_this_moment` (tool.ts) leaves a wish here and her turn goes on. Once that turn is over she
// thinks of the picture, the cards keep the offer (`PictureService.offerMoment`), and it is shown
// where the two are: a card under her message in a DM, or in her room, whose state carries it.
//
// The cards' table is the only record: price, time, who it is for and what became of it. Here is only
// what is being watched: which card belongs to an offer, so that it can be changed when the offer
// runs out, is paid for, drawn or given back. The bot changes it, never the interaction, whose token
// lives a quarter of an hour. After a restart the open offers are found again in the event log
// (`resume`). Their cards' message ids are not kept anywhere: the picture still comes as a message of
// its own, and the old card changes once somebody presses it.

import {
  type CommandReply,
  type ComponentInvocation,
  ComponentResult,
  type MomentButtons,
  notice,
  type ReplySink,
} from "@miyoria/commands";
import type { Moment, PictureIdea, PictureService } from "@miyoria/play/cards";
import { errorMessage, type Logger } from "@miyoria/runtime/kernel";
import {
  type AccountRef,
  type Clock,
  type ContextKey,
  contextKeyString,
  isRoomContext,
  type MessageRef,
  type PersonId,
  roomAccount,
  type TurnId,
} from "@miyoria/types";
import { type CardEnd, type CardWords, endedCard, offerCard, pictureCard } from "./card.js";

/** A wish whose turn never ended is forgotten after this. */
const WISH_MS = 10 * 60_000;
/** Tries to post a finished picture, one a pass. */
const SEND_TRIES = 5;
/** Her newest message is remembered for so many places. */
const MAX_PLACES = 500;

/** A moment is between two people: a DM or her room, never a channel or a group. */
export const isPrivate = (context: ContextKey): boolean =>
  context.kind === "dm" && context.group !== true;

export interface MomentDeskOptions {
  clock: Clock;
  log: Pick<Logger, "info" | "warn">;
  words: () => CardWords;
  /** Where a member finds all their pictures; `null`: the site has no address. */
  gallery: () => string | null;
  /** Looked up at each use: the cards may restart. */
  pictures: () => Pick<
    PictureService,
    "mayOffer" | "offerMoment" | "moment" | "buyMoment" | "image"
  > | null;
  sink: () => ReplySink | null;
  person: (account: AccountRef) => Promise<PersonId | null>;
  think: (asked: {
    person: PersonId;
    place: ContextKey;
    hint: string;
    signal: AbortSignal;
  }) => Promise<PictureIdea>;
  /** What `account`'s room says of the moment changed. */
  roomChanged: (account: AccountRef) => void;
  /** Runs `task` beside everything else until the module stops. */
  run: (task: (signal: AbortSignal) => Promise<void>) => void;
}

interface Wish {
  person: PersonId;
  context: ContextKey;
  scene: string;
  at: number;
}

/** An offer whose end is still to be told. */
interface Watched {
  id: string;
  person: PersonId;
  place: ContextKey;
  card: MessageRef | null;
  /** What its room was last told. */
  told: string;
  tries: number;
}

export class MomentDesk implements MomentButtons {
  readonly #wishes = new Map<TurnId, Wish>();
  readonly #watched = new Map<string, Watched>();
  /** Her newest message in each private place. */
  readonly #hers = new Map<string, MessageRef>();
  #passing = false;

  constructor(private readonly o: MomentDeskOptions) {}

  // ---- her wish -------------------------------------------------------------------------------

  /** Whether she could offer `account` a picture in `context` now. */
  async mayOffer(account: AccountRef, context: ContextKey): Promise<boolean> {
    if (!isPrivate(context) || !this.#shows(context)) return false;
    const pictures = this.o.pictures();
    const person = pictures === null ? null : await this.o.person(account);
    return person !== null && pictures?.mayOffer(person) === true;
  }

  /** Whether an offer can be shown in `context`. */
  #shows(context: ContextKey): boolean {
    if (isRoomContext(context)) return true;
    const sink = this.o.sink();
    return sink?.sendCard !== undefined && sink.platform === context.platform;
  }

  /** Keeps what she wants to draw until `turn` is over; `false`: not for them, not now. */
  async wish(
    account: AccountRef,
    context: ContextKey,
    scene: string,
    turn: TurnId,
  ): Promise<boolean> {
    if (!(await this.mayOffer(account, context))) return false;
    const person = await this.o.person(account);
    if (person === null) return false;
    const now = this.o.clock.now();
    for (const [id, wish] of this.#wishes) if (now - wish.at > WISH_MS) this.#wishes.delete(id);
    this.#wishes.set(turn, { person, context, scene, at: now });
    return true;
  }

  /** Her line in a private place, which the card will answer. */
  said(id: MessageRef): void {
    if (!isPrivate(id.context)) return;
    const key = contextKeyString(id.context);
    this.#hers.delete(key);
    this.#hers.set(key, id);
    if (this.#hers.size > MAX_PLACES) {
      this.#hers.delete(this.#hers.keys().next().value as string);
    }
  }

  /** `turn` is over with `text` said: what she wished for in it is offered now. */
  turnOver(turn: TurnId, text: string): void {
    const wish = this.#wishes.get(turn);
    if (wish === undefined) return;
    this.#wishes.delete(turn);
    // Without a word of hers there is nothing to put a card under.
    if (text.trim() === "") return;
    this.o.run((signal) => this.#offer(wish, signal));
  }

  async #offer({ person, context, scene }: Wish, signal: AbortSignal): Promise<void> {
    const { log, pictures } = this.o;
    try {
      const idea = await this.o.think({ person, place: context, hint: scene, signal });
      const offered = pictures()?.offerMoment({ person, place: context, idea });
      if (offered === undefined || !offered.ok) {
        log.info({ person, reason: offered?.reason ?? "no cards" }, "moments: not offered");
        return;
      }
      const { moment } = offered;
      const watched = this.#watch(moment, null);
      if (isRoomContext(context)) {
        this.#tellRoom(watched, moment);
        return;
      }
      const card = offerCard(
        moment.id,
        moment.price,
        Date.parse(moment.expires_at),
        this.o.words(),
      );
      const under = this.#hers.get(contextKeyString(context)) ?? null;
      watched.card = (await this.#send(context, card, signal, under)) ?? null;
    } catch (error) {
      if (signal.aborted) return;
      log.warn({ person, err: errorMessage(error) }, "moments: could not offer one");
    }
  }

  async #send(
    context: ContextKey,
    card: CommandReply,
    signal: AbortSignal,
    replyTo: MessageRef | null = null,
  ): Promise<MessageRef | undefined> {
    const sink = this.o.sink();
    if (sink === null || sink.platform !== context.platform)
      throw new Error("no way to post there");
    return sink.sendCard?.(context, card, signal, { replyTo });
  }

  // ---- the card's buttons -----------------------------------------------------------------------

  async press(inv: ComponentInvocation, id: string, draw: boolean): Promise<ComponentResult> {
    const { o } = this;
    const refuse = (text: string) => ComponentResult.reply(notice("warn", text));
    const pictures = o.pictures();
    if (pictures === null) return refuse("現在不能畫,等一下再按");
    const person = await o.person(inv.invoker);
    const moment = person === null ? null : pictures.moment(person, id);
    if (person === null || moment === null) return refuse("這張不是要畫給你的");
    const ended = (end: CardEnd) => ComponentResult.update(endedCard(end, o.words()));
    if (!draw) {
      if (moment.state !== "offered") return ended(endOf(moment) ?? "expired");
      this.#watched.delete(id);
      return ended("declined");
    }
    const bought = await pictures.buyMoment({ person, account: inv.invoker }, id);
    if (!bought.ok) {
      const over =
        bought.reason === "refunded" ? "refunded" : bought.reason === "expired" ? "expired" : null;
      if (over === null) return refuse(bought.message);
      this.#watched.delete(id);
      return ended(over);
    }
    if (bought.copy.picture !== null) return ended("ready");
    const card = inv.messageId === null ? null : { context: moment.place, id: inv.messageId };
    this.#watch(moment, card);
    return ended("drawing");
  }

  // ---- what becomes of it -----------------------------------------------------------------------

  #watch({ id, person, place }: Moment, card: MessageRef | null): Watched {
    const known = this.#watched.get(id);
    if (known !== undefined) {
      known.card = card ?? known.card;
      return known;
    }
    const watched = { id, person, place, card, told: "", tries: 0 };
    this.#watched.set(id, watched);
    return watched;
  }

  /** The offers made before a restart that are still open or being drawn. */
  resume(offers: readonly { moment: string; person: string }[]): void {
    const pictures = this.o.pictures();
    if (pictures === null) return;
    for (const offer of offers) {
      const moment = pictures.moment(offer.person as PersonId, offer.moment);
      if (moment !== null && endOf(moment) === null) this.#watch(moment, null);
    }
  }

  /** Looks at every watched offer once; the module calls it every few seconds. */
  async pass(signal: AbortSignal): Promise<void> {
    if (this.#passing) return;
    this.#passing = true;
    try {
      for (const watched of [...this.#watched.values()]) {
        if (signal.aborted) return;
        await this.#look(watched, signal);
      }
    } finally {
      this.#passing = false;
    }
  }

  async #look(watched: Watched, signal: AbortSignal): Promise<void> {
    const pictures = this.o.pictures();
    if (pictures === null) return;
    const { id, person, place } = watched;
    const moment = pictures.moment(person, id);
    // Its person was forgotten: nothing is left to say.
    if (moment === null) {
      this.#watched.delete(id);
      return;
    }
    const end = endOf(moment);
    if (isRoomContext(place)) {
      this.#tellRoom(watched, moment);
      if (end !== null) this.#watched.delete(id);
      return;
    }
    if (end === null) return;
    try {
      const picture = moment.copy?.picture ?? null;
      if (picture !== null) {
        const file = await pictures.image(picture);
        if (file === null) throw new Error("the picture's file is gone");
        const { bytes: data, type: contentType } = file;
        const card = pictureCard({ title: picture.title, data, contentType }, this.o.gallery());
        await this.#send(place, card, signal);
      } else if (end === "refunded" && watched.card === null) {
        await this.#send(place, endedCard(end, this.o.words()), signal);
      }
    } catch (error) {
      watched.tries += 1;
      if (watched.tries < SEND_TRIES) return;
      this.o.log.warn({ id, err: errorMessage(error) }, "moments: could not post how it went");
    }
    this.#watched.delete(id);
    if (watched.card === null) return;
    try {
      await this.o.sink()?.editCard?.(watched.card, endedCard(end, this.o.words()), signal);
    } catch (error) {
      this.o.log.warn({ id, err: errorMessage(error) }, "moments: could not change its card");
    }
  }

  #tellRoom(watched: Watched, moment: Moment): void {
    const now = `${moment.state}:${moment.copy?.picture?.id ?? ""}`;
    if (now === watched.told) return;
    watched.told = now;
    const account = roomAccount(watched.place);
    if (account !== null) this.o.roomChanged(account);
  }
}

/** What an offer came to; `null`: it is open, or she is drawing. */
function endOf(moment: Moment): CardEnd | null {
  if (moment.state === "bought") return moment.copy?.picture == null ? null : "ready";
  return moment.state === "offered" ? null : moment.state;
}
