// `/me card`: neutral answers over the Keepsakes service (a draw, today's newest card, another one, a
// five-star one she is still drawing, the dex, the odds), and the hub page.

import { ServiceRegistry } from "@miyoria/runtime/kernel";
import {
  type KeepsakeCard,
  type KeepsakeCardBook,
  type KeepsakeCardImage,
  type KeepsakeFortune,
  type KeepsakeOdds,
  type KeepsakePicture,
  type KeepsakePictures,
  type KeepsakeResult,
  type Keepsakes,
  KeepsakesKey,
} from "@miyoria/types";
import { describe, expect, it } from "vitest";
import {
  CommandRegistry,
  Invocation,
  Permissions,
  panelDefs,
  registerKeepsakes,
  splitPath,
} from "../src/index.js";
import { guildContext } from "./helpers.js";

const card = (number: number): KeepsakeCard => ({
  serial: `MYR-TEST-0000-000${number}`,
  number,
  issued_at: "2026-11-10T00:00:00.000Z",
  relationship: "好朋友",
  line: "今天也辛苦了",
  stamp: null,
  fields: [{ label: "願望", text: "會實現" }],
  foil: false,
  rarity: "SR",
  parts: ["貓", "星空"],
  expression: "微笑",
});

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

const SLIP: KeepsakeFortune = {
  id: "f1",
  date: "2026-11-10",
  rank: "大吉",
  title: "春風得意",
  poem: ["月落烏啼", "江楓漁火", "姑蘇城外", "夜半鐘聲"],
  fields: [],
  line: "今天也辛苦了",
};

class Fake implements Keepsakes {
  drawn: KeepsakePicture[] = [];
  places: unknown[] = [];
  /** What the next draw gives. */
  next: KeepsakePicture | null = null;
  keys: string[] = [];
  slip: KeepsakeFortune | null = null;
  refuse: { status: number; message: string } | null = null;
  odds: KeepsakeOdds | null = ODDS;
  /** A keepsake the next look gives. */
  keepsake: KeepsakeCard | null = null;

  async fortuneToday() {
    return { fortune: this.slip, price: 10 };
  }

  async drawFortune(_who: unknown, key: string): Promise<KeepsakeResult<KeepsakeFortune>> {
    this.keys.push(key);
    if (this.refuse) return { ok: false, ...this.refuse };
    const first = this.slip === null;
    this.slip = SLIP;
    return { ok: true, value: SLIP, charged: first ? 10 : 0, balance: 20 };
  }

  async pictures(): Promise<KeepsakePictures> {
    const keepsake = this.keepsake;
    this.keepsake = null;
    return {
      open: true,
      price: 15,
      per_day: 5,
      left: 5 - this.drawn.length,
      latest: this.drawn.at(-1) ?? null,
      ...(keepsake === null ? {} : { keepsake }),
    };
  }

  /** Every draw costs 15, from 200 coins. */
  async drawPicture(
    _who: unknown,
    key: string,
    place: unknown,
  ): Promise<KeepsakeResult<KeepsakePicture>> {
    this.keys.push(key);
    this.places.push(place);
    if (this.refuse) return { ok: false, ...this.refuse };
    const made = this.next ?? picture(this.drawn.length + 1);
    this.drawn.push(made);
    return { ok: true, value: made, charged: 15, balance: 200 - 15 * this.drawn.length };
  }

  async cardBook(): Promise<KeepsakeResult<KeepsakeCardBook>> {
    if (this.refuse) return { ok: false, ...this.refuse };
    return {
      ok: true,
      value: {
        series: [
          { name: "貓咪系列", owned: 3, total: 3, title: "貓奴", complete: true },
          { name: "星空系列", owned: 1, total: 4, title: "觀星者", complete: false },
        ],
        parts: { owned: 4, total: 40 },
        titles: ["貓奴"],
        legacy: [
          { name: "黑框眼鏡", count: 2 },
          { name: "極光", count: 1 },
        ],
      },
      charged: 0,
      balance: null,
    };
  }

