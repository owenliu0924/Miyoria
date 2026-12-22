// A picture of this moment, from her wish to the message with the picture, over the cards' real table:
// when she may offer one, that it comes after her words, who may press, what the card says of each
// end, and what is found again after a restart.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  CommandRegistry,
  type CommandReply,
  componentId,
  MOMENT_ROUTES,
  MomentButtonsKey,
  registerKeepsakes,
} from "@miyoria/commands";
import type { ExecContext } from "@miyoria/gate/actions";
import {
  type CardPayer,
  CardStore,
  type CardWallet,
  cardsConfig,
  cardsSchema,
  PictureFiles,
  type PictureIdea,
  PictureService,
} from "@miyoria/play/cards";
import { openTestDb, type TestDb } from "@miyoria/store/testing";
import {
  type AccountRef,
  type ContextKey,
  type MessageRef,
  type PersonId,
  Principals,
  roomContext,
  type TurnId,
} from "@miyoria/types";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { MomentDesk, type MomentDeskOptions } from "../src/desk.js";
import { momentCapability } from "../src/tool.js";

const T0 = Date.UTC(2026, 11, 22, 2, 0, 0);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ANN: AccountRef = { platform: "discord", id: "11" };
const BEN: AccountRef = { platform: "discord", id: "22" };
const DM: ContextKey = { platform: "discord", scope: null, channel: "900", kind: "dm" };
const CHANNEL: ContextKey = { platform: "discord", scope: "1", channel: "2", kind: "channel" };
const TURN = "t1" as TurnId;
const IDEA: PictureIdea = {
  title: "一人一半",
  kind: "own",
  form: {
    style: "deluxe",
    outfit: "maid",
    action: "cuts a cake with one hand",
    face: "smug",
    place: "at a small table",
    props: [],
    others: "none",
    others_do: "",
    light: "morning",
    camera: "eye_level",
  },
};
const signal = new AbortController().signal;
const personOf = (a: AccountRef) => `p${a.id}` as PersonId;

let t: TestDb;
let dir: string;
let now: number;
let coins: number;
let fails: boolean;
let pictures: PictureService;
let sent: { context: ContextKey; reply: CommandReply; under: MessageRef | null }[];
let edits: { id: string; reply: CommandReply }[];
let rooms: AccountRef[];
let hints: string[];
let running: Promise<void>[];
let desk: MomentDesk;

const wallet: CardWallet = {
  balance: async () => coins,
  spend: async (_p: CardPayer, amount: number, _reason: string, key: string) => {
    if (coins < amount) return { ok: false, reason: "insufficient", balance: coins };
    coins -= amount;
    return { ok: true, receipt: key, balance: coins };
  },
  refund: async () => {
    coins += 60;
    return 60;
  },
};

function makeDesk(over: Partial<MomentDeskOptions> = {}): MomentDesk {
  return new MomentDesk({
    clock: { now: () => now },
    log: { info: () => {}, warn: () => {} },
    words: () => ({ her: "她", coin: "魚幣" }),
    gallery: () => "https://site.test/me/cards",
    pictures: () => pictures,
    sink: () => ({
      platform: "discord",
      sendDirect: async () => ({ context: DM, id: "x" }),
      sendCard: async (context, reply, _signal, options) => {
        sent.push({ context, reply, under: options?.replyTo ?? null });
        return { context, id: `card-${sent.length}` };
      },
      editCard: async (message, reply) => {
        edits.push({ id: message.id, reply });
      },
    }),
    person: async (account) => personOf(account),
    think: async ({ hint }) => {
      hints.push(hint);
      return IDEA;
    },
    roomChanged: (account) => rooms.push(account),
    run: (task) => {
      running.push(task(signal));
    },
    ...over,
  });
}

beforeEach(async () => {
  now = T0;
  coins = 100;
  fails = false;
  [sent, edits, rooms, hints, running] = [[], [], [], [], []];
  t = openTestDb({ identity: true, plugins: [cardsSchema], clock: { now: () => now } });
  dir = await mkdtemp(join(tmpdir(), "moments-"));
  pictures = new PictureService(new CardStore(t.db, t.events), {
    config: cardsConfig({ moment_chance: 1 }),
    clock: { now: () => now },
    files: new PictureFiles(dir),
    wallet: () => wallet,
    account: async () => ANN,
    artist: () => null,
    draw: async () => {
      if (fails) throw new Error("the drawing service is off");
      return PNG;
    },
  });
  desk = makeDesk();
});

