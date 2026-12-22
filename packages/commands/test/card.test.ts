// `/card` over the Keepsakes service: the newest picture, the keepsake of a first look, the one
// button that draws (and charges), the odds, and refusals.

import { ServiceRegistry } from "@miyoria/runtime/kernel";
import {
  CurrencyKey,
  type KeepsakeCard,
  type KeepsakeCardImage,
  type KeepsakeOdds,
  type KeepsakePicture,
  type KeepsakePictures,
  type KeepsakeResult,
  type Keepsakes,
  KeepsakesKey,
} from "@miyoria/types";
import { describe, expect, it } from "vitest";
import { type CardButton, CommandRegistry, type CommandReply, registerCard } from "../src/index.js";
import { guildContext, inv } from "./helpers.js";

const SITE_ORIGIN = "https://miyo.example";
const UNAVAILABLE = "這個功能現在不能用。";

const KEEPSAKE: KeepsakeCard = {
  serial: "MYR-KEEP-0000-0001",
  number: 1,
  issued_at: "2026-11-10T00:00:00.000Z",
  relationship: "好朋友",
  line: null,
  stamp: null,
  fields: [{ label: "願望", text: "會實現" }],
  foil: false,
  rarity: "SR",
  parts: ["貓", "星空"],
  expression: "微笑",
  kind: "keepsake",
};

const picture = (number: number): KeepsakePicture => ({
  serial: `MYR-PICT-0000-000${number}`,
  stars: 4,
  picture: { title: "跨年那晚", number, happened_at: "2026-01-01" },
});

const ODDS: KeepsakeOdds = {
  price: 15,
  per_day: 5,
  stars: [
    { stars: 3, shown: "75.00" },
    { stars: 4, shown: "20.00" },
    { stars: 5, shown: "5.00" },
  ],
  guarantee4: 10,
  guarantee5: 30,
};

/** Draws cost `price`, five a day; a key asked again gives its card for nothing, as the cards do. */
class Fake implements Keepsakes {
  open = true;
  paused = false;
  price = 15;
  balance: number | null = 200;
  cards: KeepsakePicture[] = [];
  readonly byKey = new Map<string, KeepsakePicture>();
  readonly keys: string[] = [];
  readonly places: unknown[] = [];
  next: KeepsakePicture | null = null;
  keepsake: KeepsakeCard | null = null;
  refuse: { status: number; message: string } | null = null;
  odds: KeepsakeOdds | null = ODDS;
  images: string[] = [];
  asked: string[] = [];
  broken = false;

  async pictures(): Promise<KeepsakePictures> {
    if (this.broken) throw new Error("no database");
    const { keepsake, open, paused, price, balance } = this;
    this.keepsake = null;
    return {
      open,
      paused,
      price,
      per_day: 5,
      left: 5 - this.cards.length,
      balance,
      latest: this.cards.at(-1) ?? null,
      ...(keepsake === null ? {} : { keepsake }),
    };
  }

  async drawPicture(
    _who: unknown,
    key: string,
    place: unknown,
  ): Promise<KeepsakeResult<KeepsakePicture>> {
    this.keys.push(key);
    this.places.push(place);
    if (this.refuse) return { ok: false, ...this.refuse };
    const had = this.byKey.get(key);
    if (had) return { ok: true, value: had, charged: 0, balance: null };
    const made = this.next ?? picture(this.cards.length + 1);
    this.cards.push(made);
    this.byKey.set(key, made);
    if (this.balance !== null) this.balance -= this.price;
    return { ok: true, value: made, charged: this.price, balance: this.balance };
  }

  async cardOdds(): Promise<KeepsakeOdds | null> {
    return this.odds;
  }

  async pictureImage(_account: unknown, serial: string): Promise<KeepsakeCardImage | null> {
    return this.cardImage(serial);
  }

  async cardImage(serial: string): Promise<KeepsakeCardImage | null> {
    this.asked.push(serial);
    if (!this.images.includes(serial)) throw new Error("cannot draw");
    return {
      name: `miyoria-${serial}.png`,
      data: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
      contentType: "image/png",
    };
  }
}

const buttonsOf = (reply: CommandReply): CardButton[] =>
  reply.card?.blocks.flatMap((b) => (b.type === "buttons" ? b.buttons : [])) ?? [];

