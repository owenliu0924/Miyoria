// What is left of online karaoke (removed 2026-12; see docs/archive/karaoke.md): its tables on
// the store's database (`schema.ts`, `migrations.ts`), kept so an existing database still opens
// and migrates, and so what people left in them still shows on the data page, can be exported,
// is moved by a merge and goes when they ask to be forgotten. Nothing writes new rows.
//
// A person who asks to be forgotten loses their sessions, tracks, results, requests and room
// payouts; the songs and edited references stay (nobody's), with who asked for or saved them
// cleared. A merge moves them.

import {
  type CategoryData,
  type Db,
  type PersonHookResult,
  type PersonMerge,
  type StorePlugin,
  tablePart,
} from "@miyoria/store";
import type { PersonId } from "@miyoria/types";
import { and, eq, inArray, sql } from "drizzle-orm";
import { karaokeSchema } from "./migrations.js";
import {
  karaokeReferenceEdits,
  karaokeReferences,
  karaokeRequests,
  karaokeResults,
  karaokeRoomPayouts,
  karaokeRooms,
  karaokeSessions,
  karaokeSongs,
  karaokeTracks,
} from "./schema.js";

/** The karaoke tables' person hooks. */
export class KaraokeStore {
  readonly #db: Db;

  constructor(db: Db) {
    this.#db = db;
  }

  #write<T>(fn: () => T): T {
    this.#db.ensureOpen();
    return this.#db.tx(fn);
  }

  forgetPerson(ids: readonly PersonId[]): Record<string, number> {
    if (ids.length === 0) return {};
    const list = [...ids];
    return this.#write(() => {
      const o = this.#db.orm;
      const sessions = o
        .select({ id: karaokeSessions.id })
        .from(karaokeSessions)
        .where(inArray(karaokeSessions.person_id, list))
        .all()
        .map((s) => s.id);
      const tracks =
        sessions.length === 0
          ? 0
          : Number(
              o.delete(karaokeTracks).where(inArray(karaokeTracks.session_id, sessions)).run()
                .changes,
            );
      return {
        karaoke_tracks: tracks,
        karaoke_results: Number(
          o.delete(karaokeResults).where(inArray(karaokeResults.person_id, list)).run().changes,
        ),
        karaoke_sessions: Number(
          o.delete(karaokeSessions).where(inArray(karaokeSessions.person_id, list)).run().changes,
        ),
        karaoke_requests: Number(
          o.delete(karaokeRequests).where(inArray(karaokeRequests.person_id, list)).run().changes,
        ),
        karaoke_songs: Number(
          o
            .update(karaokeSongs)
            .set({ requested_by: null })
            .where(inArray(karaokeSongs.requested_by, list))
            .run().changes,
        ),
        // What was paid stays in the ledger; the room's own record of it goes with them.
        karaoke_room_payouts: Number(
          o.delete(karaokeRoomPayouts).where(inArray(karaokeRoomPayouts.person_id, list)).run()
            .changes,
        ),
        karaoke_rooms: Number(
          o
            .update(karaokeRooms)
            .set({ opener_person: null, opener_name: "" })
            .where(inArray(karaokeRooms.opener_person, list))
            .run().changes,
        ),
        // An edit stays (the song is nobody's); who made it goes.
        karaoke_references: Number(
          o
            .update(karaokeReferences)
            .set({ saved_person: null, saved_name: "" })
            .where(inArray(karaokeReferences.saved_person, list))
            .run().changes,
        ),
        karaoke_reference_edits: Number(
          o
            .update(karaokeReferenceEdits)
            .set({ person_id: null, name: "" })
            .where(inArray(karaokeReferenceEdits.person_id, list))
            .run().changes,
        ),
      };
    });
  }

  merge(keep: PersonId, absorb: PersonId): PersonHookResult {
    if (keep === absorb) return { counts: {} };
    return this.#write((): PersonHookResult => {
      const o = this.#db.orm;
      const moved = (n: { changes: number | bigint }) => Number(n.changes);
      return {
        counts: {
          karaoke_sessions: moved(
            o
              .update(karaokeSessions)
              .set({ person_id: keep })
              .where(eq(karaokeSessions.person_id, absorb))
              .run(),
          ),
          karaoke_results: moved(
            o
              .update(karaokeResults)
              .set({ person_id: keep })
              .where(eq(karaokeResults.person_id, absorb))
              .run(),
          ),
          karaoke_requests: moved(
            o
              .update(karaokeRequests)
              .set({ person_id: keep })
              .where(eq(karaokeRequests.person_id, absorb))
              .run(),
          ),
          karaoke_songs: moved(
            o
              .update(karaokeSongs)
              .set({ requested_by: keep })
              .where(eq(karaokeSongs.requested_by, absorb))
              .run(),
          ),
          karaoke_rooms: moved(
            o
              .update(karaokeRooms)
              .set({ opener_person: keep })
              .where(eq(karaokeRooms.opener_person, absorb))
              .run(),
          ),
          karaoke_references: moved(
            o
              .update(karaokeReferences)
              .set({ saved_person: keep })
              .where(eq(karaokeReferences.saved_person, absorb))
              .run(),
          ),
          karaoke_reference_edits: moved(
            o
              .update(karaokeReferenceEdits)
              .set({ person_id: keep })
              .where(eq(karaokeReferenceEdits.person_id, absorb))
              .run(),
          ),
          // Two rows of one round for one person cannot both stay (the key): the absorbed one's
          // go, the ledger keeps what was paid.
          karaoke_room_payouts: moved(
            o
              .update(karaokeRoomPayouts)
              .set({ person_id: keep })
              .where(
                and(
                  eq(karaokeRoomPayouts.person_id, absorb),
                  sql`NOT EXISTS (SELECT 1 FROM karaoke_room_payouts k WHERE k.person_id = ${keep} AND k.room_id = ${karaokeRoomPayouts.room_id} AND k.round = ${karaokeRoomPayouts.round} AND k.kind = ${karaokeRoomPayouts.kind})`,
                ),
              )
              .run(),
          ),
          karaoke_room_payouts_dropped: moved(
            o.delete(karaokeRoomPayouts).where(eq(karaokeRoomPayouts.person_id, absorb)).run(),
          ),
        },
      };
    });
  }
}

