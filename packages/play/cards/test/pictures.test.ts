// The picture cards: the stars and both guarantees over a seeded run, the odds as they are drawn,
// paying (the day's cap, a key asked twice, a refund when nothing is written, the settling after a
// stop), exchanging spare copies, bringing pictures in, a five-star picture drawn, tried again and
// after a restart, and forgetting and merging a person, files and all.

import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openTestDb, type TestDb } from "@miyoria/store/testing";
import type { PersonId } from "@miyoria/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type CardPayer,
  CardStore,
  type CardWallet,
  cardsConfig,
  cardsSchema,
  type Picture,
  type PictureArtist,
  type PictureCopy,
  PictureFiles,
  type PictureIdea,
  PictureService,
  type PictureServiceOptions,
  SETTLE_GRACE_MS,
  seededRandom,
} from "../src/index.js";
import { RETRY_MAX_MS, RETRY_MIN_MS } from "../src/paint.js";
import {
  drawStars,
  NO_LUCK,
  nextLuck,
  type Stars,
  shownPercents,
  starChances,
} from "../src/picture-draw.js";

/** 2026-12-22 10:00 in her time zone (UTC+8). */
const T0 = Date.UTC(2026, 11, 22, 2, 0, 0);
const DAY = 86_400_000;
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const RULES = { weights: { s3: 75, s4: 20, s5: 5 }, guarantee4: 10, guarantee5: 30 };
const IDEA: PictureIdea = {
  title: "只給你看",
  kind: "own",
  form: {
    style: "deluxe",
    outfit: "maid",
    action: "waves with one hand",
    face: "smug",
    place: "by the window",
    props: [],
    others: "none",
    others_do: "",
    light: "morning",
    camera: "eye_level",
  },
};

/** Keyed like the economy's: the same key is the same charge, given back once. */
class FakeWallet implements CardWallet {
  coins = 1000;
  readonly charges = new Map<string, number>();
  readonly refunds: string[] = [];
  failRefund = false;

  async balance() {
    return this.coins;
  }
  async spend(_payer: CardPayer, amount: number, _reason: string, key: string) {
    if (!this.charges.has(key)) {
      if (this.coins < amount) {
        return { ok: false as const, reason: "insufficient" as const, balance: this.coins };
      }
      this.charges.set(key, amount);
      this.coins -= amount;
    }
    return { ok: true as const, receipt: key, balance: this.coins };
  }
  async refund(_payer: CardPayer, key: string) {
    if (this.failRefund) throw new Error("the ledger is busy");
    const amount = this.charges.get(key) ?? 0;
    if (amount === 0 || this.refunds.includes(key)) return 0;
    this.refunds.push(key);
    this.coins += amount;
    return amount;
  }
}

const payer = (person: PersonId): CardPayer => ({
  person,
  account: { platform: "discord", id: `acc-${person}` },
});
const signal = () => new AbortController().signal;

let t: TestDb;
let store: CardStore;
let wallet: FakeWallet;
let dir: string;
let now: number;

beforeEach(async () => {
  now = T0;
  t = openTestDb({ identity: true, plugins: [cardsSchema], clock: { now: () => now } });
  store = new CardStore(t.db, t.events);
  wallet = new FakeWallet();
  dir = await mkdtemp(join(tmpdir(), "pictures-"));
});

afterEach(async () => {
  t.close();
  await rm(dir, { recursive: true, force: true });
});

function service(
  over: Partial<PictureServiceOptions> = {},
  config: Parameters<typeof cardsConfig>[0] = {},
): PictureService {
  return new PictureService(store, {
    config: cardsConfig({ draw_price: 15, ...config }),
    clock: { now: () => now },
    files: new PictureFiles(dir),
    wallet: () => wallet,
    account: async (p) => payer(p).account,
    artist: () => null,
    draw: async () => PNG,
    random: seededRandom(1),
    ...over,
  });
}

function add(id: string, stars: Stars, over: Partial<Picture> = {}): Picture {
  return store.pictures.add(
    {
      id,
      file: `${id}.png`,
      stars,
      title: id,
      kind: "daily",
      happened_at: null,
      person: null,
      face_x: 0.5,
      face_y: 0.35,
      state: "approved",
      form: {},
      ...over,
    },
    now,
  );
}

/** Gives `person` `n` copies of picture `id`, straight into the table. */
function give(person: PersonId, id: string, n: number, stars = 3): void {
  for (let i = 0; i < n; i++) {
    t.db.run(
      "INSERT INTO cards_copy (serial, person_id, picture_id, stars, state, created_at) VALUES ($s, $p, $id, $stars, 'ready', $at)",
      { s: `MYR-${id}-${person}-${i}`, p: person, id, stars, at: (now + i) * 1000 },
    );
  }
}

/** Someone who thinks of a picture; of her own day nothing, unless told. */
const artist = (
  think: PictureArtist["think"] = async () => IDEA,
  thinkOfDay: PictureArtist["thinkOfDay"] = async () => null,
): PictureArtist => ({ think, thinkOfDay });

const five = { star_weights: { s3: 0, s4: 0, s5: 1 } };