function setup(options: { service?: boolean; site?: string | null; coin?: string } = {}) {
  const services = new ServiceRegistry();
  const fake = new Fake();
  if (options.service !== false) services.provide("test", KeepsakesKey, fake);
  if (options.coin) services.provide("test", CurrencyKey, options.coin);
  const registry = new CommandRegistry();
  registerCard(registry, services, options.site ?? null);
  const open = () => registry.dispatch(inv("card", "5", {}, guildContext));
  /** Presses `button`; `live: false`: Core restarted, or the panel expired. */
  const press = async (button: CardButton | undefined, { live = true, by = "5" } = {}) => {
    const { path: _path, args: _args, ...who } = inv("card", by, {}, guildContext);
    const done = await registry.dispatchComponent({
      ...who,
      custom_id: button?.id ?? "",
      session: live
        ? { initiator: { platform: "discord", id: "5" }, initiator_only: true, data: null }
        : null,
    });
    const result = done?.result;
    if (!result || result.type === "modal") throw new Error("no answer");
    return { type: result.type, reply: result.reply, ephemeral: done.ephemeral };
  };
  return { registry, fake, open, press };
}

describe("looking at /card", () => {
  it("shows the newest picture with its image, for the member alone, and never draws", async () => {
    const { registry, fake, open } = setup({ site: SITE_ORIGIN });
    fake.cards = [picture(1), picture(2)];
    fake.images = ["MYR-PICT-0000-0002"];
    expect(registry.panelSpec("card")).toMatchObject({ ephemeral: true, args: [] });
    const reply = await open();
    expect(reply.card?.blocks[0]).toEqual({
      type: "image",
      name: "miyoria-MYR-PICT-0000-0002.png",
      alt: "跨年那晚",
    });
    expect(reply.files).toHaveLength(1);
    expect(reply.text).toContain("★★★★　跨年那晚");
    expect(reply.text).toContain("No.02　2026-01-01");
    expect(reply.text).toContain("今天還能抽 3 張。");
    expect(buttonsOf(reply).map((b) => [b.label, b.url, b.disabled ?? false])).toEqual([
      ["抽一張 · 15 魚幣", undefined, false],
      ["機率", undefined, false],
      ["收藏", `${SITE_ORIGIN}/me/cards`, false],
    ]);
    await open();
    expect(fake.keys).toEqual([]);
  });

  it("says so with no card yet, and has no link without a site", async () => {
    const { open } = setup();
    const reply = await open();
    expect(reply.text).toContain("你還沒有卡片。");
    expect(buttonsOf(reply).map((b) => b.label)).toEqual(["抽一張 · 15 魚幣", "機率"]);
  });

  it("keeps the words when the image cannot be had", async () => {
    const { fake, open } = setup();
    fake.cards = [picture(1)];
    const reply = await open();
    expect(reply.files ?? []).toEqual([]);
    expect(reply.text).toContain("跨年那晚");
  });

  it("shows the keepsake on the first look of someone from before, and draws nothing", async () => {
    const { fake, open } = setup();
    fake.keepsake = KEEPSAKE;
    fake.images = [KEEPSAKE.serial];
    const first = await open();
    expect(first.card?.title).toBe("你的紀念卡");
    expect(first.files).toHaveLength(1);
    expect(first.text).toContain("第 1 張　紀念卡　SR　好朋友");
    expect(first.text).toContain("微笑・貓・星空");
    expect(first.text).toContain("紀念卡，不用魚幣");
    expect(fake.keys).toEqual([]);
    expect((await open()).card?.title).toBe("你的卡片");
  });

  it("disables the draw and says why: no pictures, none left, too few coins", async () => {
    const { fake, open } = setup({ coin: "貝殼" });
    const state = async () => {
      const reply = await open();
      const [draw] = buttonsOf(reply);
      return { label: draw?.label, disabled: draw?.disabled, text: reply.text };
    };
    fake.paused = true;
    expect(await state()).toMatchObject({ disabled: true });
    expect((await state()).text).toContain("抽卡暫停中,之後會再開");
    fake.cards = [{ serial: "MYR-FIVE-0000-0001", stars: 5, picture: null }];
    expect((await state()).text).toContain("等她能畫的時候就會畫");
    fake.cards = [];
    fake.paused = false;
    fake.open = false;
    expect(await state()).toMatchObject({ disabled: true, label: "抽一張 · 15 貝殼" });
    expect((await state()).text).toContain("現在還沒有圖可以抽。");
    fake.open = true;
    fake.balance = 14;
    expect(await state()).toMatchObject({ disabled: true });
    expect((await state()).text).toContain("貝殼不夠，你有 14。");
    fake.balance = 15;
    expect(await state()).toMatchObject({ disabled: false });
    fake.cards = [1, 2, 3, 4, 5].map(picture);
    expect(await state()).toMatchObject({ disabled: true });
    expect((await state()).text).toContain("今天抽完了，明天再來。");
  });
});

