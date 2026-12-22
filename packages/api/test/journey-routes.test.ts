// Her world's routes over the real journey: what everybody sees, what is with her and what
// in her house, whose it was, and her drawing of a find.

import { contract, type Journey, routeMeta } from "@miyoria/contracts/api";
import { FreeGiftsKey, giftSchema } from "@miyoria/economy";
import { PictureCardsKey } from "@miyoria/play/cards";
import {
  JourneyConfigSchema,
  JourneyKey,
  JourneyService,
  JourneyStore,
  journeySchema,
} from "@miyoria/play/journey";
import { PeopleStoreKey } from "@miyoria/store";
import { openTestDb, type TestDb } from "@miyoria/store/testing";
import {
  type AccountRef,
  AuthorizerKey,
  type HouseThing,
  SocialSignalsKey,
  toTimestamp,
} from "@miyoria/types";
import type { AnyRouter } from "@orpc/server";
import { Hono } from "hono";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "../src/errors.js";
import { journeyImageRoutes, journeyPublicRpc, journeyRpc } from "../src/journey-routes.js";
import { rpcRoutes, tableRoutes } from "../src/rpc.js";
import type { ApiEnv } from "../src/state.js";

const HOUR = 3_600_000;
/** 11:00 where she lives. */
const T0 = Date.UTC(2026, 11, 22, 3);
const account = (id: string): AccountRef => ({ platform: "discord", id });
const NAMES: Record<string, string> = { "1": "阿明", "2": "小美", "3": "BADWORD" };

let t: TestDb;
let journey: JourneyService;
let now: number;

beforeEach(() => {
  now = T0;
  t = openTestDb({ identity: true, plugins: [giftSchema, journeySchema] });
  journey = new JourneyService(new JourneyStore(t.db), {
    config: JourneyConfigSchema.parse({}),
    clock: { now: () => now } as never,
    log: { info: () => {}, warn: () => {} },
    busy: () => null,
    things: () => HOUSE.map(({ item, ...g }) => ({ ...g, name: item }) as HouseThing),
    writer: () => null,
    post: async () => "held",
    onFind: () => {},
  });
});
afterEach(() => t.close());

const present = (id: string, item: string, person: string | null, from: string | null) => ({
  id,
  item,
  kind: "small_object",
  form: id === "g4" ? "drawing" : "parcel",
  kind_word: "",
  line: null,
  favourite: false,
  at: toTimestamp(T0 - Number(id.slice(1)) * HOUR),
  from,
  person,
});
/** What she took, as the gifts' desk tells it: `from` is `null` for who left the boards. */
const HOUSE = [
  present("g2", "桌燈", "p2", "小美"),
  present("g3", "BADWORD", "p1", null),
  present("g4", "一本書", "p1", null),
  present("g5", "襪子", "p3", "BADWORD"),
];

/** The routes as `id`; `without`: services that are not there. */
function app(id: string | null, without: readonly unknown[] = []) {
  const services = new Map<unknown, unknown>([
    [JourneyKey, journey],
    [AuthorizerKey, { allows: () => true }],
    [SocialSignalsKey, { attitude: () => null }],
    [
      PeopleStoreKey,
      {
        personByAccount: async (a: AccountRef) =>
          a.id in NAMES ? { id: `p${a.id}`, display_name: NAMES[a.id], accounts: [] } : null,
      },
    ],
    [FreeGiftsKey, { house: async () => HOUSE }],
    [
      PictureCardsKey,
      {
        about: () => [
          { id: "w1", about: "journey:pole", state: "review", number: 1, stars: 3 },
          { id: "a1", about: "journey:pole", state: "approved", number: 2, stars: 3 },
          { id: "a2", about: "journey:sledge", state: "review", number: 3, stars: 3 },
        ],
        image: async ({ id: file }: { id: string }) => ({
          bytes: new TextEncoder().encode(file),
          type: "image/png",
        }),
      },
    ],
  ]);
  const optional = (key: unknown) => (without.includes(key) ? undefined : services.get(key));
  const state = {
    publicSide: {
      config: { enabled: true, cache_secs: 0 },
      admitMember: () => null,
      admit: () => null,
      client: () => "c",
      passes: (_s: unknown, text: string) => !text.includes("BADWORD"),
    },
    now: () => now,
    optional,
    service: (key: unknown, what: string) => {
      const s = optional(key);
      if (s === undefined) throw ApiError.unavailable(what);
      return s;
    },
  };
  const table: AnyRouter = { journey: journeyRpc, journeyPublic: journeyPublicRpc };
  const hono = new Hono<ApiEnv>();
  for (const r of [
    ...tableRoutes(state as never, table, { responseCheck: "strict" }),
    ...journeyImageRoutes(state as never),
  ]) {
    hono.on(r.method, r.path, async (c) => {
      if (r.member) c.set("member", { account: account(id ?? "?") } as never);
      try {
        return await r.handler(c);
      } catch (error) {
        return error instanceof ApiError
          ? error.toResponse()
          : ApiError.internal(error).toResponse();
      }
    });
  }
  return hono;
}

