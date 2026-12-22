import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { AgentConfigSchema } from "@miyoria/brain/agent";
import { MarketConfigSchema } from "@miyoria/play/market";
import {
  Config,
  type ConfigSchema,
  configJsonSchema,
  defineManifest,
  type Module,
  type ModuleContext,
  SettingsError,
  Supervisor,
  settingFields,
} from "@miyoria/runtime/kernel";
import { openStore, type Store } from "@miyoria/store";
import type { JsonValue } from "@miyoria/types";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MODULE_CONFIG_SCHEMAS } from "../src/config-schema.js";
import { effectiveSection, ModuleSettings } from "../src/module-settings.js";

class Recorder implements Module {
  readonly seen: JsonValue[] = [];
  readonly manifest;
  constructor(
    id: string,
    readonly schema: ConfigSchema,
    requires: string[] = [],
  ) {
    this.manifest = defineManifest(id, id, { requires, configSchema: schema });
  }
  async start(ctx: ModuleContext): Promise<void> {
    this.seen.push(ctx.config(this.schema) as JsonValue);
  }
}

/** The `SettingsError` a call is refused with. */
async function refusal(call: Promise<unknown>): Promise<SettingsError> {
  try {
    await call;
  } catch (error) {
    if (error instanceof SettingsError) return error;
    throw error;
  }
  throw new Error("the call was not refused");
}

let store: Store | null = null;
afterEach(async () => {
  await store?.close();
  store = null;
});

/** `market` and `sample`, and `sing` requiring `market` (so restarting the market stops it). */
async function setup(toml = "", guard: string | null = null) {
  store = await openStore("memory://");
  const config = Config.fromToml(toml);
  const sup = new Supervisor();
  const state = { guard };
  const settings = new ModuleSettings({
    config,
    revisions: store.moduleState.revisions,
    supervisor: sup,
    guard: () => state.guard,
    checkMs: 10,
  });
  const market = new Recorder("market", MarketConfigSchema);
  const sample = new Recorder("sample", AgentConfigSchema);
  const sing = new Recorder("sing", MarketConfigSchema, ["market"]);
  for (const m of [market, sample, sing]) {
    const file = config.module(m.manifest.id).config;
    await sup.register(m, settings.boot(m.manifest.id, file, m.schema), true);
  }
  await sup.startAll();
  return { settings, sup, market, sample, sing, state, store };
}

