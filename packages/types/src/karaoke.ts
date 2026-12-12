// What is left of online karaoke (removed; docs/archive/karaoke.md): the ledger reasons its rooms
// posted, so statements still name old rows and the economy's health table still sorts them.

/** The ledger reasons of the karaoke rooms there were (statements and the health table read them). */
export const KARAOKE_REASONS = {
  /** Opening a room: burned. */
  room: "karaoke_room",
  /** The opening given back (no round of the room was sung through). */
  roomRefund: "karaoke_room_refund",
  /** The winner of a round. */
  prize: "karaoke_prize",
  /** Singing a round through. */
  finish: "karaoke_finish",
} as const;
