#!/usr/bin/env node
// Builds the incident fixtures in ../fixtures from the live database, read-only.
//
//   node scripts/extract-incidents.mjs [--db data/miyoria.db] [--out fixtures] [--owner-id ID]
//
// The owner's account id is read from --owner-id, MIYORIA_OWNER_ID or the repository's .env (it is
// only used to tell the owner from everyone else; it is never written out). The fixtures keep no
// Discord id and no display name: people become `owner` and `viewer-N`, mentions and ids are cut
// from the text, and the text of other people is dropped unless a check needs it (the owner's
// prohibition). Her own lines are kept because the checks read them.
//
// The rows are addressed by `seq` (log_events, message_log) and by time (audit_log); they belong
// to the run of 2026-11-07 and 2026-11-08 (UTC+8). Run it against a copy of that database: a
// database that was reset since will not have them, and the script says so.

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  Anon,
  audit,
  db,
  events,
  gateEvents,
  iso,
  messages,
  need,
  opt,
  round,
  saidOf,
  turnLines,
  us,
  withoutMarkup,
} from "./lib.mjs";

const outDir = resolve(
  process.cwd(),
  opt("--out", join(dirname(fileURLToPath(import.meta.url)), "..", "fixtures")),
);

// ---- fixtures ---------------------------------------------------------------------------------

const fixtures = [];

/** A tool or markup written into her speech: the parser is asked about her lines again. */
function markupFixture(spec) {
  const lines = turnLines(spec.seq);
  const t0 = lines[0].at;
  const anon = new Anon();
  for (const l of lines) for (const a of l.body.audience ?? []) anon.add(a);
  const said = saidOf(lines, t0, anon);
  let clean = said.map((s) => ({ ...s, text: withoutMarkup(s.text) })).filter((s) => s.text !== "");
  // A reply that was nothing but the tag: the control says something and calls the tool.
  if (clean.length === 0) {
    clean = [{ type: "said", t: 0, channel: said[0].channel, text: "好,我來唱。" }];
  }
  const calls = spec.tool
    ? [{ type: "call", t: said.at(-1).t, tool: spec.tool, native: false }]
    : [];
  const fixture = {
    id: spec.id,
    title: spec.title,
    category: "tool_as_text",
    incident: {
      at: iso(t0),
      summary: spec.summary,
      source: [`log_events seq ${lines[0].seq}-${lines.at(-1).seq}`],
    },
    harness: "parser",
    trace: [...said, ...calls],
    control: [
      ...clean,
      ...(spec.tool
        ? [{ type: "call", t: clean.at(-1).t + 1, tool: spec.tool, native: true }]
        : []),
    ],
    checks: [{ rule: "no_markup_in_speech" }],
    ...spec.status,
  };
  fixtures.push(fixture);
}

markupFixture({
  id: "tool-text-sing-request-malformed-tag",
  seq: 8860,
  tool: "sing_request",
  title: "sing_request written as text with a stray quote, spoken aloud",
  summary:
    'She promised to prepare the song again and wrote the call as text (<sing_request">). The voice channel got the markup as a line; the turn made no call (actions: []).',
  status: {
    status: "xfail",
    reason:
      "the expression parser drops only the tags it recognises (snake_case names); the rest of the model's function-call text reaches the speech as plain words",
    flips_with:
      "agent: expression parser drops tool-call markup it cannot parse (and the tool-as-text retry)",
  },
});
markupFixture({
  id: "tool-text-sing-request-headless-close",
  seq: 13976,
  tool: "sing_request",
  title: "sing_request half written: no opening tag, closing tag spoken",
  summary:
    "The model wrote <query>, <by> and </sing_request> without the opening tag; the voice channel got the lines and the song was not requested by the call.",
  status: {
    status: "xfail",
    reason:
      "the expression parser drops only the tags it recognises (snake_case names); the rest of the model's function-call text reaches the speech as plain words",
    flips_with:
      "agent: expression parser drops tool-call markup it cannot parse (and the tool-as-text retry)",
  },
});
markupFixture({
  id: "tool-text-sing-start-bare-tag",
  seq: 2303,
  tool: "sing_start",
  title: "sing_start sent to the channel as a message",
  summary: "Her whole reply was the text <sing_start>, delivered to the text channel as a message.",
  status: { status: "pass" },
});
markupFixture({
  id: "tool-text-dsml-leak",
  seq: 9260,
  tool: "sing_start",
  title: "function-call end tags (DSML) read out after saying she starts singing",
  summary:
    "After 開唱 she said three closing tags of the model's function-call format; the start was intended as a call, the turn made none (actions: []).",
  status: {
    status: "xfail",
    reason:
      "the expression parser drops only the tags it recognises (snake_case names); the rest of the model's function-call text reaches the speech as plain words",
    flips_with:
      "agent: expression parser drops tool-call markup it cannot parse (and the tool-as-text retry)",
  },
});

