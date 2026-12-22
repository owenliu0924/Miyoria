// What she hears of the cards (docs/archive/design/v5-play.md §2, §6.1): a card worth a word reaches
// her as a note she may react to (an `Observation` on the event log, not silent, in her working
// context). Only these are worth one: a milestone card (she gave it for a tier they reached), a
// series completed, and a picture card of four stars or more. Each is one short line, with nothing
// in it that is not public (the relationship and her words are not repeated; a milestone's tier is
// hers to know; a title is named only when it is public, and a new title is private). Every line
// names whose card it is, and a card they drew says it is theirs, not hers: 「抽到」 alone read to
// her as her own draw and she told a channel 「我抽到了」. An ordinary card is not told: she would
// hear of every purchase otherwise. A keepsake is not told either: it is no news to her, and nobody
// is sent anything for it (P5).

import type { PictureCopy } from "./picture-store.js";
import { type IssuedCard, milestoneTier } from "./store.js";

/** The lines a relationship card is worth; empty for one that is no news. */
export function cardNotes(issued: IssuedCard): string[] {
  const { card } = issued;
  if (card.kind === "keepsake") return [];
  const who = card.face.call_name ?? card.face.name;
  const lines: string[] = [];
  const tier = milestoneTier(card);
  if (tier !== null) {
    lines.push(`你和 ${who} 的關係到了「${tier.label}」,你給了他一張里程碑卡。`);
  }
  // A title is theirs alone until they make it public: the note does not name a private one, so
  // she cannot say it in a channel.
  for (const t of issued.titles) {
    lines.push(
      t.public
        ? `${who} 集滿了一個系列,拿到稱號「${t.title}」。`
        : `${who} 集滿了一個系列,拿到一個稱號。`,
    );
  }
  return lines;
}

/** The line a picture card `who` drew is worth; `null` for three stars. */
export function pictureNote(copy: PictureCopy, who: string): string | null {
  if (copy.stars === 3) return null;
  return copy.picture === null
    ? `${who} 自己抽卡,抽到五星(是 ${who} 的卡,不是你抽的)。你正要畫一張只給 ${who} 的圖,還沒畫好。`
    : `${who} 自己抽卡,抽到四星的「${copy.picture.title}」(是 ${who} 的卡,不是你抽的)。`;
}
