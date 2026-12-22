// What viewers queue (docs/archive/design/v5-contracts.md §3, K12a): the request queue's activations, votes
// and snapshots. Each type is the bus topic it is published on, and its payload is that event's
// data. (The game director's sessions, goals, skills, decision traces and mood nudges and the game
// account links went with the games in 2026-12: docs/archive/games.md.)
//
// Tiers (v5-data §2.5): kept 90 days (`short`), except the queue's snapshot, which is sent on every
// change and mirrors state the queue keeps itself (`ambient`). They belong to a place or a person
// and have no default scope.

import { z } from "zod";
import { AccountRefSchema, ContextKeySchema, TimestampSchema } from "../../wire/src/index.js";
import { defineEvent } from "./registry.js";

export const QueueItemStateSchema = z
  .enum(["pending", "active", "done", "skipped", "removed"])
  .meta({ id: "EventsQueueItemState" });

/** A request in the queue as overlays and consumers see it (the voters are left out). */
export const QueueItemSchema = z
  .object({
    id: z.number(),
    requester: AccountRefSchema,
    requester_name: z.string(),
    /** Free-form, e.g. `song`, `chat`. */
    kind: z.string(),
    text: z.string(),
    /** Where the request was made, for replying later. */
    context: ContextKeySchema.nullable(),
    created_at: TimestampSchema,
    /** Moderator-set; higher goes first, ahead of fairness. */
    priority: z.number(),
    votes: z.number(),
    state: QueueItemStateSchema,
    /** 1-based place among pending items; `null` when it has none (an activated item). */
    position: z.number().nullable(),
  })
  .meta({ id: "EventsQueueItem" });
export type QueueItemData = z.output<typeof QueueItemSchema>;

/** A vote ended: `queue.vote_result`. */
export const QueueVoteResultSchema = z
  .object({
    options: z.array(z.string()),
    /** Ballots per option. */
    tallies: z.array(z.number()),
    /** Index of the winning option; `null` without ballots. */
    winner: z.number().nullable(),
    winner_option: z.string().nullable(),
    total: z.number(),
    ended_at: TimestampSchema,
  })
  .meta({ id: "EventsQueueVoteResult" });
export type QueueVoteResultData = z.output<typeof QueueVoteResultSchema>;

/**
 * One Space's queue as it stands, on every change: `queue.changed`. `vote` only while one runs.
 * The envelope's `space_id` names the Space (`null` on a Core without places, one queue).
 */
export const QueueChangedSchema = z
  .object({
    items: z.array(QueueItemSchema),
    paused: z.boolean(),
    vote: z
      .object({
        options: z.array(z.string()),
        tallies: z.array(z.number()),
        total: z.number(),
        started_at: TimestampSchema,
        ends_at: TimestampSchema,
      })
      .optional(),
  })
  .meta({ id: "EventsQueueChanged" });
export type QueueChangedData = z.output<typeof QueueChangedSchema>;

export const QueueItemActivated = defineEvent({
  type: "queue.item_activated",
  v: 1,
  data: QueueItemSchema,
  tier: "short",
});

export const QueueVoteResult = defineEvent({
  type: "queue.vote_result",
  v: 1,
  data: QueueVoteResultSchema,
  tier: "short",
});

export const QueueChanged = defineEvent({
  type: "queue.changed",
  v: 1,
  data: QueueChangedSchema,
  tier: "ambient",
});

/** Every queue type. */
export const PLAY_EVENTS = [QueueItemActivated, QueueVoteResult, QueueChanged] as const;
