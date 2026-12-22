// One person's cards change one at a time in this process.

import type { PersonId } from "@miyoria/types";

export class Turns {
  readonly #tails = new Map<PersonId, Promise<unknown>>();

  /** Runs `fn` after every earlier call of `person`'s. */
  async run<T>(person: PersonId, fn: () => Promise<T>): Promise<T> {
    const before = this.#tails.get(person) ?? Promise.resolve();
    const run = before.then(fn, fn);
    const tail = run.catch(() => undefined);
    this.#tails.set(person, tail);
    try {
      return await run;
    } finally {
      if (this.#tails.get(person) === tail) this.#tails.delete(person);
    }
  }
}
