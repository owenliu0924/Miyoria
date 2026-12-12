// The karaoke tables after the feature was removed: an existing database's rows are still moved by
// a merge and go when their person asks to be forgotten; the songs stay, nobody's.

import { openTestDb, type TestDb } from "@miyoria/store/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { karaokeSchema } from "../src/migrations.js";
import { type KaraokeStore, karaokeTables } from "../src/store.js";

let raw: TestDb;
let store: KaraokeStore;

/** One song asked for by `person`, sung once by them: a request, a session, a track, a result. */
function sung(person: string, n: number): void {
  const at = 1_800_000_000_000_000 + n;
  raw.db.run(
    `INSERT INTO karaoke_songs (id, source_key, source, status, requested_by, created_at)
     VALUES ($id, $key, 'query', 'ready', $person, $at)`,
    { id: `s${n}`, key: `query:${n}`, person, at },
  );
  raw.db.run(
    `INSERT INTO karaoke_requests (id, person_id, song_id, created_at) VALUES ($id, $person, $song, $at)`,
    { id: `r${n}`, person, song: `s${n}`, at },
  );
  raw.db.run(
    `INSERT INTO karaoke_sessions (id, song_id, person_id, platform, account_id, name, status, started_at, expires_at)
     VALUES ($id, $song, $person, 'discord', $person, $person, 'scored', $at, $at)`,
    { id: `k${n}`, song: `s${n}`, person, at },
  );
  raw.db.run(
    `INSERT INTO karaoke_tracks (session_id, hz, frames, latency_ms, calibrated, submitted_at, purge_at)
     VALUES ($id, 50, '', 0, 1, $at, $at)`,
    { id: `k${n}`, at },
  );
  raw.db.run(
    `INSERT INTO karaoke_results (session_id, song_id, person_id, total, pitch, stability, rhythm, expression, detail, comment_state, created_at)
     VALUES ($id, $song, $person, 80, 50, 12, 12, 6, '{}', 'none', $at)`,
    { id: `k${n}`, song: `s${n}`, person, at },
  );
}

const count = (table: string, where = "1"): number =>
  Number(raw.db.get(`SELECT count(*) AS n FROM ${table} WHERE ${where}`)?.n);

beforeEach(() => {
  raw = openTestDb({ identity: true, plugins: [karaokeSchema] });
  store = karaokeTables.open({ db: raw.db, events: raw.events } as never);
});

afterEach(() => raw.close());

describe("the karaoke tables that stay", () => {
  it("forgets a person's singing and keeps the songs, nobody's", () => {
    sung("p-alice", 1);
    sung("p-bob", 2);
    expect(store.forgetPerson(["p-alice"])).toMatchObject({
      karaoke_tracks: 1,
      karaoke_results: 1,
      karaoke_sessions: 1,
      karaoke_requests: 1,
      karaoke_songs: 1,
    });
    expect(count("karaoke_sessions")).toBe(1);
    expect(count("karaoke_songs")).toBe(2);
    expect(count("karaoke_songs", "requested_by IS NULL")).toBe(1);
    expect(store.forgetPerson([])).toEqual({});
  });

  it("a merge moves the absorbed person's rows", () => {
    sung("p-bob", 1);
    expect(store.merge("p-alice", "p-bob").counts).toMatchObject({
      karaoke_sessions: 1,
      karaoke_results: 1,
      karaoke_requests: 1,
      karaoke_songs: 1,
    });
    expect(count("karaoke_results", "person_id = 'p-alice'")).toBe(1);
    expect(store.merge("p-alice", "p-alice")).toEqual({ counts: {} });
  });

  it("still lists its tables for the data page", () => {
    const tables = (karaokeTables.data ?? []).flatMap((c) => c.parts.map((p) => p.id));
    expect(tables).toContain("karaoke_results");
    expect(tables).toContain("karaoke_sessions");
  });
});
