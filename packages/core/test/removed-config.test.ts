import { ActivityConfigSchema } from "@miyoria/brain/activity";
import { AgentConfigSchema } from "@miyoria/brain/agent";
import { MindConfigSchema } from "@miyoria/heart/mind";
import { HostConfigSchema } from "@miyoria/plugin-host/ext-host";
import { Config } from "@miyoria/runtime/kernel";
import { SandboxConfigSchema } from "@miyoria/workspace/sandbox";
import { WebConfigSchema } from "@miyoria/workspace/web";
import { describe, expect, it } from "vitest";
import { assertStartConfig } from "../src/config-schema.js";
import { removedConfigKeys, warnRemovedKeys } from "../src/removed-config.js";

const toml = (text: string): Config => Config.fromToml(text, () => "x");

describe("config keys that are no longer read", () => {
  const old = toml(`
[core]
pipeline = "v2"
[modules.agent]
runner = "v2"
debounce_ms = 900
session_usd_per_hour = 2
session_tokens_per_hour = 100000
text_calls_per_round = 4
text_tokens = 500000
text_rounds = 12
[modules.agent.delegate]
daily_usd = 5
daily_tokens = 1000
reflect_daily_tokens = 1000
reflect_daily_usd = 0.3
[modules.agent.delegate.kinds.worker]
calls_per_round = 3
tokens = 9
rounds = 7
[modules.web]
window_s = 300
search_per_person = 2
read_per_job = 5
image_global = 9
region = "us-en"
[modules.mind]
max_calls_per_hour = 7
journal_keep = 7
[modules.social]
appraisal_every_lines = 8
[modules.self.heart]
crush_threshold = 0.4
[modules.world]
care_min_affinity = 20
[modules.mind.daily_posts]
enabled = true
channel = "1"
[modules.agent.attention]
talk_floor = 0.2
[modules.agent.voice]
gray_low = 0.2
debounce_ms = 650
[modules.agent.mainline]
history_lines = 100
self_chars = 1500
[modules.agent.work]
max_steps = 5
daily_tokens = 1000
[modules.agent.corrections]
claims = false
self_talk = false
[modules.agent.rhythm]
looks_per_hour = 3
reactions_per_hour = 9
[llm.thinking]
chat = true
[llm.reasoning]
chat_text = "low"
plan = "high"
`);

  it("load without an error and their values are ignored", () => {
    expect(() => assertStartConfig(old)).not.toThrow();
    const agent = AgentConfigSchema.parse(old.section("modules.agent"));
    expect(agent).not.toHaveProperty("runner");
    expect(agent.debounce_ms).toBe(900);
    expect(agent).not.toHaveProperty("session_usd_per_hour");
    expect(agent).not.toHaveProperty("text_tokens");
    expect(agent.text_rounds).toBe(12);
    expect(agent.delegate).not.toHaveProperty("daily_usd");
    expect(agent.delegate.reflect_daily_usd).toBe(0.3);
    expect(agent.delegate.kinds.worker).not.toHaveProperty("calls_per_round");
    expect(agent.delegate.kinds.worker.rounds).toBe(7);
    const web = WebConfigSchema.parse(old.section("modules.web"));
    expect(web).not.toHaveProperty("search_per_person");
    expect(web.region).toBe("us-en");
    const mind = MindConfigSchema.parse(old.section("modules.mind"));
    expect(mind).not.toHaveProperty("daily_posts");
    expect(mind).not.toHaveProperty("max_calls_per_hour");
    expect(mind.journal_keep).toBe(7);
    // The keys beside the removed ones are still read.
    expect(agent.voice.debounce_ms).toBe(650);
    expect(agent.voice).not.toHaveProperty("gray_low");
    expect(agent.mainline.self_chars).toBe(1500);
    expect(agent.mainline).not.toHaveProperty("history_lines");
    expect(agent).not.toHaveProperty("work");
    expect(agent.corrections.self_talk).toBe(false);
    expect(agent.corrections).not.toHaveProperty("claims");
  });

  it("are named in one warning, and only the ones the file holds", () => {
    const lines: string[] = [];
    const found = warnRemovedKeys(old, (m) => lines.push(m));
    expect(lines).toHaveLength(1);
    const expected = [
      "core.pipeline",
      "llm.thinking",
      "modules.agent.runner",
      "modules.agent.attention",
      "modules.agent.session_usd_per_hour",
      "modules.agent.session_tokens_per_hour",
      "modules.agent.text_calls_per_round",
      "modules.agent.text_tokens",
      "modules.agent.delegate.daily_usd",
      "modules.agent.delegate.daily_tokens",
      "modules.agent.delegate.reflect_daily_tokens",
      "modules.agent.delegate.kinds.worker.calls_per_round",
      "modules.agent.delegate.kinds.worker.tokens",
      "modules.web.window_s",
      "modules.web.search_per_person",
      "modules.web.image_global",
      "modules.web.read_per_job",
      "modules.agent.voice.gray_low",
      "modules.agent.mainline.history_lines",
      "modules.agent.work",
      "modules.agent.corrections.claims",
      "modules.agent.rhythm.looks_per_hour",
      "modules.mind.daily_posts",
      "modules.social",
      "modules.self.heart",
      "modules.world.care_min_affinity",
      "modules.mind.max_calls_per_hour",
      "llm.reasoning.plan",
    ];
    expect(found).toEqual(expected);
    for (const path of expected) expect(lines[0]).toContain(`\`${path}\``);
    // Keys that are still read are not named, nor is a table that stays.
    for (const kept of [
      "debounce_ms`",
      "journal_keep",
      "voice.debounce_ms",
      "self_chars",
      "self_talk",
      "reactions_per_hour",
      "`llm.reasoning`",
      "text_rounds",
      "reflect_daily_usd",
      "kinds.worker.rounds",
      "region",
    ]) {
      expect(lines[0]).not.toContain(kept);
    }
  });

  it("of her games (removed 2026-12) load, are ignored and are named", () => {
    const games = toml(`
[llm.purposes]
chat = ["x:y"]
game = ["x:y"]
[modules.game]
decide_secs = 20
default_game = "minecraft"
[modules.game.chat]
enabled = true
[modules.extensions]
dirs = ["extensions"]
host_game_adapters = ["miyoria.minecraft", "miyoria.neuro"]
[modules.activity]
game_timeout_ms = 300000
restore_grace_ms = 180000
restore_poll_ms = 5000
[modules.arbiter]
game_hold_mins = 60
[modules.facts]
hazard_events = ["damage"]
[modules.self.satisfy]
playing_per_hour = 0.2
[modules.sing]
busy_remind_secs = 60
`);
    expect(() => assertStartConfig(games)).not.toThrow();
    const host = HostConfigSchema.parse(games.section("modules.extensions"));
    expect(host).not.toHaveProperty("host_game_adapters");
    expect(host.dirs).toEqual(["extensions"]);
    expect(ActivityConfigSchema.parse(games.section("modules.activity"))).not.toHaveProperty(
      "game_timeout_ms",
    );
    expect(removedConfigKeys(games)).toEqual([
      "modules.game",
      "modules.extensions.host_game_adapters",
      "modules.activity.game_timeout_ms",
      "modules.activity.restore_grace_ms",
      "modules.activity.restore_poll_ms",
      "modules.arbiter.game_hold_mins",
      "modules.facts.hazard_events",
      "modules.self.satisfy.playing_per_hour",
      "modules.sing.busy_remind_secs",
      "llm.purposes.game",
    ]);
  });

  it("of what one person could use (removed 2026-12) load, are ignored and are named", () => {
    const quotas = toml(`
[modules.agent.quota]
person_usd_per_hour = 3
person_cpu_seconds_per_day = 28800
[modules.actions]
work_min_bond = 15
[modules.sandbox]
sessions = { max = 4, per_person = 2 }
[modules.sandbox.workspace]
max_mb = 100
person_max_mb = 10
person_max_files = 20
[modules.sandbox.browser]
max_sessions = 3
per_person = 2
`);
    expect(() => assertStartConfig(quotas)).not.toThrow();
    const sandbox = SandboxConfigSchema.parse(quotas.section("modules.sandbox"));
    expect(sandbox.sessions).not.toHaveProperty("per_person");
    expect(sandbox.workspace).not.toHaveProperty("person_max_mb");
    expect(sandbox.workspace).not.toHaveProperty("person_max_files");
    expect(sandbox.browser).not.toHaveProperty("per_person");
    // The totals beside them are still read.
    expect(sandbox).toMatchObject({
      sessions: { max: 4 },
      workspace: { max_mb: 100 },
      browser: { max_sessions: 3 },
    });
    expect(removedConfigKeys(quotas)).toEqual([
      "modules.agent.quota",
      "modules.actions.work_min_bond",
      "modules.sandbox.workspace.person_max_mb",
      "modules.sandbox.workspace.person_max_files",
      "modules.sandbox.sessions.per_person",
      "modules.sandbox.browser.per_person",
    ]);
  });

  it("of the party games (removed 2026-12) load, are ignored and are named", () => {
    const party = toml(`
[llm.purposes]
chat = ["x:y"]
party = ["x:y"]
[modules.party]
quiz_rounds = 5
song_rounds = 3
soup_mins = 9
[modules.party.rewards]
max_coins = 5
[modules.sing]
clips = false
clip_wait_ms = 100
[modules.economy]
prediction_auto_close_minutes = 5
`);
    expect(() => assertStartConfig(party)).not.toThrow();
    expect(removedConfigKeys(party)).toEqual([
      "modules.party",
      "modules.sing.clips",
      "modules.sing.clip_wait_ms",
      "modules.economy.prediction_auto_close_minutes",
      "llm.purposes.party",
    ]);
  });

  it("of the auction and the predictions (removed 2026-12) load, are ignored and are named", () => {
    const old = toml(`
[llm.purposes]
chat = ["x:y"]
market = ["x:y"]
[modules.market]
auction = true
auction_channel = "100000000000000001"
auction_lots = ["frame", "call_name"]
lottery_price = 10
[modules.economy]
bet_max = 50
prediction_rake = 0.05
[modules.economy.play_rewards]
headpat = 1
prediction_join = 3
`);
    expect(() => assertStartConfig(old)).not.toThrow();
    // What the lottery and the other play rewards read is not named.
    expect(removedConfigKeys(old)).toEqual([
      "modules.market.auction",
      "modules.market.auction_channel",
      "modules.market.auction_lots",
      "llm.purposes.market",
      "modules.economy.bet_max",
      "modules.economy.prediction_rake",
      "modules.economy.play_rewards.prediction_join",
    ]);
  });

  it("make no warning in a file that holds none", () => {
    const lines: string[] = [];
    const clean = toml(`[modules.agent]\ndebounce_ms = 900\n`);
    expect(removedConfigKeys(clean)).toEqual([]);
    warnRemovedKeys(clean, (m) => lines.push(m));
    expect(lines).toEqual([]);
  });
});
