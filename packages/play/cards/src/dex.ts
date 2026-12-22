// The dex (圖鑑, docs/archive/design/cards.md §7.2, v5-play.md §2): what a person has collected is parts,
// not cards. A series is complete when they have every part of it a bought card can give (enabled,
// not blank, not drop-only); completing it earns its title, once, kept even if the series later
// grows. One page per person, theirs alone by default, never ranked against anyone.

import { type Part, SERIES } from "./catalogue.js";

/** The parts of a series that count toward completing it. */
export function seriesParts(catalogue: readonly Part[], series: string): Part[] {
  return catalogue.filter((p) => p.series === series && p.enabled && !p.blank && !p.drop_only);
}

/** How far a person is with one series. */
export interface SeriesProgress {
  id: string;
  name: string;
  title: string;
  /** Parts of it they have. */
  owned: number;
  /** Parts it has. */
  total: number;
  complete: boolean;
}

/** Every series of the catalogue (one with no parts left out) and how far `owned` is with it. */
export function seriesProgress(
  catalogue: readonly Part[],
  owned: ReadonlySet<string>,
): SeriesProgress[] {
  const out: SeriesProgress[] = [];
  for (const s of SERIES) {
    const parts = seriesParts(catalogue, s.id);
    if (parts.length === 0) continue;
    const have = parts.filter((p) => owned.has(p.id)).length;
    out.push({
      id: s.id,
      name: s.name,
      title: s.title,
      owned: have,
      total: parts.length,
      complete: have === parts.length,
    });
  }
  return out;
}

/** The series `owned` completes that `before` did not. */
export function completedBy(
  catalogue: readonly Part[],
  before: ReadonlySet<string>,
  owned: ReadonlySet<string>,
): SeriesProgress[] {
  const was = new Set(
    seriesProgress(catalogue, before)
      .filter((s) => s.complete)
      .map((s) => s.id),
  );
  return seriesProgress(catalogue, owned).filter((s) => s.complete && !was.has(s.id));
}