describe("the example file", () => {
  // Every field the panel may change is also written (or commented) in the example file, under its
  // module's table, so whoever reads the file finds it there too.
  const text = readFileSync(
    fileURLToPath(new URL("../../../miyoria.example.toml", import.meta.url)),
    "utf8",
  );
  const lines = text.split(/\r?\n/).map((l) => l.replace(/^#\s?/, "").trim());
  for (const [id, schema] of MODULE_CONFIG_SCHEMAS) {
    if (schema === null) continue;
    const fields = settingFields(configJsonSchema(schema)).fields;
    if (fields.length === 0) continue;
    it(`names every panel field of \`${id}\``, () => {
      const missing = fields.filter((f) => {
        // A module id with a dot is a quoted key: `[modules."platform.discord.bot".emoji]`.
        const key = id.includes(".") ? JSON.stringify(id) : id;
        const table = ["modules", key, ...f.keys.slice(0, -1)].join(".");
        const start = lines.indexOf(`[${table}]`);
        if (start === -1) return true;
        const end = lines.findIndex((l, i) => i > start && l.startsWith("["));
        const body = lines.slice(start + 1, end === -1 ? undefined : end);
        return !body.some((l) => l.startsWith(`${f.keys.at(-1)} =`));
      });
      expect(missing.map((f) => f.path)).toEqual([]);
    });
  }
});

describe("effectiveSection", () => {
  it("lays the layer over the file key by key and skips a key that does not fit", () => {
    const out = effectiveSection(
      { lottery_min_buyers: 12, lottery_channel: "123456" },
      { lottery_min_buyers: 0, lottery_price: 7 },
      MarketConfigSchema,
    );
    expect(out.config).toEqual({
      lottery_min_buyers: 12,
      lottery_channel: "123456",
      lottery_price: 7,
    });
    expect(out.skipped.map((s) => s.keys)).toEqual([["lottery_min_buyers"]]);
  });
});

describe("ModuleSettings", () => {
  it("describes the marked fields with where each value comes from", async () => {
    const { settings } = await setup("[modules.market]\nlottery_min_buyers = 12\n");
    const view = settings.describe("market");
    expect(view.groups.map((g) => g.id)).toEqual(["lottery", "song"]);
    expect(view.fields.map((f) => f.path)).not.toContain("lottery_prize_share");
    expect(view.values.lottery_min_buyers).toMatchObject({ value: 12, source: "file", file: 12 });
    expect(view.values.lottery_channel).toMatchObject({ value: "", source: "default" });
    expect(view.revision).toBe(0);
    expect(settings.editable("market")).toBe(true);
  });

  it("saves into the layer, restarts the module and its dependents, and keeps a history", async () => {
    const { settings, market, sing, sample } = await setup(
      "[modules.market]\nlottery_min_buyers = 12\n",
    );
    const result = await settings.save(
      "market",
      { expected: 0, set: { lottery_min_buyers: 48, lottery: false }, reset: [] },
      "panel:p1",
    );
    expect(result).toMatchObject({ revision: 1, applied: "restarted", state: "running" });
    expect(market.seen.at(-1)).toMatchObject({ lottery_min_buyers: 48, lottery: false });
    expect(sing.seen).toHaveLength(2);
    const view = settings.describe("market");
    expect(view.values.lottery_min_buyers).toMatchObject({ value: 48, source: "panel", file: 12 });
    expect(view.updated).toMatchObject({ version: 1, by: "panel:p1" });

    // A nested field.
    await settings.save(
      "sample",
      { expected: 1, set: { "voice.activeness_level": "high" }, reset: [] },
      "p",
    );
    expect(sample.seen.at(-1)).toMatchObject({ voice: { activeness_level: "high" } });

    await settings.save(
      "market",
      { expected: 2, set: {}, reset: ["lottery_min_buyers"] },
      "panel:p1",
    );
    expect(market.seen.at(-1)).toMatchObject({ lottery_min_buyers: 12 });
    const history = settings.history("market");
    expect(history.items.map((h) => h.version)).toEqual([3, 1]);
    expect(history.items[0]?.changes).toEqual([
      { path: "lottery_min_buyers", label: "最少幾人", before: 48, after: null },
    ]);
    expect(settings.overrides().map((o) => o.key)).toEqual([
      "modules.market.lottery",
      "modules.sample.voice.activeness_level",
    ]);

    await settings.revert("market", 1, 3, "panel:p1");
    expect(market.seen.at(-1)).toMatchObject({ lottery_min_buyers: 48 });
  });

  it("refuses a bad value per field in zh-TW, an unmarked field, an env reference and a stale revision", async () => {
    const { settings } = await setup();
    const save = (set: Record<string, JsonValue>, expected = 0) =>
      refusal(settings.save("market", { expected, set, reset: [] }, "p"));
    const bad = await save({ lottery_min_buyers: 0 });
    expect(bad.kind).toBe("invalid");
    expect(bad.problems[0]?.path).toBe("lottery_min_buyers");
    expect(bad.problems[0]?.message).toMatch(/^最少幾人:.*1/);

    const hidden = await save({ lottery_prize_share: 0.5 });
    expect(hidden.kind).toBe("not_editable");
    expect(hidden.problems.map((p) => p.path)).toEqual(["lottery_prize_share"]);

    // biome-ignore lint/suspicious/noTemplateCurlyInString: the reference the layer refuses
    expect((await save({ lottery_channel: "${CHANNEL}" })).kind).toBe("not_editable");

    await settings.save("market", { expected: 0, set: { lottery_min_buyers: 2 }, reset: [] }, "p");
    expect((await save({ lottery_min_buyers: 3 })).kind).toBe("conflict");
  });

  it("waits for the guard before restarting what she is using, then applies", async () => {
    const { settings, market, state } = await setup("", "singing");
    expect(settings.describe("market").guard).toBe("singing");
    expect(settings.describe("sample").guard).toBeNull();
    const result = await settings.save(
      "market",
      { expected: 0, set: { lottery_min_buyers: 5 }, reset: [] },
      "p",
    );
    expect(result.applied).toBe("deferred");
    expect(settings.pending("market")).toBe("singing");
    expect(market.seen).toHaveLength(1);
    state.guard = null;
    await vi.waitFor(() => expect(market.seen).toHaveLength(2));
    expect(market.seen.at(-1)).toMatchObject({ lottery_min_buyers: 5 });
    expect(settings.pending("market")).toBeNull();
    settings.close();
  });

  it("expands the layer's env references and calls a key equal to the file's the file's", async () => {
    const env = (name: string) => (name === "LOTTERY_CHANNEL" ? "123456" : undefined);
    store = await openStore("memory://");
    // biome-ignore lint/suspicious/noTemplateCurlyInString: the reference the import keeps
    const ref = "${LOTTERY_CHANNEL}";
    // biome-ignore lint/suspicious/noTemplateCurlyInString: a variable that is not set
    const missing = "${NOPE}";
    const config = Config.fromToml(`[modules.market]\nlottery_channel = "${ref}"\n`, env);
    const settings = new ModuleSettings({
      config,
      revisions: store.moduleState.revisions,
      supervisor: new Supervisor(),
      guard: () => null,
      env,
    });
    // What `miyoria config import` writes: the file as it is, references and all.
    store.moduleState.revisions.write(
      {
        modules: {
          market: { lottery_channel: ref, lottery_min_buyers: 30, lottery_price: missing },
        },
      },
      "import",
    );
    const file = config.module("market").config;
    const booted = settings.boot("market", file, MarketConfigSchema) as Record<string, JsonValue>;
    expect(booted.lottery_channel).toBe("123456");
    expect(booted.lottery_min_buyers).toBe(30);
    // A variable that is not set: the key is skipped, never a literal reference.
    expect(booted.lottery_price).toBeUndefined();
    const sup = new Supervisor();
    await sup.register(new Recorder("market", MarketConfigSchema), booted, false);
    const view = new ModuleSettings({
      config,
      revisions: store.moduleState.revisions,
      supervisor: sup,
      guard: () => null,
      env,
    }).describe("market");
    expect(view.values.lottery_channel).toMatchObject({ value: "123456", source: "file" });
    expect(view.values.lottery_min_buyers).toMatchObject({ value: 30, source: "panel" });
    expect(view.values.lottery_price?.invalid).toBe("環境變數 NOPE 沒有設定");
  });

  it("skips a panel value that no longer fits, at boot and on the form", async () => {
    const { settings, store: s } = await setup("[modules.market]\nlottery_min_buyers = 12\n");
    // A value an older schema took, written straight into the revisions.
    s.moduleState.revisions.write({ modules: { market: { lottery_min_buyers: 0 } } }, "test");
    const view = settings.describe("market");
    expect(view.values.lottery_min_buyers).toMatchObject({ value: 12, source: "file" });
    expect(view.values.lottery_min_buyers?.invalid).toBeTruthy();
    expect(settings.boot("market", { lottery_min_buyers: 12 }, MarketConfigSchema)).toEqual({
      lottery_min_buyers: 12,
    });
  });
});
