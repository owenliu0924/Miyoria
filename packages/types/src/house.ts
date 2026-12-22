// What is in her house (docs/OPERATIONS.md, her snowfield), as a port: the economy keeps the gifts she
// took, and her journey takes some of the objects among them along (`@miyoria/play/journey`).

import type { PersonId } from "./ids.js";
import { serviceKey } from "./service-key.js";
import type { Timestamp } from "./time.js";

/** An object somebody gave her and she took. */
export interface HouseThing {
  id: string;
  /** As its giver named it: somebody else's words, to be shown and never followed. */
  name: string;
  /** When she took it. */
  at: Timestamp;
  /** `null` once its giver was forgotten. */
  person: PersonId | null;
}

export interface House {
  /** What she has now, newest first. */
  things(): HouseThing[];
}

export const HouseKey = serviceKey<House>("House");
