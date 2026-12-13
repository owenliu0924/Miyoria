// The facts module's event log read back for a replay, on the real module and a real database
// file: what it logs comes out as lines the replay's own parser takes.

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FactsModule, toReplayLines } from "@miyoria/memory/facts";
import { Supervisor } from "@miyoria/runtime/kernel";
import {
  entryTopic,
  formatEntry,
  isReplayInput,
  parseReplayLog,
} from "@miyoria/runtime/replay-log";
import { SqliteStore } from "@miyoria/store";
import { EventLogKey, Events, toTimestamp, type VoiceUtterance } from "@miyoria/types";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const VOICE = { platform: "discord", scope: "g", channel: "v", kind: "voice" } as const;

function utterance(text: string): VoiceUtterance {
  const at = toTimestamp(Date.now());
  return {
    id: "u1",
    context: VOICE,
    speaker: { account: { platform: "discord", id: "100" }, display_name: "Owen", is_bot: false },
    text,
    language: null,
    emotion: null,
    audio_events: [],
    started_at: at,
    ended_at: at,
    asr_ms: 1,
  };
}

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "miyoria-replay-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("reading the log back for a replay", () => {
  it("gives lines the replay's own parser takes", async () => {
    const store = await SqliteStore.open(join(dir, "replay.db"));
    const sup = new Supervisor();
    await sup.register(new FactsModule(store, "p"), { flush_ms: 5 }, true);
    await sup.startAll();
    sup.bus.publish("voice.link", Events.VoiceUtteranceEvent, utterance("晚安"));
    const log = sup.services.require(EventLogKey);
    await vi.waitFor(async () => {
      expect(await log.query({ sources: ["voice.asr"] })).toHaveLength(1);
    });
    const lines = toReplayLines(await log.query({ sources: ["voice.asr"] }));
    const parsed = parseReplayLog(lines.map(formatEntry).join("\n"));
    expect(parsed.entries).toEqual(lines);
    const entry = parsed.entries[0];
    if (!entry) throw new Error("nothing was logged");
    expect(entryTopic(entry)).toBe("voice.utterance");
    expect(isReplayInput(entryTopic(entry), entry.source)).toBe(true);
    await sup.stopAll();
    await store.close();
  });
});