describe("drawing on /card", () => {
  it("draws one card a press, edits the panel, and gives a button for the next", async () => {
    const { fake, open, press } = setup();
    const [first] = buttonsOf(await open());
    const drawn = await press(first);
    expect(drawn.type).toBe("update");
    expect(drawn.reply.text).toContain("No.01");
    expect(drawn.reply.text).toContain("花了 15 魚幣。\n今天還能抽 4 張。");
    expect(fake.balance).toBe(185);
    expect(fake.keys[0]).toMatch(/^discord:/);
    // Where it was asked for goes along, so she can tell of a five-star one there.
    expect(fake.places).toEqual([guildContext]);
    const [second] = buttonsOf(drawn.reply);
    expect(second?.id).not.toBe(first?.id);
    expect((await press(second)).reply.text).toContain("No.02");
    expect(fake.balance).toBe(170);
  });

  it("gives the same card for a second press of the same button, and charges nothing", async () => {
    const { fake, open, press } = setup();
    const [button] = buttonsOf(await open());
    const [one, two] = await Promise.all([press(button), press(button)]);
    expect(fake.cards).toHaveLength(1);
    expect(fake.balance).toBe(185);
    for (const { reply } of [one, two]) expect(reply.text).toContain("No.01");
  });

  it("draws nothing at a price the button did not say", async () => {
    const { fake, open, press } = setup();
    const [button] = buttonsOf(await open());
    fake.price = 20;
    const { reply } = await press(button);
    expect(fake.keys).toEqual([]);
    expect(reply.text).toContain("價格剛剛改了，這次沒有抽。");
    expect(buttonsOf(reply)[0]?.label).toBe("抽一張 · 20 魚幣");
  });

  it("says she is drawing a five-star one now", async () => {
    const { fake, open, press } = setup();
    fake.next = { serial: "MYR-FIVE-0000-0001", stars: 5, picture: null };
    const { reply } = await press(buttonsOf(await open())[0]);
    for (const shown of [reply, await open()]) {
      expect(shown.text).toContain("★★★★★\n她正在畫，這張只有你有。");
      expect(shown.files ?? []).toEqual([]);
    }
    expect(fake.asked).toEqual([]);
  });

  it("says why a draw was refused, and a retry is still the same order", async () => {
    const { fake, open, press } = setup();
    fake.refuse = { status: 503, message: "錢包現在不能用" };
    const [button] = buttonsOf(await open());
    const { type, reply } = await press(button);
    expect(type).toBe("update");
    expect(reply.text).toContain("錢包現在不能用");
    expect(buttonsOf(reply)[0]?.id).toBe(button?.id);
  });

  it("is for whoever opened it, while the panel lives", async () => {
    const { fake, open, press } = setup();
    const [button] = buttonsOf(await open());
    expect((await press(button, { live: false })).reply.text).toContain("/card");
    expect((await press(button, { by: "6" })).type).toBe("reply");
    expect(fake.keys).toEqual([]);
  });
});

describe("the odds on /card", () => {
  it("come as a message of their own, and say so when there are none", async () => {
    const { fake, open, press } = setup();
    const odds = buttonsOf(await open()).find((b) => b.label === "機率");
    const shown = await press(odds);
    expect(shown).toMatchObject({ type: "reply", ephemeral: true });
    expect(shown.reply.text).toContain("一張 15，一天最多 5 張。");
    expect(shown.reply.text).toContain("★★★　75.00%\n★★★★　20.00%\n★★★★★　5.00%");
    expect(shown.reply.text).toContain("10 張內一定有四星以上。");
    expect(shown.reply.text).toContain("30 張內一定有五星。");
    fake.odds = { ...ODDS, guarantee4: null };
    expect((await press(odds)).reply.text).not.toContain("四星以上");
    fake.odds = null;
    expect((await press(odds)).reply.text).toBe(UNAVAILABLE);
  });
});

describe("/card without the cards", () => {
  it("answers in words when the api is not running or fails", async () => {
    expect((await setup({ service: false }).open()).text).toBe(UNAVAILABLE);
    const { fake, open } = setup();
    fake.broken = true;
    expect(await open()).toMatchObject({ tone: "warn", text: UNAVAILABLE });
  });
});