  async cardOdds(): Promise<KeepsakeOdds | null> {
    return this.odds;
  }

  /** The images there are, by serial. */
  images: string[] = [];
  asked: string[] = [];
  broken = false;

  async pictureImage(_account: unknown, serial: string): Promise<KeepsakeCardImage | null> {
    return this.cardImage(serial);
  }

  async cardImage(serial: string): Promise<KeepsakeCardImage | null> {
    this.asked.push(serial);
    if (this.broken) throw new Error("cannot draw");
    if (!this.images.includes(serial)) return null;
    return {
      name: `miyoria-${serial}.png`,
      data: new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
      contentType: "image/png",
    };
  }
}

function setup(withService = true) {
  const services = new ServiceRegistry();
  const fake = new Fake();
  if (withService) services.provide("test", KeepsakesKey, fake);
  const registry = new CommandRegistry(Permissions.fromStrings(["discord:1"])).withServices(
    services,
  );
  registerKeepsakes(registry, services);
  const run = (path: string, args: Record<string, string | boolean> = {}) =>
    registry.dispatch(
      new Invocation({
        path: splitPath(path),
        args,
        invoker: { platform: "discord", id: "1" },
        invoker_display_name: "Owen",
        context: guildContext,
        invoker_is_guild_admin: false,
      }),
    );
  return { registry, fake, run };
}

describe("me card's picture", () => {
  const SERIAL = "MYR-PICT-0000-0001";

  it("goes on top of the card, new or shown again, as a file only they get", async () => {
    const { run, fake } = setup();
    fake.images = [SERIAL];
    const first = await run("me card");
    expect(first.files?.map((f) => [f.name, f.contentType])).toEqual([
      [`miyoria-${SERIAL}.png`, "image/png"],
    ]);
    expect(first.card?.blocks[0]).toEqual({ type: "image", name: `miyoria-${SERIAL}.png` });
    expect(first.text).toContain("跨年那晚");
    const again = await run("me card");
    expect(again.files).toHaveLength(1);
    expect(fake.asked).toEqual([SERIAL, SERIAL]);
  });

  it("is on the keepsake card of someone from before the cards", async () => {
    const { run, fake } = setup();
    fake.images = ["MYR-TEST-0000-0007"];
    fake.keepsake = { ...card(7), kind: "keepsake" };
    const kept = await run("me card");
    expect(kept.files).toHaveLength(1);
    expect(kept.text).toContain("紀念卡");
  });

  it("is left out when there is none, and the words still come", async () => {
    const { run, fake } = setup();
    const none = await run("me card");
    expect(none.files).toBeUndefined();
    expect(none.text).toContain("跨年那晚");
    fake.broken = true;
    const failed = await run("me card");
    expect(failed.files).toBeUndefined();
    expect(failed.text).toContain("跨年那晚");
  });
});

