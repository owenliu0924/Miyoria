// The way in from elsewhere: one line that says where she is. Nothing without the journey.

import { journeyLine } from "./journey";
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