/** Where the karaoke tables sit in the data categories: what people did with her. */
const karaokeData: readonly CategoryData[] = [
  {
    category: "relationships",
    parts: [
      tablePart("karaoke_songs", "karaoke_songs", "node", "created_at", "created_at, id", {
        id: "text",
        source_key: "text",
        source: "text",
        title: "text",
        artist: "text",
        duration_ms: "num",
        status: "text",
        job: "text",
        worker_song: "text",
        error: "text",
        error_detail: "text",
        lyrics: "bool",
        lyrics_source: "text",
        notes: "num",
        video: "bool",
        requested_by: "text",
        created_at: "ts",
        ready_at: "ts",
        used_at: "ts",
      }),
      tablePart("karaoke_requests", "karaoke_requests", "node", "created_at", "created_at, id", {
        id: "text",
        person_id: "text",
        song_id: "text",
        created_at: "ts",
      }),
      tablePart("karaoke_sessions", "karaoke_sessions", "node", "started_at", "started_at, id", {
        id: "text",
        song_id: "text",
        person_id: "text",
        platform: "text",
        account_id: "text",
        name: "text",
        status: "text",
        started_at: "ts",
        expires_at: "ts",
        scored_at: "ts",
        shift: "num",
        room_id: "text",
      }),
      tablePart("karaoke_rooms", "karaoke_rooms", "node", "created_at", "created_at, id", {
        id: "text",
        code: "text",
        opener_person: "text",
        opener_platform: "text",
        opener_account: "text",
        opener_name: "text",
        state: "text",
        charge: "text",
        price: "num",
        sung: "bool",
        rounds: "num",
        refund: "text",
        close_reason: "text",
        created_at: "ts",
        closed_at: "ts",
      }),
      tablePart(
        "karaoke_room_rounds",
        "karaoke_room_rounds",
        "node",
        "started_at",
        "started_at, room_id, round",
        {
          room_id: "text",
          round: "num",
          song_id: "text",
          shift: "num",
          state: "text",
          started_at: "ts",
          settled_at: "ts",
          result: "text",
        },
      ),
      tablePart(
        "karaoke_room_payouts",
        "karaoke_room_payouts",
        "node",
        "created_at",
        "created_at, room_id, round, person_id, kind",
        {
          room_id: "text",
          round: "num",
          person_id: "text",
          kind: "text",
          platform: "text",
          account_id: "text",
          amount: "num",
          state: "text",
          paid: "num",
          created_at: "ts",
          paid_at: "ts",
        },
      ),
      tablePart(
        "karaoke_references",
        "karaoke_references",
        "node",
        "saved_at",
        "saved_at, song_id",
        {
          song_id: "text",
          reference: "text",
          pitch_shift: "num",
          revision: "num",
          base_hash: "text",
          worker_hash: "text",
          saved_person: "text",
          saved_name: "text",
          saved_at: "ts",
        },
      ),
      tablePart("karaoke_reference_edits", "karaoke_reference_edits", "node", "at", "at, id", {
        id: "text",
        song_id: "text",
        action: "text",
        revision: "num",
        lines: "num",
        notes: "num",
        pitch_shift: "num",
        person_id: "text",
        name: "text",
        at: "ts",
      }),
      tablePart(
        "karaoke_tracks",
        "karaoke_tracks",
        "node",
        "submitted_at",
        "submitted_at, session_id",
        {
          session_id: "text",
          hz: "num",
          frames: "text",
          latency_ms: "num",
          calibrated: "bool",
          browser: "text",
          submitted_at: "ts",
          purge_at: "ts",
          voice_frames: "text",
        },
      ),
      tablePart(
        "karaoke_results",
        "karaoke_results",
        "node",
        "created_at",
        "created_at, session_id",
        {
          session_id: "text",
          song_id: "text",
          person_id: "text",
          total: "num",
          pitch: "num",
          stability: "num",
          rhythm: "num",
          expression: "num",
          unranked: "bool",
          reasons: "text",
          detail: "text",
          client_total: "num",
          best_before: "num",
          comment_state: "text",
          comment: "text",
          channel: "text",
          noted_at: "ts",
          comment_at: "ts",
          created_at: "ts",
          source: "text",
          voice_state: "text",
          estimate_total: "num",
          checks: "text",
        },
      ),
    ],
  },
];

/** The `karaoke` plugin's tables and code (`StorePlugin`). */
export const karaokeTables: StorePlugin<KaraokeStore> = {
  schema: karaokeSchema,
  open: ({ db }) => new KaraokeStore(db),
  data: karaokeData,
  forgetPerson: (opened, request) => ({ counts: opened.forgetPerson(request.ids) }),
  mergePerson: (opened, { keep, absorb }: PersonMerge) => opened.merge(keep, absorb),
};