describe("me card", () => {
  it("draws one when there is none today and shows the newest after that", async () => {
    const { run, fake, registry } = setup();
    expect(registry.get(["me", "card"])?.ephemeral).toBe(true);
    const first = await run("me card");
    expect(first.card?.accent).toBe("neutral");
    expect(first.text).toContain("★★★★　跨年那晚");
    expect(first.text).toContain("No.01　2026-01-01");
    expect(first.text).toContain("花了 15，剩 185");
    const again = await run("me card");
    expect(again.text).toContain("跨年那晚");
    expect(again.text).toContain("今天還能抽 4 張，再一張用 action:再抽一張（15）");
    expect(again.text).not.toContain("花了");
    expect(fake.drawn).toHaveLength(1);
    expect(fake.keys[0]).toMatch(/^discord:/);
    // Where it was asked for goes along.
    expect(fake.places).toEqual([guildContext]);
  });

  it("draws another one when asked", async () => {
    const { run, fake } = setup();
    await run("me card");
    expect((await run("me card", { action: "再抽一張" })).text).toContain("No.02");
    expect(fake.drawn).toHaveLength(2);
    for (let i = 0; i < 3; i++) await run("me card", { action: "再抽一張" });
    expect((await run("me card")).text).toContain("今天抽完了。");
  });

  it("says she is drawing a five-star one now", async () => {
    const { run, fake } = setup();
    fake.next = { serial: "MYR-FIVE-0000-0001", stars: 5, picture: null };
    for (const shown of [await run("me card"), await run("me card")]) {
      expect(shown.text).toContain("★★★★★\n她正在畫，這張只有你有。");
      expect(shown.files).toBeUndefined();
    }
    expect(fake.asked).toEqual([]);
  });

  it("shows a keepsake on the first look of someone from before, and draws nothing", async () => {
    const { run, fake } = setup();
    fake.keepsake = { ...card(1), kind: "keepsake", line: null };
    const first = await run("me card");
    expect(first.text).toContain("第 1 張　紀念卡　SR　好朋友");
    expect(first.text).toContain("紀念卡，不用魚幣");
    expect(first.text).not.toContain("花了");
    expect(fake.drawn).toEqual([]);
    // The next look is the usual one.
    expect((await run("me card")).text).toContain("花了 15");
  });

  it("offers another draw, the odds and the dex", () => {
    const { registry } = setup();
    const spec = registry.get(["me", "card"]);
    expect(spec?.args.map((a) => [a.name, a.kind])).toEqual([
      ["action", { type: "choice", choices: ["再抽一張", "機率", "圖鑑"] }],
    ]);
  });

  it("shows the dex: parts, series with their titles, the old collectibles", async () => {
    const { run, fake } = setup();
    const dex = await run("me card", { action: "圖鑑" });
    expect(dex.card?.accent).toBe("neutral");
    expect(dex.text).toContain("收集到 4 / 40 種部件。");
    expect(dex.text).toContain("貓咪系列：3 / 3（稱號「貓奴」）");
    expect(dex.text).toContain("星空系列：1 / 4");
    // A title shows only once the series is complete.
    expect(dex.text).not.toContain("觀星者");
    expect(dex.text).toContain("舊收藏：黑框眼鏡×2、極光");
    // Looking draws nothing.
    expect(fake.drawn).toEqual([]);
  });

  it("prints the public odds, and says so when there are none", async () => {
    const { run, fake } = setup();
    const odds = await run("me card", { action: "機率" });
    expect(odds.card?.accent).toBe("neutral");
    expect(odds.text).toContain("一張 15，一天最多 5 張。");
    expect(odds.text).toContain("★★★　75.00%\n★★★★　20.00%\n★★★★★　5.00%");
    expect(odds.text).toContain("10 張內一定有四星以上。");
    expect(odds.text).toContain("30 張內一定有五星。");
    fake.odds = { ...ODDS, guarantee4: null };
    expect((await run("me card", { action: "機率" })).text).not.toContain("四星以上");
    fake.odds = null;
    expect((await run("me card", { action: "機率" })).text).toBe("這個功能現在不能用。");
    expect(fake.drawn).toEqual([]);
  });

  it("answers a refusal as plain information, and a failure as a warning", async () => {
    const { run, fake } = setup();
    fake.refuse = { status: 402, message: "魚幣不夠" };
    const poor = await run("me card");
    expect(poor.text).toBe("魚幣不夠");
    expect(poor.tone).toBe("info");
    fake.refuse = { status: 503, message: "這個 Core 還不能抽卡" };
    expect((await run("me card")).tone).toBe("warn");
    expect((await run("me card", { action: "圖鑑" })).tone).toBe("warn");
  });

  it("says so plainly when the api is not running", async () => {
    const { run } = setup(false);
    expect((await run("me card")).text).toBe("這個功能現在不能用。");
    expect((await run("me card", { action: "機率" })).text).toBe("這個功能現在不能用。");
  });
});

describe("the me panel", () => {
  it("has a page for the card, over a command that exists", () => {
    const me = panelDefs().find((d) => d.command === "me");
    const page = me?.pages.find((p) => p.id === "keepsakes");
    expect(page?.actions.map((a) => a.path)).toEqual(["me card"]);
  });
});
