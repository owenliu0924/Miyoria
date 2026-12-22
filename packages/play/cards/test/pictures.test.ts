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
  PictureFiles,
  type PictureIdea,
  PictureService,
  type PictureServiceOptions,
  SETTLE_GRACE_MS,
  seededRandom,
} from "../src/index.js";
import {
  drawStars,
  NO_LUCK,
  nextLuck,
  type Stars,
  shownPercents,
  starChances,
} from "../src/picture-draw.js";
import { RETRY_MAX_MS, RETRY_MIN_MS } from "../src/pictures.js";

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
    config: cardsConfig(config),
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
    expect(odds).toMatchObject({ open: true, price: 15, per_day: 5, guarantee5: { within: 30 } });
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
      left: 4,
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

  it("stops at five a day, at once too, and starts again the next local day", async () => {
    add("nap", 3);
    const pictures = service();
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
  const artist = (think: PictureArtist["think"] = async () => IDEA) => ({ think });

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
    expect(pictures.view("p1")).toMatchObject({ pictures: [], drawing: [{ stars: 5 }] });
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