describe("the stars", () => {
  it("follow the weights, and neither guarantee is ever missed", () => {
    const random = seededRandom(20261222);
    let luck = NO_LUCK;
    let [without4, without5] = [0, 0];
    const free: Record<Stars, number> = { 3: 0, 4: 0, 5: 0 };
    let plain = 0;
    for (let i = 0; i < 100_000; i++) {
      const chances = starChances(RULES, true, luck);
      const stars = drawStars(chances, random);
      if (chances[3] > 0) {
        free[stars] += 1;
        plain += 1;
      }
      without4 = stars >= 4 ? 0 : without4 + 1;
      without5 = stars === 5 ? 0 : without5 + 1;
      expect(without4).toBeLessThan(10);
      expect(without5).toBeLessThan(30);
      luck = nextLuck(luck, stars);
    }
    expect(free[3] / plain).toBeCloseTo(0.75, 1);
    expect(free[4] / plain).toBeCloseTo(0.2, 1);
    expect(free[5] / plain).toBeCloseTo(0.05, 1);
  });

  it("give four stars' chance to three while no picture has four, and its guarantee waits", () => {
    expect(starChances(RULES, false, NO_LUCK)).toEqual({ 3: 0.95, 4: 0, 5: 0.05 });
    expect(starChances(RULES, false, { since4: 40, since5: 0 })[3]).toBe(0.95);
    // Once there is one, the next draw keeps it.
    expect(starChances(RULES, true, { since4: 40, since5: 0 })).toEqual({ 3: 0, 4: 0.8, 5: 0.2 });
    expect(starChances(RULES, false, { since4: 0, since5: 29 })).toEqual({ 3: 0, 4: 0, 5: 1 });
  });

  it("are printed so that they add up", () => {
    expect(shownPercents([100 / 3, 100 / 3, 100 / 3])).toEqual(["33.34", "33.33", "33.33"]);
  });

  it("are shown as they are drawn", () => {
    const pictures = service();
    expect(pictures.odds()).toMatchObject({ open: false, guarantee4: null });
    add("nap", 3);
    expect(pictures.odds().stars.map((s) => s.shown)).toEqual(["95.00", "0.00", "5.00"]);
    add("party", 4);
    const odds = pictures.odds();
    expect(odds).toMatchObject({
      open: true,
      price: 15,
      per_day: null,
      guarantee5: { within: 30 },
    });
    expect(odds.stars.map((s) => s.shown)).toEqual(["75.00", "20.00", "5.00"]);
    expect(odds.guarantee4).toMatchObject({ within: 10 });
    expect(odds.guarantee4?.stars.map((s) => s.shown)).toEqual(["0.00", "80.00", "20.00"]);
  });
});

describe("a draw", () => {
  it("costs the price and gives a copy of an approved picture, with its event", async () => {
    add("nap", 3);
    add("hidden", 3, { state: "review" });
    const told: string[] = [];
    const pictures = service({ random: () => 0, onDrawn: (c) => told.push(c.serial) });
    const place = { platform: "discord", scope: "g", channel: "c", kind: "channel" as const };
    const drawn = await pictures.draw(payer("p1"), "k1", place);
    if (!drawn.ok) throw new Error(drawn.message);
    expect(drawn).toMatchObject({ charged: 15, balance: 985 });
    expect(drawn.copy).toMatchObject({ stars: 3, picture: { id: "nap", number: 1 }, place });
    expect(told).toEqual([drawn.copy.serial]);
    expect(pictures.view("p1")).toMatchObject({
      left: null,
      to4: null,
      to5: 29,
      pictures: [{ count: 1, picture: { id: "nap" } }],
      slots: [{ picture: { id: "nap" }, owned: true }],
    });
    const [event] = t.events.query({ types: ["cards.picture_drawn"], limit: 5 });
    expect(event?.envelope.data).toMatchObject({ person: "p1", stars: 3, picture: "nap" });
    expect(store.pending()).toEqual([]);
  });

  it("is closed without an approved three-star picture, and charges nothing", async () => {
    add("party", 4);
    add("nap", 3, { state: "review" });
    const refused = await service().draw(payer("p1"), "k1");
    expect(refused).toEqual({ ok: false, reason: "closed", message: "現在還沒有圖可以抽" });
    expect(wallet.charges.size).toBe(0);
  });

  it("is one copy for one key, after a restart too, charged once", async () => {
    add("nap", 3);
    const first = await service().draw(payer("p1"), "k1");
    const again = await service().draw(payer("p1"), "k1");
    if (!first.ok || !again.ok) throw new Error("refused");
    expect(again.copy.serial).toBe(first.copy.serial);
    expect(again.charged).toBe(0);
    expect(wallet.charges.size).toBe(1);
  });

  it("has no limit a day by default", async () => {
    add("nap", 3);
    const pictures = service();
    for (let i = 0; i < 12; i++) {
      expect((await pictures.draw(payer("p1"), `k${i}`)).ok).toBe(true);
    }
  });

  it("stops at the day's limit, at once too, and starts again the next local day", async () => {
    add("nap", 3);
    const pictures = service({}, { draw_daily_cap: 5 });
    const all = await Promise.all(
      Array.from({ length: 7 }, (_, i) => pictures.draw(payer("p1"), `k${i}`)),
    );
    expect(all.filter((r) => r.ok)).toHaveLength(5);
    expect(all.at(-1)).toMatchObject({ ok: false, reason: "daily_cap" });
    expect(wallet.coins).toBe(925);
    // Forgotten, the day stays used up.
    store.forgetPerson(["p1"]);
    expect((await pictures.draw(payer("p1"), "again")).ok).toBe(false);
    now += DAY;
    expect((await pictures.draw(payer("p1"), "tomorrow")).ok).toBe(true);
  });

  it("names the profile's coins when there are too few, and keeps nothing", async () => {
    add("nap", 3);
    wallet.coins = 3;
    expect(await service({ currency: "貝殼" }).draw(payer("p1"), "k1")).toEqual({
      ok: false,
      reason: "insufficient",
      message: "貝殼不夠",
    });
    expect(store.pending()).toEqual([]);
  });

  it("gives the coins back when the copy cannot be written, now or at the settling", async () => {
    add("nap", 3);
    const pictures = service();
    const broken = vi.spyOn(store.pictures, "draw").mockImplementation(() => {
      throw new Error("disk full");
    });
    await expect(pictures.draw(payer("p1"), "k1")).rejects.toThrow("disk full");
    expect(wallet.coins).toBe(1000);
    expect(store.pending()).toEqual([]);
    wallet.failRefund = true;
    await expect(pictures.draw(payer("p1"), "k2")).rejects.toThrow("disk full");
    expect(wallet.coins).toBe(985);
    broken.mockRestore();
    wallet.failRefund = false;
    expect(await pictures.settlePending()).toEqual({ cleared: 0, refunded: 0, waiting: 1 });
    now += SETTLE_GRACE_MS;
    expect(await pictures.settlePending()).toEqual({ cleared: 0, refunded: 1, waiting: 0 });
    expect(await pictures.settlePending()).toEqual({ cleared: 0, refunded: 0, waiting: 0 });
    expect(wallet.coins).toBe(1000);
  });

  it("is the draw a stopped try already paid for", async () => {
    add("nap", 3);
    store.reserve("p1", "picture:k1", "MYR-KEPT-0000-0001", now);
    await wallet.spend(payer("p1"), 15, "card_picture", "MYR-KEPT-0000-0001");
    const drawn = await service().draw(payer("p1"), "k1");
    expect(drawn.ok && drawn.copy.serial).toBe("MYR-KEPT-0000-0001");
    expect(wallet.coins).toBe(985);
  });
});