afterEach(async () => {
  t.close();
  await rm(dir, { recursive: true, force: true });
});

const textOf = (reply: CommandReply | undefined) =>
  JSON.stringify(reply, (k, v) => (k === "data" ? undefined : v));

/** She wishes for one in `context` and her turn ends. Returns the offer's id. */
async function offer(context: ContextKey = DM, account = ANN): Promise<string> {
  expect(await desk.wish(account, context, "切蛋糕", TURN)).toBe(true);
  desk.turnOver(TURN, "草莓那半給你");
  await Promise.all(running);
  const moment = pictures.latestMoment(personOf(account));
  if (moment === null) throw new Error("nothing was offered");
  return moment.id;
}

/** `account` presses a button of the offer's card, through the command registry as Discord does. */
async function press(id: string, draw: boolean, account = ANN) {
  const services = { get: (key: unknown) => (key === MomentButtonsKey ? desk : undefined) };
  const registry = new CommandRegistry();
  registerKeepsakes(registry, services as never);
  const done = await registry.dispatchComponent({
    custom_id: componentId(draw ? MOMENT_ROUTES.draw : MOMENT_ROUTES.no, id),
    invoker: account,
    invoker_display_name: "x",
    context: DM,
    invoker_is_guild_admin: false,
    message_id: "card-1",
  });
  const result = done?.result;
  if (result === undefined || result.type === "modal") throw new Error("no answer");
  return { type: result.type, text: textOf(result.reply) };
}

describe("her wish", () => {
  it("is offered under her words once her turn is over, with the price and the time it ends", async () => {
    desk.said({ context: DM, id: "her-line" });
    expect(await desk.wish(ANN, DM, "切蛋糕", TURN)).toBe(true);
    expect(sent).toHaveLength(0);
    expect(hints).toHaveLength(0);
    desk.turnOver(TURN, "草莓那半給你");
    await Promise.all(running);
    expect(hints).toEqual(["切蛋糕"]);
    expect(sent).toHaveLength(1);
    expect(sent[0]?.under).toEqual({ context: DM, id: "her-line" });
    const text = textOf(sent[0]?.reply);
    expect(text).toContain("她想把這一刻畫下來");
    expect(text).toContain("畫下來 · 60 魚幣");
    expect(text).toContain(`<t:${(T0 + 600_000) / 1000}:R>`);
  });

  it("is nothing in a channel or a group, without a word of hers, or when they had one lately", async () => {
    expect(await desk.wish(ANN, CHANNEL, "x", TURN)).toBe(false);
    expect(await desk.wish(ANN, { ...DM, group: true }, "x", TURN)).toBe(false);
    expect(await desk.wish(ANN, DM, "x", TURN)).toBe(true);
    desk.turnOver(TURN, " ");
    await Promise.all(running);
    expect(sent).toHaveLength(0);
    await offer();
    expect(await desk.wish(ANN, DM, "x", "t2" as TurnId)).toBe(false);
  });

  it("goes quietly when she cannot think of a picture", async () => {
    desk = makeDesk({
      think: async () => {
        throw new Error("no form held");
      },
    });
    expect(await desk.wish(ANN, DM, "x", TURN)).toBe(true);
    desk.turnOver(TURN, "好");
    await Promise.all(running);
    expect(sent).toHaveLength(0);
    expect(pictures.latestMoment(personOf(ANN))).toBeNull();
  });
});