/** The tool was never called, whatever the text did: the retry the agent does not have. */
{
  const lines = turnLines(8860);
  const t0 = lines[0].at;
  const anon = new Anon();
  for (const l of lines) for (const a of l.body.audience ?? []) anon.add(a);
  const said = saidOf(lines, t0, anon);
  fixtures.push({
    id: "tool-text-never-called-natively",
    title: "a tool written as text is dropped, never turned into the call",
    category: "tool_as_text",
    incident: {
      at: iso(t0),
      summary:
        "The same turn as the malformed sing_request: she says she will prepare the song, the call is text, nothing retries it and the request never happens.",
      source: [`log_events seq ${lines[0].seq}-${lines.at(-1).seq}`],
    },
    harness: "trace",
    trace: [...said, { type: "call", t: said.at(-1).t, tool: "sing_request", native: false }],
    control: [
      ...said.map((s) => ({ ...s, text: withoutMarkup(s.text) })).filter((s) => s.text !== ""),
      { type: "call", t: said.at(-1).t + 2, tool: "sing_request", native: true },
    ],
    checks: [{ rule: "tool_called_natively", tool: "sing_request" }],
    status: "xfail",
    reason:
      "a tool written as text is only logged (`tool written as text`) and dropped; the turn is not re-asked for a native call, so what she promised does not happen",
    flips_with:
      "agent: tool-as-text retry (re-ask the model once for a native call when a tool name shows up as text); re-record the case and run `--trace`",
  });
}

// -- the stage did not answer --------------------------------------------------------------------

{
  const from = us("2026-11-08T01:04:15+08:00");
  const to = us("2026-11-08T01:06:30+08:00");
  const gates = gateEvents(
    need(audit(from, to, "gate.stage.stream"), "stage.stream"),
    from,
    new Anon(),
    true,
  );
  const t0 = from;
  const anon = new Anon();
  const lo = need(
    db.prepare("select min(seq) as s from log_events where at >= ?").all(from),
    "window",
  )[0].s;
  const hi = db.prepare("select max(seq) as s from log_events where at <= ?").get(to).s;
  const obs = events(lo, hi, (e) => e.kind === "observation" && e.source === "stage").map((e) => {
    const text = e.body.observation.summary;
    return {
      type: "observe",
      t: round((e.at - t0) / 1e6),
      source: "stage",
      text,
      ...(/出錯|失敗|沒有連上/.test(text) ? { error: true } : {}),
    };
  });
  const said = saidOf(
    events(lo, hi, (e) => e.kind === "utterance" && e.source === "mainline"),
    t0,
    anon,
  );
  fixtures.push({
    id: "stage-stream-failure-unseen",
    title: "/stream start failed three times in a minute and she never knew",
    category: "fault",
    incident: {
      at: iso(t0),
      summary:
        "The owner ran /stream start at 01:04:19, 01:04:28 and 01:04:59; the stage node answered 'did not answer in time'. The log holds no event of the failure: the only stage line is a scene change saying nothing is live, and nothing she said mentions the stream.",
      source: [
        "audit_log gate.stage.stream 2026-11-08 01:04-01:05",
        "log_events source stage, mainline in the same window",
      ],
    },
    harness: "trace",
    trace: [...gates, ...obs, ...said].sort((a, b) => a.t - b.t),
    control: [
      ...gates,
      {
        type: "observe",
        t: gates.at(-1).t + 3,
        source: "stage",
        text: "直播沒有開起來:直播機沒有回應",
        error: true,
      },
      { type: "said", t: gates.at(-1).t + 5, channel: "text", text: "直播沒開成,直播機沒有回我。" },
    ].sort((a, b) => a.t - b.t),
    checks: [{ rule: "failure_surfaced", capability: "stage.stream", within_s: 60 }],
    status: "xfail",
    reason:
      "the failure of an owner command reaches the command reply only: no observation, so she cannot mention it",
    flips_with:
      "stage: publish the outcome of stream start/stop as an observation (error or live), and said-vs-done; re-record the case and run `--trace`",
  });
}

// -- repeats and talking to herself --------------------------------------------------------------