describe("ten draws at once", () => {
  const TEN = 10;

  it("cost ten times the price once and follow the same odds and guarantees in order", async () => {
    for (const id of ["a", "b"]) add(id, 3);
    add("four", 4);
    wallet.coins = 5000;
    // The same dice, one after the other.
    const ten = await service({ random: seededRandom(7) }).drawSeveral(payer("p1"), "k-ten");
    const single = service({ random: seededRandom(7) });
    const one: PictureCopy[] = [];
    for (let i = 0; i < TEN; i++) {
      const drawn = await single.draw(payer("p2"), `k${i}`);
      if (drawn.ok) one.push(drawn.copy);
    }
    if (!ten.ok) throw new Error(ten.message);
    expect(ten.charged).toBe(150);
    expect(ten.copies.map((c) => [c.stars, c.picture?.id])).toEqual(
      one.map((c) => [c.stars, c.picture?.id]),
    );
    expect(ten.copies.every((c) => c.price === 15)).toBe(true);
    expect(store.pictures.luck("p1" as PersonId)).toEqual(store.pictures.luck("p2" as PersonId));
    expect(ten.copies.some((c) => c.stars >= 4)).toBe(true);
    expect([...wallet.charges.values()]).toEqual([150, ...Array(TEN).fill(15)]);
  });

  it("are one draw for one key, after a restart too, and not the same as one under that key", async () => {
    add("a", 3);
    const first = await service().drawSeveral(payer("p1"), "k-same");
    const again = await service().drawSeveral(payer("p1"), "k-same");
    if (!first.ok || !again.ok) throw new Error("refused");
    expect(again).toMatchObject({ charged: 0, copies: first.copies });
    const one = await service().draw(payer("p1"), "k-same");
    expect(one).toMatchObject({ ok: true, charged: 15 });
    expect(wallet.coins).toBe(1000 - 165);
  });

  it("are all there or none: a stop after the charge is paid once, or given back", async () => {
    add("a", 3);
    const write = store.pictures.draw.bind(store.pictures);
    let n = 0;
    store.pictures.draw = (input) => {
      n += 1;
      if (n === 7) throw new Error("the disk is full");
      return write(input);
    };
    await expect(service().drawSeveral(payer("p1"), "k-1")).rejects.toThrow("the disk is full");
    expect([wallet.coins, store.pictures.copies("p1" as PersonId)]).toEqual([1000, []]);
    expect(store.pictures.luck("p1" as PersonId)).toEqual(NO_LUCK);
    expect(store.pending()).toEqual([]);

    // The process ends between the charge and the cards: the refund never ran.
    n = 0;
    wallet.failRefund = true;
    await expect(service().drawSeveral(payer("p1"), "k-2")).rejects.toThrow();
    expect([wallet.coins, store.pending()]).toMatchObject([850, [{ key: "pictures:k-2" }]]);
    wallet.failRefund = false;
    const retried = await service().drawSeveral(payer("p1"), "k-2");
    expect(retried.ok && retried.copies).toHaveLength(TEN);
    expect([wallet.coins, store.pending()]).toEqual([850, []]);

    n = 0;
    wallet.failRefund = true;
    await expect(service().drawSeveral(payer("p1"), "k-3")).rejects.toThrow();
    wallet.failRefund = false;
    now += SETTLE_GRACE_MS + 1;
    expect(await service().settlePending()).toMatchObject({ refunded: 1 });
    expect(wallet.coins).toBe(850);
  });

  it("need ten left of the day, and ten times the coins", async () => {
    add("a", 3);
    const pictures = service({}, { draw_daily_cap: 12 });
    expect((await pictures.drawSeveral(payer("p1"), "k-1")).ok).toBe(true);
    expect(await pictures.drawSeveral(payer("p1"), "k-2")).toEqual({
      ok: false,
      reason: "daily_cap",
      message: "今天只剩 2 張可以抽",
    });
    expect((await pictures.draw(payer("p1"), "k-3")).ok).toBe(true);
    wallet.coins = 149;
    expect(await pictures.drawSeveral(payer("p2"), "k-1")).toMatchObject({
      reason: "insufficient",
    });
    expect(wallet.coins).toBe(149);
  });

  it("queue their five-star pictures, which are new until looked at", async () => {
    add("a", 3);
    const pictures = service({ artist: () => artist() }, { star_weights: { s3: 0, s4: 0, s5: 1 } });
    const drawn = await pictures.drawSeveral(payer("p1"), "k-1");
    if (!drawn.ok) throw new Error(drawn.message);
    const p1 = "p1" as PersonId;
    const line = () => pictures.view(p1).drawing.map((d) => d.ahead);
    expect(line()).toEqual([9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
    now += 60_000;
    await pictures.drawNext(signal());
    expect(line()).toEqual([8, 7, 6, 5, 4, 3, 2, 1, 0]);
    const [first] = drawn.copies as [PictureCopy];
    expect(pictures.view(p1).ready).toMatchObject([{ serial: first.serial }]);
    pictures.open("p2" as PersonId, first.serial);
    expect(pictures.view(p1).ready).toHaveLength(1);
    pictures.open(p1, first.serial);
    expect(pictures.view(p1).ready).toEqual([]);
  });

  it("say which pictures the person did not have", async () => {
    for (const id of ["a", "b", "c"]) add(id, 3);
    const pictures = service();
    const p1 = "p1" as PersonId;
    const had = await pictures.draw(payer("p1"), "k-0");
    const ten = await pictures.drawSeveral(payer("p1"), "k-1");
    if (!had.ok || !ten.ok) throw new Error("refused");
    const seen = new Set([had.copy.picture?.id]);
    const expected = ten.copies.filter((c) => {
      const fresh = c.picture === null || !seen.has(c.picture.id);
      seen.add(c.picture?.id);
      return fresh;
    });
    expect([...pictures.firsts(p1, ten.copies)]).toEqual(expected.map((c) => c.serial));
  });
});

describe("an exchange", () => {
  it("turns three spare copies into a picture they lack, and always leaves one", async () => {
    add("nap", 3);
    add("walk", 3);
    add("party", 4);
    add("old", 3, { state: "retired" });
    const pictures = service();
    give("p1", "nap", 3);
    expect(await pictures.exchange("p1", "nap", "walk")).toMatchObject({ reason: "too_few" });
    // Nothing to exchange, so nothing of the pictures they lack is shown.
    expect(pictures.maySee("p1", "walk")).toBe(false);
    t.db.run("DELETE FROM cards_copy");
    give("p1", "nap", 4);
    expect(pictures.maySee("p1", "walk")).toBe(true);
    expect(pictures.maySee("p1", "party")).toBe(false);
    for (const want of ["party", "old", "nowhere"]) {
      expect(await pictures.exchange("p1", "nap", want)).toMatchObject({ reason: "not_offered" });
    }
    expect(await pictures.exchange("p1", "nap", "nap")).toMatchObject({ reason: "owned" });
    // Two at once: the copies are only there for one.
    const both = await Promise.all([
      pictures.exchange("p1", "nap", "walk"),
      pictures.exchange("p1", "nap", "walk"),
    ]);
    expect(both.map((r) => r.ok)).toEqual([true, false]);
    const counts = pictures.view("p1").pictures.map((p) => [p.picture.id, p.count]);
    expect(Object.fromEntries(counts)).toEqual({ walk: 1, nap: 1 });
  });
});

describe("bringing pictures in", () => {
  const drop = async (name: string, content: Uint8Array | object) => {
    await mkdir(join(dir, "inbox"), { recursive: true });
    const data = content instanceof Uint8Array ? content : JSON.stringify(content);
    await writeFile(join(dir, "inbox", name), data);
  };
  const about = { stars: 3, title: "午睡", kind: "daily" };

  it("moves a good pair in to be looked at, and numbers it", async () => {
    await drop("nap.PNG", PNG);
    await drop("nap.json", { ...about, face_x: 0.4, form: { action: "naps" } });
    const { imported, problems } = await service().import();
    expect(problems).toEqual([]);
    expect(imported).toMatchObject([
      { title: "午睡", state: "review", number: 1, face_x: 0.4, face_y: 0.35 },
    ]);
    expect(await readdir(join(dir, "inbox"))).toEqual([]);
    const picture = imported[0] as Picture;
    expect(await service().image(picture)).toMatchObject({ type: "image/png" });
  });

  it("leaves what is wrong in the inbox and says why", async () => {
    await drop("lonely.png", PNG);
    await drop("nothing.json", about);
    await drop("text.png", new TextEncoder().encode("not a picture"));
    await drop("text.json", about);
    await drop("five.png", PNG);
    await drop("five.json", { ...about, stars: 5 });
    await drop("extra.png", PNG);
    await drop("extra.json", { ...about, file: "../../secret.png" });
    await drop("broken.png", PNG);
    await writeFile(join(dir, "inbox", "broken.json"), "{");
    const before = await readdir(join(dir, "inbox"));
    const { imported, problems } = await service().import();
    expect(imported).toEqual([]);
    expect(problems.map((p) => p.file).sort()).toEqual([
      "broken.json",
      "extra.json",
      "five.json",
      "lonely.png",
      "nothing.json",
      "text.json",
    ]);
    expect(await readdir(join(dir, "inbox"))).toEqual(before);
  });

  it("follows no link out of the folder", async () => {
    await drop("link.json", about);
    await writeFile(join(dir, "outside.png"), PNG);
    try {
      await symlink(join(dir, "outside.png"), join(dir, "inbox", "link.png"));
    } catch {
      return; // Windows allows links only with a setting.
    }
    expect((await service().import()).problems).toMatchObject([{ file: "link.json" }]);
  });

  it("reaches no file by a name that was not made here", async () => {
    const files = new PictureFiles(dir);
    for (const file of ["../x.png", "own/../../x.png", "inbox/x.png", "C:/x.png"]) {
      await expect(files.read(file)).rejects.toThrow("not a picture file");
    }
  });

  it("approves a four-star picture only with its day, and renumbers one of other stars", () => {
    const pictures = service();
    add("one", 4);
    add("nap", 3, { state: "review" });
    expect(pictures.update("nap", { stars: 4, state: "approved" })).toBe("no_date");
    expect(
      pictures.update("nap", { stars: 4, state: "approved", happened_at: "2026-12-20" }),
    ).toMatchObject({ stars: 4, number: 2, state: "approved" });
    expect(pictures.update("nowhere", { title: "x" })).toBeNull();
  });
});

describe("a five-star card", () => {
  it("is theirs at once, and gets its own picture afterwards", async () => {
    add("nap", 3);
    const ready: string[] = [];
    const draw = vi.fn(async () => PNG);
    const pictures = service(
      { artist: () => artist(), draw, onReady: (c) => ready.push(c.serial) },
      five,
    );
    const drawn = await pictures.draw(payer("p1"), "k1");
    if (!drawn.ok) throw new Error("refused");
    expect(pictures.view("p1")).toMatchObject({
      pictures: [],
      drawing: [{ copy: { stars: 5 }, ahead: 0, started_at: null }],
    });
    expect(await pictures.drawNext(signal())).toBe(true);
    expect(await pictures.drawNext(signal())).toBe(false);
    expect(ready).toEqual([drawn.copy.serial]);
    const [own] = pictures.view("p1").pictures;
    expect(own?.picture).toMatchObject({ stars: 5, title: "只給你看", person: "p1", number: 1 });
    expect(own?.picture.form).toMatchObject({ action: "waves with one hand" });
    expect(own?.picture.form).toHaveProperty("seed");
    expect(draw).toHaveBeenCalledWith(
      expect.objectContaining({ size: [1232, 880], lora: 1.2 }),
      expect.anything(),
    );
    // Nobody else's: not in the pool, and not to be seen.
    expect(pictures.view("p2").slots.map((s) => s.picture.id)).toEqual(["nap"]);
    expect(pictures.maySee("p2", own?.picture.id ?? "")).toBe(false);
    expect(pictures.maySee("p1", own?.picture.id ?? "")).toBe(true);
    expect(pictures.list().map((p) => p.id)).toEqual(["nap"]);
    expect(pictures.update(own?.picture.id ?? "", { state: "retired" })).toBeNull();
  });

  it("is tried again later and later, keeping what she thought of, after a restart too", async () => {
    add("nap", 3);
    const think = vi.fn(async () => IDEA);
    const draw = vi.fn(async () => {
      throw new Error("the drawing service does not answer");
    });
    await service({}, five).draw(payer("p1"), "k1");
    // Nobody to think of it: it only waits.
    expect(await service().drawNext(signal())).toBe(false);
    const failing = service({ artist: () => artist(think), draw });
    expect(await failing.drawNext(signal())).toBe(true);
    expect(await failing.drawNext(signal())).toBe(false);
    now += RETRY_MIN_MS;
    expect(await failing.drawNext(signal())).toBe(true);
    now += RETRY_MIN_MS;
    expect(await failing.drawNext(signal())).toBe(false);
    for (let i = 0; i < 10; i++) {
      now += RETRY_MAX_MS;
      expect(await failing.drawNext(signal())).toBe(true);
    }
    now += RETRY_MAX_MS;
    const restarted = service({ artist: () => artist(think) });
    expect(await restarted.drawNext(signal())).toBe(true);
    expect(restarted.view("p1").pictures).toHaveLength(1);
    expect(think).toHaveBeenCalledTimes(1);
  });

  it("counts a stop as no failure", async () => {
    add("nap", 3);
    await service({}, five).draw(payer("p1"), "k1");
    const stop = new AbortController();
    const stopped = service({
      artist: () => artist(),
      draw: async () => {
        stop.abort();
        throw new Error("aborted");
      },
    });
    expect(await stopped.drawNext(stop.signal)).toBe(false);
    expect(store.pictures.nextDrawing(now)).toMatchObject({ attempts: 0, idea: IDEA });
  });

  it("goes with its person: rows, files, and a drawing still under way", async () => {
    add("nap", 3);
    const pictures = service({ artist: () => artist() }, five);
    await pictures.draw(payer("p1"), "k1");
    await pictures.drawNext(signal());
    const own = () => readdir(join(dir, "own"));
    expect(await own()).toHaveLength(1);
    // A forget that is rolled back deletes no file.
    expect(() =>
      t.db.tx(() => {
        store.forgetPerson(["p1"]);
        throw new Error("no");
      }),
    ).toThrow("no");
    await new Promise((r) => setTimeout(r, 20));
    expect(await own()).toHaveLength(1);
    expect(store.forgetPerson(["p1"])).toMatchObject({
      cards_copy: 1,
      cards_luck: 1,
      cards_picture: 1,
    });
    await vi.waitFor(async () => expect(await own()).toEqual([]));
    expect(pictures.view("p1")).toMatchObject({ pictures: [], drawing: [], to5: 30 });
    // Forgotten while it is drawn: what comes back is thrown away.
    now += DAY;
    await pictures.draw(payer("p1"), "k2");
    const late = service({
      artist: () => artist(),
      draw: async () => {
        store.forgetPerson(["p1"]);
        return PNG;
      },
    });
    expect(await late.drawNext(signal())).toBe(true);
    expect(await own()).toEqual([]);
    // A file left behind by a stop goes at the next start.
    await writeFile(join(dir, "own", "LEFT.png"), PNG);
    expect(await late.sweep()).toBe(1);
  });

  it("merged, moves with its person, and the luck keeps the longer runs", async () => {
    add("nap", 3);
    give("a", "nap", 2);
    give("k", "nap", 2);
    t.db.run("UPDATE cards_copy SET draw_key = 'k1' WHERE serial LIKE '%-0'");
    t.db.run("INSERT INTO cards_luck VALUES ('a', 7, 9), ('k', 2, 20)");
    store.merge("k", "a");
    expect(store.pictures.copies("k")).toHaveLength(4);
    expect(store.pictures.luck("k")).toEqual({ since4: 7, since5: 20 });
    expect(store.pictures.copies("a")).toEqual([]);
  });
});

describe("a moment of a chat", () => {
  const PLACE = { platform: "discord", scope: "1", channel: "2", kind: "channel" as const };
  /** Everybody may be offered one, but for the limits. */
  const always = { moment_chance: 1 };
  const offer = (pictures: PictureService, person = "p1") =>
    pictures.offerMoment({ person, place: PLACE, idea: IDEA });
  /** The id of a moment `person` was just offered. */
  function offered(pictures: PictureService, person = "p1"): string {
    const made = offer(pictures, person);
    if (!made.ok) throw new Error(made.reason);
    return made.moment.id;
  }

  it("is offered to a person once in a while, to few a day, by one roll a day", () => {
    const pictures = service({}, always);
    expect(pictures.mayOffer("p1")).toBe(true);
    offered(pictures);
    expect(offer(pictures)).toEqual({ ok: false, reason: "recent" });
    offered(pictures, "p2");
    expect(offer(pictures, "p3")).toEqual({ ok: false, reason: "day_full" });
    now += DAY;
    expect(pictures.mayOffer("p3")).toBe(true);
    expect(pictures.mayOffer("p1")).toBe(false);
    now += 6 * DAY;
    expect(pictures.mayOffer("p1")).toBe(true);
    expect(offer(service({}, { ...always, moment_per_day: 0 }))).toEqual({
      ok: false,
      reason: "off",
    });
    // About three in ten of the people, and the same ones however often it is asked that day.
    const people = Array.from({ length: 1000 }, (_, i) => `x${i}`);
    const lucky = () => people.filter((p) => service().mayOffer(p));
    const first = lucky();
    expect(first.length).toBeGreaterThan(240);
    expect(first.length).toBeLessThan(360);
    now += 3 * 3_600_000;
    expect(lucky()).toEqual(first);
    now += DAY;
    expect(lucky()).not.toEqual(first);
  });

  it("is paid for once by the one it is for, and drawn before a five-star card", async () => {
    add("nap", 3);
    const ready: PictureCopy[] = [];
    const pictures = service(
      { artist: () => artist(), onReady: (c) => ready.push(c) },
      { ...always, ...five },
    );
    await pictures.draw(payer("p1"), "k1");
    const { left, to5 } = pictures.view("p1");
    now += 1000;
    const id = offered(pictures);
    expect(await pictures.buyMoment(payer("p2"), id)).toMatchObject({ ok: false, reason: "gone" });
    const [first, second] = await Promise.all([
      pictures.buyMoment(payer("p1"), id),
      pictures.buyMoment(payer("p1"), id),
    ]);
    if (!first.ok || !second.ok) throw new Error("refused");
    expect(first).toMatchObject({ charged: 60, copy: { stars: 0, picture: null } });
    expect(second).toMatchObject({ charged: 0, copy: { serial: first.copy.serial } });
    expect(wallet.coins).toBe(1000 - 15 - 60);
    expect(store.pending()).toEqual([]);
    // No draw: neither the day nor the guarantees moved.
    expect(pictures.view("p1")).toMatchObject({
      left,
      to5,
      drawing: [{ copy: { stars: 0 } }, { copy: { stars: 5 } }],
    });
    expect(await pictures.drawNext(signal())).toBe(true);
    expect(ready.map((c) => c.stars)).toEqual([0]);
    expect(pictures.moment("p1", id)).toMatchObject({
      state: "bought",
      copy: { picture: { stars: 0, kind: "own", title: "只給你看", person: "p1" } },
    });
    expect(pictures.moment("p2", id)).toBeNull();
    const view = pictures.view("p1");
    expect(view.pictures).toMatchObject([{ picture: { stars: 0 }, count: 1 }]);
    expect(view.slots.map((s) => s.picture.id)).toEqual(["nap"]);
    const events = t.db.all("SELECT type FROM events ORDER BY seq");
    expect(events.map((e) => e.type)).toEqual([
      "cards.picture_drawn",
      "cards.moment_offered",
      "cards.moment_bought",
      "cards.picture_ready",
    ]);
  });

  it("is over after its minutes, and costs nothing when it cannot be paid or written", async () => {
    const pictures = service({}, always);
    const id = offered(pictures);
    wallet.coins = 59;
    expect(await pictures.buyMoment(payer("p1"), id)).toMatchObject({ reason: "insufficient" });
    wallet.coins = 60;
    t.db.run("CREATE TRIGGER no BEFORE INSERT ON cards_copy BEGIN SELECT RAISE(ABORT, 'no'); END");
    await expect(pictures.buyMoment(payer("p1"), id)).rejects.toThrow();
    t.db.run("DROP TRIGGER no");
    expect(wallet.coins).toBe(60);
    expect(store.pending()).toEqual([]);
    now += 10 * 60_000;
    expect(await pictures.buyMoment(payer("p1"), id)).toMatchObject({ reason: "expired" });
    expect(pictures.latestMoment("p1")).toMatchObject({ id, state: "expired" });
    expect(wallet.coins).toBe(60);
  });

  it("is given back when it cannot be drawn, while a five-star card keeps waiting", async () => {
    const draw = async () => {
      throw new Error("the drawing service does not answer");
    };
    const pictures = service({ draw }, always);
    const id = offered(pictures);
    await pictures.buyMoment(payer("p1"), id);
    for (let i = 0; i < 6; i++) {
      expect(await pictures.drawNext(signal())).toBe(true);
      now += i < 5 ? RETRY_MAX_MS : 0;
    }
    expect(pictures.moment("p1", id)?.state).toBe("bought");
    // The wallet is away: it waits, and nothing is lost.
    expect(await service({ wallet: () => null }).drawNext(signal())).toBe(true);
    expect(pictures.moment("p1", id)?.state).toBe("bought");
    now += RETRY_MAX_MS;
    expect(await pictures.drawNext(signal())).toBe(true);
    expect(wallet.coins).toBe(1000);
    expect(pictures.moment("p1", id)).toMatchObject({ state: "refunded", copy: null });
    expect(pictures.view("p1").drawing).toEqual([]);
    expect(await pictures.buyMoment(payer("p1"), id)).toMatchObject({ reason: "refunded" });
    expect(await pictures.drawNext(signal())).toBe(false);
  });

  it("goes with its person, and moves with them", async () => {
    const pictures = service({}, always);
    const id = offered(pictures);
    store.merge("p2", "p1");
    expect(pictures.moment("p2", id)).toMatchObject({ state: "offered" });
    expect(store.forgetPerson(["p2"])).toMatchObject({ cards_moment: 1 });
    expect(pictures.latestMoment("p2")).toBeNull();
    expect(await pictures.buyMoment(payer("p2"), id)).toMatchObject({ reason: "gone" });
  });
});

describe("a picture of her own day", () => {
  const DAY_IDEA = { ...IDEA, title: "午睡", kind: "daily" as const };
  /** The end of her day: every time of it has come. */
  const LATE = 13 * 3_600_000 + 59 * 60_000;
  const own = (
    thinkOfDay: PictureArtist["thinkOfDay"],
    over: Partial<PictureServiceOptions> = {},
  ) =>
    ({
      artist: () => artist(undefined, thinkOfDay),
      ...over,
    }) satisfies Partial<PictureServiceOptions>;

  it("is drawn once a day at its time and can be had at once, after a restart too", async () => {
    const think = vi.fn(async () => DAY_IDEA);
    // Before eight none is due.
    now = T0 - 3 * 3_600_000;
    expect(await service(own(think)).drawOwn(signal())).toBe(false);
    now = T0 + LATE;
    expect(await service(own(think), { own_drawings_per_day: 0 }).drawOwn(signal())).toBe(false);
    expect(think).not.toHaveBeenCalled();
    expect(await service(own(think)).drawOwn(signal())).toBe(true);
    expect(store.pictures.pool()).toMatchObject([
      {
        stars: 3,
        title: "午睡",
        kind: "daily",
        state: "approved",
        happened_at: null,
        person: null,
      },
    ]);
    expect(await service(own(think)).drawOwn(signal())).toBe(false);
    // The next day, one that happened in the group; looked at first, when the owner wants it.
    now += DAY;
    const moment = own(async () => ({ ...DAY_IDEA, kind: "moment", happened_at: "2026-12-22" }));
    expect(await service(moment, { own_drawings_review: true }).drawOwn(signal())).toBe(true);
    expect(store.pictures.pool("review")).toMatchObject([{ stars: 4, happened_at: "2026-12-22" }]);
  });

  it("is found again by what it is of", async () => {
    now = T0 + LATE;
    const trip = own(async () => ({ ...DAY_IDEA, kind: "trip", about: "journey:pole" }));
    const pictures = service(trip);
    await pictures.drawOwn(signal());
    expect(pictures.about("journey:")).toMatchObject([
      { kind: "trip", about: "journey:pole", state: "approved" },
    ]);
    expect(pictures.about("journey_")).toEqual([]);
  });

  it("waits for whoever paid, and a day with nothing to draw is done with", async () => {
    add("nap", 3);
    now = T0 + LATE;
    const think = vi.fn(async () => null);
    const pictures = service(own(think), five);
    await pictures.draw(payer("p1"), "k1");
    expect(await pictures.drawOwn(signal())).toBe(false);
    expect(think).not.toHaveBeenCalled();
    await pictures.drawNext(signal());
    expect(await pictures.drawOwn(signal())).toBe(false);
    expect(await pictures.drawOwn(signal())).toBe(false);
    expect(think).toHaveBeenCalledTimes(1);
  });

  it("is tried a few times a day, with what she thought of", async () => {
    now = T0 + 11 * 3_600_000;
    const think = vi.fn(async () => DAY_IDEA);
    const draw = vi.fn(async () => {
      throw new Error("the drawing service does not answer");
    });
    // As many a day as there may be, so that one is due by now.
    const pictures = service(own(think, { draw }), { own_drawings_per_day: 10 });
    for (let i = 0; i < 10; i++) {
      expect(await pictures.drawOwn(signal())).toBe(false);
      now += 15 * 60_000;
    }
    expect(draw).toHaveBeenCalledTimes(3);
    expect(think).toHaveBeenCalledTimes(1);
    expect(store.pictures.pool()).toEqual([]);
  });
});

describe("switched off (`drawing`)", () => {
  const off = { drawing: false };
  const five = { star_weights: { s3: 0, s4: 0, s5: 1 }, moment_chance: 1 };
  const place = { platform: "discord", scope: "1", channel: "2", kind: "channel" as const };

  it("sells and offers nothing, and draws nothing of its own", async () => {
    add("nap", 3);
    const open = service({}, five);
    const moment = open.offerMoment({ person: "p1", place, idea: IDEA });
    if (!moment.ok) throw new Error(moment.reason);
    const think = vi.fn(async () => ({ ...IDEA, kind: "daily" as const }));
    const draw = vi.fn(async () => PNG);
    const pictures = service({ artist: () => artist(undefined, think), draw }, { ...five, ...off });
    const said = { ok: false, reason: "paused", message: "抽卡暫停中,之後會再開" };
    expect(await pictures.draw(payer("p1"), "k1")).toEqual(said);
    expect(await pictures.drawSeveral(payer("p1"), "k2")).toEqual(said);
    expect(await pictures.buyMoment(payer("p1"), moment.moment.id)).toEqual(said);
    expect(pictures.mayOffer("p2")).toBe(false);
    expect(pictures.offerMoment({ person: "p2", place, idea: IDEA })).toEqual({
      ok: false,
      reason: "paused",
    });
    now = T0 + 13 * 3_600_000;
    expect(await pictures.drawOwn(signal())).toBe(false);
    expect(think).not.toHaveBeenCalled();
    expect(draw).not.toHaveBeenCalled();
    expect([wallet.coins, wallet.charges.size, store.pending()]).toEqual([1000, 0, []]);
    expect(pictures.view("p1")).toMatchObject({ paused: true, open: true });
    expect(pictures.odds().open).toBe(true);
  });

  it("keeps what was paid before, in its order, and draws it once it is on again", async () => {
    add("nap", 3);
    const open = service({}, five);
    const first = await open.draw(payer("p1"), "k1");
    const offer = open.offerMoment({ person: "p1", place, idea: IDEA });
    if (!offer.ok || !first.ok) throw new Error("not there");
    await open.buyMoment(payer("p1"), offer.moment.id);
    const paid = wallet.coins;
    const draw = vi.fn(async () => PNG);
    const paused = service({ artist: () => artist(), draw }, { ...five, ...off });
    for (let i = 0; i < 20; i++) {
      now += RETRY_MAX_MS;
      expect(await paused.drawNext(signal())).toBe(false);
    }
    await paused.settlePending();
    expect(draw).not.toHaveBeenCalled();
    expect(wallet.coins).toBe(paid);
    expect(paused.view("p1").drawing).toHaveLength(2);
    // Asked again with its key, a draw from before is still that draw.
    expect(await paused.draw(payer("p1"), "k1")).toMatchObject({ ok: true, charged: 0 });
    const again = service({ artist: () => artist(), draw }, five);
    expect(await again.drawNext(signal())).toBe(true);
    expect(paused.view("p1").drawing.map((d) => d.copy.stars)).toEqual([5]);
    expect(await again.drawNext(signal())).toBe(true);
    expect(again.view("p1").drawing).toEqual([]);
  });

  it("leaves exchanges as they are", async () => {
    add("nap", 3);
    const pictures = service({ random: () => 0 }, { draw_price: 0 });
    for (let i = 0; i < 4; i++) await pictures.draw(payer("p1"), `k${i}`);
    add("walk", 3);
    expect(await service({}, off).exchange("p1", "nap", "walk")).toMatchObject({ ok: true });
  });
});

describe("the drawing service away", () => {
  it("is asked once in a while, however many wait, and no time is promised", async () => {
    add("nap", 3);
    const five = { star_weights: { s3: 0, s4: 0, s5: 1 } };
    let there = false;
    const draw = vi.fn(async () => {
      if (!there) throw new Error("the drawing service does not answer");
      return PNG;
    });
    const pictures = service({ artist: () => artist(), draw }, five);
    await pictures.drawSeveral(payer("p1"), "k1");
    expect(pictures.view("p1").drawing.every((d) => !d.late)).toBe(true);
    // The module's loop looks every few seconds.
    const end = now + 60 * 60_000;
    for (; now < end; now += 20_000) while (await pictures.drawNext(signal()));
    expect(draw.mock.calls.length).toBeLessThanOrEqual(12);
    expect(pictures.view("p1").drawing).toHaveLength(10);
    expect(pictures.view("p1").drawing.every((d) => d.late && d.started_at === null)).toBe(true);
    expect(wallet.refunds).toEqual([]);
    there = true;
    now += RETRY_MAX_MS;
    while (await pictures.drawNext(signal()));
    expect(pictures.view("p1")).toMatchObject({ drawing: [], ready: { length: 10 } });
  });
});