const see = async (without: readonly unknown[] = []) =>
  (await (await app(null, without).request("/api/public/journey")).json()) as Journey;
const mine = async (id: string) =>
  (await (await app(id).request("/api/member/journey")).json()) as Journey;
describe("her world's routes", () => {
  it("are public and a limited member's, and go away with the public side's switch", () => {
    expect(routeMeta(contract, ["journey", "mine"])).toEqual({
      audience: "member",
      permission: null,
      limited: true,
    });
    expect(routeMeta(contract, ["journeyPublic", "view"])?.audience).toBe("public");
    const off = { publicSide: { config: { enabled: false } }, optional: () => undefined };
    expect(rpcRoutes(off as never).map((r) => r.path)).not.toContain("/api/public/journey");
    expect(journeyImageRoutes(off as never)).toEqual([]);
  });

  it("are a 503 without the module", async () => {
    expect((await app("1", [JourneyKey]).request("/api/public/journey")).status).toBe(503);
  });

  it("show what she found with her approved drawing, and nothing of what is ahead", async () => {
    journey.go("north");
    now = T0 + 3 * HOUR;
    const v = await see();
    expect(v).toMatchObject({ place: "field", unknown: 10, heading: "north" });
    expect(v.finds.map((f) => [f.id, f.picture])).toEqual([
      ["pole", "/api/public/journey/pole/image?v=a1"],
      ["sledge", null],
    ]);
    expect(JSON.stringify(v)).not.toContain("裂縫");
    const image = await app(null).request(v.finds[0]?.picture ?? "");
    expect(await image.text()).toBe("a1");
    expect((await app(null).request("/api/public/journey/sledge/image")).status).toBe(404);
  });

  it("have each thing where it is, its giver as the public list names them, and whose is whose", async () => {
    const list = (v: Journey) => v.home.map((h) => [h.name, h.by, h.yours]);
    expect((await see()).home.map((h) => h.form)).toEqual(["parcel", "drawing", "parcel"]);
    expect(list(await see())).toEqual([
      ["桌燈", "小美", false],
      ["一本書", null, false],
      ["襪子", "匿名", false],
    ]);
    // She takes the newest three along, one of which the public screen does not pass.
    journey.go("north");
    const out = await mine("2");
    expect(out.carrying).toEqual([
      { id: "g2", name: "桌燈", yours: true },
      { id: "g4", name: "一本書", yours: false },
    ]);
    expect(list(out)).toEqual([["襪子", "匿名", false]]);
    expect((await mine("1")).carrying[1]?.yours).toBe(true);
    expect((await see()).carrying.map((c) => c.yours)).toEqual([false, false]);
    expect(JSON.stringify([out, await see()])).not.toMatch(/"p[123]"|BADWORD/);
  });

  it("have nothing with her without the gifts, and a stranger sees the same as anyone", async () => {
    expect(await see([FreeGiftsKey])).toMatchObject({ carrying: [], home: [] });
    expect((await mine("9")).home).toEqual((await see()).home);
  });
});
