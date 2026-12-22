// What a member may have her make and hand over, on the real Core: every call goes through the gate
// with the roles a fresh install has. They hold nothing but the `user` role and she has never met
// them (no bond); she writes a page into the shared workspace, exports it, puts it on the file
// origin, where it opens in a browser, and sends the file with its link.

import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { type ActionResult, ActuatorRegistryKey } from "@miyoria/gate/actions";
import { Config, configureLogging } from "@miyoria/runtime/kernel";
import { openStore } from "@miyoria/store";
import {
  type AccountRef,
  AuthorizerKey,
  type ContextKey,
  type JsonValue,
  MouthKey,
  type OutgoingMessage,
  type PlatformSink,
  PlatformSinksKey,
  Principals,
} from "@miyoria/types";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Core } from "../src/boot.js";
import { buildCore } from "../src/modules.js";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const SERVER = "900000000000000999";
const MIA: AccountRef = { platform: "discord", id: "900000000000000021" };
const BEN: AccountRef = { platform: "discord", id: "900000000000000022" };
const ROOM: ContextKey = { platform: "discord", scope: SERVER, channel: "c1", kind: "channel" };
const TURN = "T-member-page";
const HTML =
  '<!doctype html><html><head><link rel="stylesheet" href="style.css"></head>' +
  "<body><h1>Mia 的網頁</h1></body></html>\n";

const toml = (s: string) => JSON.stringify(s.replaceAll("\\", "/"));

async function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const server = createServer();
    server.once("error", fail);
    server.listen(0, "127.0.0.1", () => {
      const a = server.address();
      server.close(() => done(typeof a === "object" && a !== null ? a.port : 0));
    });
  });
}

function config(db: string, api: number, files: number): string {
  const off = [
    "platform.discord.bot",
    "voice",
    "voice.link",
    "stage.link",
    "cluster",
    "speech",
    "sing",
    "live",
    "mcp",
    "market",
    "extensions",
    "eval",
    "web",
    "http_tools",
    "knowledge",
    "conversation",
    "reflect",
  ];
  return `[core]
profile = "deepseek-chan"
profiles_dir = ${toml(join(ROOT, "profiles"))}
database_url = ${toml(`sqlite:${db}`)}

[llm.call_log]
enabled = false

${off.map((id) => `[modules.${id.includes(".") ? `"${id}"` : id}]\nenabled = false\n`).join("\n")}
[modules.sandbox]
enabled = true
backend = "local"
docker = "no-docker-here"

[modules.api]
bind = "127.0.0.1:${api}"
token = "test-token"
panel_dir = ""

[modules.api.discord_oauth]
client_id = "test"
client_secret = "test"
redirect_uri = "http://127.0.0.1:${api}/api/auth/oauth/callback"

[modules.api.files]
origin = "http://127.0.0.1:${files}"
bind = "127.0.0.1:${files}"
pages_public = true
`;
}

/** Takes attachments, as Discord does, and keeps what was sent. */
class Sink implements PlatformSink {
  readonly platform = "discord";
  readonly sent: OutgoingMessage[] = [];
  attachmentLimit(): number {
    return 10_000_000;
  }
  async send(context: ContextKey, message: OutgoingMessage) {
    this.sent.push(message);
    return { context, id: `m${this.sent.length}` } as never;
  }
  async react(): Promise<void> {}
  async typing(): Promise<void> {}
}

let dir = "";
let origin = "";
let core: Core;
const sink = new Sink();

beforeAll(async () => {
  configureLogging({ level: "error" });
  dir = mkdtempSync(join(tmpdir(), "miyoria-member-page-"));
  const db = join(dir, "miyoria.db");
  const seed = await openStore(`sqlite:${db}`);
  const places = seed.places;
  if (!places) throw new Error("no places");
  const space = places.seen("discord", SERVER, "測試伺服器");
  places.memberSeen(space, MIA, "Mia");
  places.memberSeen(space, BEN, "Ben");
  await seed.close();
  const [api, files] = [await freePort(), await freePort()];
  origin = `http://127.0.0.1:${files}`;
  core = await buildCore(
    Config.fromToml(config(db, api, files), () => undefined),
    { baseDir: dir, discord: false },
  );
  await core.start();
  core.services.require(PlatformSinksKey).register(sink);
}, 120_000);

