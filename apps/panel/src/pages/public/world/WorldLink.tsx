// The ways in from elsewhere, which say where she is. Nothing without the journey.

import { Snowflake } from "lucide-react";
import { isOut, journeyLine, whereLine } from "./journey";
import { WORLD_PAGE } from "./path";
import { useJourney, useNow } from "./use-journey";

export function WorldLink() {
  const j = useJourney().data;
  const now = useNow(30_000);
  if (!j) return null;
  return (
    <a
      href={WORLD_PAGE}
      className="underline decoration-line-strong underline-offset-4 outline-none hover:decoration-primary focus-visible:ring-2 focus-visible:ring-ring"
    >
      {journeyLine(j, now)}
    </a>
  );
}

/** The button in her room's header: there all the time, with how far she is while she is out. */
export function WorldButton() {
  const j = useJourney().data;
  const now = useNow(30_000);
  if (!j) return null;
  return (
    <a className="hr-world" href={WORLD_PAGE}>
      <Snowflake className="hr-i" aria-hidden="true" />
      {isOut(j) ? whereLine(j, now) : "雪原"}
    </a>
  );
}
