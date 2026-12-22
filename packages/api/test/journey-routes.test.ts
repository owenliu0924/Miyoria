// Her world's routes over the real journey: what everybody sees, whose gift is whose and who is named
// for one, her drawing of a find, and that giving is refused in words.

import { contract, type Journey, type MemberJourney, routeMeta } from "@miyoria/contracts/api";
import { EconomyKey, FreeGiftsKey, STRANGER } from "@miyoria/economy";
import { PictureCardsKey } from "@miyoria/play/cards";
import {
  JourneyConfigSchema,
  JourneyKey,
  JourneyService,
  JourneyStore,
  journeySchema,
} from "@miyoria/play/journey";
import { IdentityStoreKey, PeopleStoreKey } from "@miyoria/store";
import { openTestDb, type TestDb } from "@miyoria/store/testing";
import {
  type AccountRef,
  AuthorizerKey,
  type PersonId,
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
let left: Set<string>;
let audits: unknown[][];
let blocked: boolean;

beforeEach(() => {
  now = T0;
  left = new Set();
  audits = [];
  blocked = false;
  t = openTestDb({ identity: true, plugins: [journeySchema] });
  journey = new JourneyService(new JourneyStore(t.db), {
    config: JourneyConfigSchema.parse({}),
    clock: { now: () => now } as never,
    log: { info: () => {}, warn: () => {} },
    busy: () => null,
    writer: () => null,
    post: async () => "held",
    onFind: () => {},
  });
});
afterEach(() => t.close());

const present = (id: string, item: string, kind: string, from: string | null) => ({
  id,
  item,
  kind,
  kind_word: "",
  line: null,
  favourite: false,
  at: toTimestamp(T0 - Number(id.slice(1)) * HOUR),
  from,
});

/** The routes as `id`; `without`: services that are not there. */
function app(id: string | null, without: readonly unknown[] = []) {
  const services = new Map<unknown, unknown>([
    [JourneyKey, journey],
    [AuthorizerKey, { allows: () => true }],
    [SocialSignalsKey, { attitude: () => (blocked ? { blocked: true } : null) }],
    [
      PeopleStoreKey,
      {
        personByAccount: async (a: AccountRef) =>
          a.id in NAMES ? { id: `p${a.id}`, display_name: NAMES[a.id], accounts: [] } : null,
      },
    ],
    [
      IdentityStoreKey,
      { accountsOf: async (p: PersonId) => [{ display_name: NAMES[p.slice(1)] ?? "?" }] },
    ],
    [EconomyKey, { offBoard: async () => left }],
    [
      FreeGiftsKey,
      {
        collection: async () => ({
          recent: [
            present("g1", "一杯珍奶", "drink", "小美"),
            present("g2", "桌燈", "small_object", "小美"),
            present("g3", "BADWORD", "small_object", null),
          ],
          favourites: [present("g2", "桌燈", "small_object", "小美")],
        }),
        mine: async (a: AccountRef) => (a.id === "2" ? [{ id: "g2" }] : []),
      },
    ],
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
    auditAs: async (...a: unknown[]) => void audits.push(a),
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
  (await (await app(id).request("/api/member/journey")).json()) as MemberJourney;
const give = (id: string, thing: string) =>
  app(id).request("/api/member/journey/gift", {
    method: "POST",
    body: JSON.stringify({ id: thing }),
    headers: { "content-type": "application/json" },
  });

describe("her world's routes", () => {
  it("are public and a limited member's, and go away with the public side's switch", () => {
    for (const name of ["mine", "gift"]) {
      expect(routeMeta(contract, ["journey", name])).toEqual({
        audience: "member",
        permission: null,
        limited: true,
      });
    }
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

  it("take one thing a trip, which stays in her house under its giver's name", async () => {
    expect(await (await give("1", "umbrella")).json()).toMatchObject({
      carrying: [{ id: "umbrella", name: "折疊傘", yours: true }],
      gift: { can: false, why: "這一趟你已經給過了" },
    });
    expect((await give("1", "socks")).status).toBe(409);
    expect((await give("2", "umbrella")).status).toBe(409);
    expect((await give("2", "rocket")).status).toBe(404);
    expect((await give("9", "socks")).status).toBe(403);
    expect(audits).toHaveLength(1);
    expect((await see()).carrying).toEqual([{ id: "umbrella", name: "折疊傘", yours: false }]);
    now += 1;
    await give("3", "socks");
    journey.go("walk", 1);
    now += 2 * HOUR;
    const home = (v: Journey) => v.home.map((h) => [h.name, h.by, h.yours]);
    expect(home(await see())).toEqual([
      ["襪子", "匿名", false],
      ["折疊傘", "阿明", false],
      ["桌燈", "小美", false],
    ]);
    expect(home(await mine("1"))[1]).toEqual(["折疊傘", "阿明", true]);
    expect(home(await mine("2"))[2]).toEqual(["桌燈", "小美", true]);
    // Off the boards, and when nobody can tell, unnamed.
    left.add("p1");
    expect(home(await see())[1]).toEqual(["折疊傘", null, false]);
    expect(home(await see([EconomyKey]))[0]).toEqual(["襪子", null, false]);
    expect(JSON.stringify(await mine("1"))).not.toMatch(/"p[123]"/);
  });

  it("let someone she does not know, or blocked, look but not give", async () => {
    expect((await mine("9")).gift).toEqual({ can: false, why: STRANGER, things: [] });
    blocked = true;
    expect((await mine("1")).gift.can).toBe(false);
    expect((await give("1", "umbrella")).status).toBe(403);
  });
});