afterAll(async () => {
  await core?.stop();
  rmSync(dir, { recursive: true, force: true });
}, 60_000);

/** What one call of hers for `who` gave; it has to pass the gate. */
async function call(
  capability: string,
  args: JsonValue,
  who: AccountRef = MIA,
): Promise<ActionResult> {
  const outcome = await core.services
    .require(ActuatorRegistryKey)
    .invoke({ principal: Principals.user(who, ROOM), capability, args, why: null, turn: TURN });
  if (outcome.status !== "done") throw new Error(`${capability}: ${JSON.stringify(outcome)}`);
  return outcome.result;
}

const data = (r: ActionResult) => (r.data ?? {}) as Record<string, string>;

/** Exports `path` for `who`; the artifact's id. */
async function exported(path: string, who?: AccountRef): Promise<string> {
  const outcome = await call("workspace.export", { path }, who);
  expect(outcome).toMatchObject({ data: { ok: true } });
  return data(outcome).artifact_id as string;
}

describe("a member she has never met", () => {
  it("holds no node of the work itself, only the one to ask for it", () => {
    const auth = core.services.require(AuthorizerKey);
    expect(auth.allows(MIA, "sandbox.workspace")).toBe(false);
    expect(auth.allows(MIA, "work.bond")).toBe(true);
    expect(core.services.require(ActuatorRegistryKey).permit(MIA, "sandbox.workspace")).toBe(
      "member",
    );
  });

  it("has a page written, exported and published, and it opens", async () => {
    for (const [path, content] of [
      ["site/index.html", HTML],
      ["site/style.css", "h1 { color: teal; }\n"],
    ] as const) {
      await call("workspace.write", { path, content });
    }
    const page = await exported("site/index.html");
    const css = await exported("site/style.css");
    const out = await call("page.publish", {
      artifact: page,
      assets: [{ path: "style.css", artifact: css }],
      to: "anyone",
    });
    expect(out).toMatchObject({ data: { ok: true, audience: "link" } });
    const url = data(out).url as string;
    expect(url.startsWith(`${origin}/p/`)).toBe(true);
    const res = await fetch(url);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(await res.text()).toContain("Mia 的網頁");
    const style = await fetch(new URL("style.css", url));
    expect(await style.text()).toContain("teal");

    // For them alone, which is what no `to` means, it asks for the login.
    const own = await call("page.publish", { artifact: page });
    expect(own).toMatchObject({ data: { ok: true, audience: "person" } });
    const closed = await fetch(data(own).url as string, { redirect: "manual" });
    expect(await closed.text()).not.toContain("Mia 的網頁");

    // And it can be found and taken back.
    expect((await call("page.list", {})).text).toContain(data(out).page_id);
    const taken = await call("page.unpublish", { page: data(out).page_id as string });
    expect(taken).toMatchObject({ data: { ok: true } });
    expect((await fetch(url)).status).not.toBe(200);
  });

  it("gets the file sent, with a link of the file origin", async () => {
    await call("workspace.write", { path: "notes.txt", content: "整理好的筆記\n" });
    const id = await exported("notes.txt");
    // A file is only sent in a turn of hers; the turn itself is not what is looked at here.
    vi.spyOn(core.services.require(MouthKey), "owns").mockReturnValue(true);
    const out = await call("share", { artifact: id });
    expect(out).toMatchObject({ data: { ok: true, artifact_id: id } });
    const url = data(out).url as string;
    expect(url.startsWith(`${origin}/`)).toBe(true);
    expect(sink.sent.at(-1)).toMatchObject({ text: url, attachments: [{ artifact_id: id }] });
  });

  it("another member publishes from the same workspace what is exported for them", async () => {
    await call("workspace.write", { path: "both.html", content: HTML });
    const mias = await exported("both.html");
    expect((await call("page.publish", { artifact: mias }, BEN)).data).toMatchObject({
      refused: "not_for_them",
    });
    const bens = await exported("both.html", BEN);
    expect((await call("page.publish", { artifact: bens }, BEN)).data).toMatchObject({ ok: true });
  });
});
