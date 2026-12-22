// The profile's words for the texts of this package (docs/archive/design/v5-profiles.md): the coins' name
// (`[modules.economy] currency`) and how a text refers to her (`[character] pronoun`). Core
// provides both at boot; a bare registry (unit tests) reads the first character's.

import type { ServiceLookup } from "@miyoria/runtime/kernel";
import { CharacterKey, CurrencyKey, DEFAULT_CHARACTER, DEFAULT_CURRENCY } from "@miyoria/types";

/** The coins' name of the running profile (`魚幣` by default). */
export function coinName(services: ServiceLookup | undefined): string {
  return services?.get(CurrencyKey) ?? DEFAULT_CURRENCY;
}

/** How texts refer to her (`她` by default). */
export function pronounOf(services: ServiceLookup | undefined): string {
  return (services?.get(CharacterKey) ?? DEFAULT_CHARACTER).pronoun;
}