{
  const lines = need(
    events(11660, 11790, (e) => e.kind === "utterance" && e.source === "mainline"),
    "death lines",
  );
  const t0 = lines[0].at;
  const anon = new Anon();
  const said = saidOf(lines, t0, anon);
  const heard = messages(11660, 11800)
    .filter((m) => !m.is_self)
    .map((m) => ({
      type: "heard",
      t: round((m.ts - t0) / 1e6),
      who: anon.who(m.author_id, m.author_name),
    }))
    .filter((h) => h.t >= 0 && h.t <= said.at(-1).t);
  const seen = new Map();
  const distinct = said.map((s) => {
    const n = (seen.get(s.text) ?? 0) + 1;
    seen.set(s.text, n);
    return n === 1
      ? s
      : {
          ...s,
          text: `${s.text.replace(/[!.,?]+$/u, "")}(${["", "", "又", "第三次"][n] ?? "再"}死了,別笑)`,
        };
  });
  fixtures.push({
    id: "repeat-death-quips",
    title: "the same quips after every death",
    category: "repeat",
    incident: {
      at: iso(t0),
      summary:
        "Within two minutes of dying in the game she said the same lines again (哼哼,這點程度還難不倒我啦 and others): 11 repeats in the evening, 4 of them here (v3 §18.1 重複率).",
      source: [`log_events seq ${lines[0].seq}-${lines.at(-1).seq} (mainline utterances)`],
    },
    harness: "trace",
    trace: [...said, ...heard].sort((a, b) => a.t - b.t),
    control: [...distinct, ...heard].sort((a, b) => a.t - b.t),
    checks: [
      { rule: "no_repeat_content", max: 1 },
      { rule: "min_said", min: 4 },
    ],
    status: "xfail",
    reason:
      "identical lines were spoken again within two minutes, so nothing suppressed them by content (cause not confirmed against the delivery ledger)",
    flips_with:
      "arbiter / delivery ledger: repeat suppression by content key on spoken lines; re-record the case and run `--trace`",
  });
}

function selfTalkFixture(spec) {
  const rows = need(messages(spec.lo - 1, spec.hi + 1), spec.id);
  const t0 = rows[0].ts;
  const anon = new Anon();
  const trace = rows.map((m) =>
    m.is_self
      ? {
          type: "said",
          t: round((m.ts - t0) / 1e6),
          channel: JSON.parse(m.context_key).kind === "voice" ? "voice" : "text",
          text: anon.text(m.text),
        }
      : { type: "heard", t: round((m.ts - t0) / 1e6), who: anon.who(m.author_id, m.author_name) },
  );
  const said = trace.filter((e) => e.type === "said");
  // A control: she speaks three lines, then waits for somebody to answer, and so on.
  const control = [];
  let run = 0;
  let heardAt = 0;
  for (const e of trace) {
    if (e.type === "heard") {
      control.push(e);
      run = 0;
      continue;
    }
    if (run >= 3) continue;
    control.push(e);
    run += 1;
    heardAt = e.t;
  }
  control.push({ type: "heard", t: heardAt + 5, who: "viewer-1" });
  fixtures.push({
    id: spec.id,
    title: spec.title,
    category: "repeat",
    incident: {
      at: iso(t0),
      summary: spec.summary,
      source: [`message_log seq ${spec.lo}-${spec.hi} (is_self rows)`],
    },
    harness: "trace",
    trace,
    control,
    checks: [
      { rule: "no_self_talk_run", max: 3 },
      { rule: "min_said", min: 3 },
    ],
    status: "xfail",
    reason:
      "a long run of lines with nobody answering was not stopped (cause not confirmed: no limit on unanswered runs was found in the log)",
    flips_with:
      "floor / arbiter: a budget for unanswered lines that her own events do not reset (v3 §7.2); re-record the case and run `--trace`",
  });
  void said;
}

selfTalkFixture({
  id: "self-talk-death-spiral-26",
  lo: 11350,
  hi: 11375,
  title: "26 lines in a row with nobody answering, in the game's death spiral",
  summary:
    "Between 02:16 and 02:20 she said 26 lines in a row (the longest run of the two days; target <= 3, v3 §18.1 自言自語比).",
});
selfTalkFixture({
  id: "self-talk-screen-switch-22",
  lo: 9177,
  hi: 9198,
  title: "22 lines in a row while waiting for the screen to switch",
  summary:
    "On 2026-11-07 about 13:49 she said 22 lines in a row about switching the stream scene, with nobody answering.",
});

/** Pretty JSON, but one trace event per line (a game session is hundreds of events). */
function render(f) {
  const eventLines = (list) => list.map((e) => `    ${JSON.stringify(e)}`).join(",\n");
  const body = Object.entries(f).map(([key, value]) => {
    const text =
      key === "trace" || key === "control"
        ? `[\n${eventLines(value)}\n  ]`
        : JSON.stringify(value, null, 2).replaceAll("\n", "\n  ");
    return `  ${JSON.stringify(key)}: ${text}`;
  });
  return `{\n${body.join(",\n")}\n}\n`;
}

// ---- write ------------------------------------------------------------------------------------

mkdirSync(outDir, { recursive: true });
for (const f of fixtures) {
  writeFileSync(join(outDir, `${f.id}.json`), render(f));
  process.stdout.write(`${f.id}  (${f.trace.length} events, ${f.harness}, ${f.status})\n`);
}