describe("the card", () => {
  it("is paid by a press, drawn, and followed by the picture with its title and the gallery", async () => {
    const id = await offer();
    const paid = await press(id, true);
    expect(paid.type).toBe("update");
    expect(paid.text).toContain("她正在畫,要幾分鐘");
    expect(coins).toBe(40);
    await desk.pass(signal);
    expect(sent).toHaveLength(1);
    await pictures.drawNext(signal);
    await desk.pass(signal);
    await desk.pass(signal);
    expect(sent).toHaveLength(2);
    const { reply } = sent[1] as (typeof sent)[number];
    expect(new Uint8Array(reply.files?.[0]?.data as Uint8Array)).toEqual(PNG);
    expect(textOf(reply)).toContain("一人一半");
    expect(textOf(reply)).toContain("https://site.test/me/cards");
    expect(edits.map((e) => [e.id, textOf(e.reply).includes("畫好了")])).toEqual([
      ["card-1", true],
    ]);
  });

  it("has no link without a site", async () => {
    desk = makeDesk({ gallery: () => null });
    await press(await offer(), true);
    await pictures.drawNext(signal);
    await desk.pass(signal);
    expect(textOf(sent[1]?.reply)).not.toContain("buttons");
  });

  it("answers nobody else, and stays when there are too few coins", async () => {
    const id = await offer();
    const other = await press(id, true, BEN);
    expect(other).toMatchObject({ type: "reply" });
    expect(other.text).toContain("不是要畫給你的");
    coins = 10;
    expect(await press(id, true)).toMatchObject({ type: "reply" });
    coins = 60;
    expect((await press(id, true)).type).toBe("update");
  });

  it("closes with 不用, and is not changed again when its time comes", async () => {
    const id = await offer();
    expect((await press(id, false)).text).toContain("這次不畫");
    now += 11 * 60_000;
    await desk.pass(signal);
    expect(edits).toHaveLength(0);
    expect(coins).toBe(100);
  });

  it("says when its time is over, also to a late press", async () => {
    const id = await offer();
    now += 11 * 60_000;
    await desk.pass(signal);
    expect(textOf(edits[0]?.reply)).toContain("時間過了,沒有扣錢");
    expect((await press(id, true)).text).toContain("時間過了");
    expect(coins).toBe(100);
  });

  it("says when it could not be drawn and the coins went back", async () => {
    await press(await offer(), true);
    fails = true;
    for (let i = 0; i < 8; i++) {
      await pictures.drawNext(signal);
      now += 7 * 3_600_000;
    }
    await desk.pass(signal);
    expect(textOf(edits.at(-1)?.reply)).toContain("這張沒畫成,魚幣退給你了");
    expect(coins).toBe(100);
  });
});

describe("after a restart", () => {
  it("a paid picture still comes, and an old card can still be pressed", async () => {
    const id = await offer();
    desk = makeDesk();
    desk.resume([{ moment: id, person: personOf(ANN) }]);
    expect((await press(id, true)).text).toContain("她正在畫");
    desk = makeDesk();
    desk.resume([{ moment: id, person: personOf(ANN) }]);
    await pictures.drawNext(signal);
    await desk.pass(signal);
    expect(sent).toHaveLength(2);
    // One that is over is not told again.
    desk = makeDesk();
    desk.resume([{ moment: id, person: personOf(ANN) }]);
    await desk.pass(signal);
    expect(sent).toHaveLength(2);
  });
});

describe("in her room", () => {
  it("the room is told of each change, and nothing is posted", async () => {
    const id = await offer(roomContext(ANN));
    expect(rooms).toEqual([ANN]);
    await pictures.buyMoment({ person: personOf(ANN), account: ANN }, id);
    await desk.pass(signal);
    await desk.pass(signal);
    expect(rooms).toHaveLength(2);
    await pictures.drawNext(signal);
    await desk.pass(signal);
    expect(rooms).toHaveLength(3);
    expect(sent).toHaveLength(0);
  });
});

describe("draw_this_moment", () => {
  const ctx = (context: ContextKey, turn: TurnId | null): ExecContext =>
    ({
      principal: Principals.user(ANN, context),
      request: { turn },
      signal,
    }) as unknown as ExecContext;

  it("leaves the wish and answers at once; when it is not the time it says so plainly", async () => {
    const tool = momentCapability(desk);
    const yes = await tool.execute({ scene: "切蛋糕" }, ctx(DM, TURN));
    expect(yes).toMatchObject({ data: { offered: true } });
    expect(hints).toHaveLength(0);
    await offer();
    const no = await tool.execute({ scene: "切蛋糕" }, ctx(DM, "t2" as TurnId));
    expect(no).toMatchObject({
      data: { offered: false },
      text: expect.stringContaining("不要跟他提這件事"),
    });
  });

  it("is only for the two of them", () => {
    const tool = momentCapability(desk);
    const args = { scene: "x" };
    expect(tool.check?.(args, Principals.user(ANN, CHANNEL))).toContain("私訊");
    expect(tool.check?.(args, Principals.self(DM))).toContain("私訊");
    expect(tool.check?.(args, Principals.user(ANN, DM))).toBeNull();
  });
});
