// The card on which she offers someone a picture of this moment, in their DM, and what becomes of
// it. A neutral card of the system, not her voice: her own words are the message it answers.

import { type CommandReply, cardReply, componentId, MOMENT_ROUTES } from "@miyoria/commands";

export interface CardWords {
  /** Her pronoun. */
  her: string;
  /** The coins' name. */
  coin: string;
}

/** A Discord timestamp the reader sees in their own time (「3 分鐘內」). */
const until = (ms: number) => `<t:${Math.floor(ms / 1000)}:R>`;

const title = (w: CardWords) => `${w.her}想把這一刻畫下來`;

export function offerCard(id: string, price: number, expires: number, w: CardWords): CommandReply {
  return cardReply(
    [
      { type: "muted", text: `這張只會有你有。${until(expires)}結束` },
      {
        type: "buttons",
        buttons: [
          {
            id: componentId(MOMENT_ROUTES.draw, id),
            label: `畫下來 · ${price} ${w.coin}`,
            style: "primary",
          },
          { id: componentId(MOMENT_ROUTES.no, id), label: "不用", style: "secondary" },
        ],
      },
    ],
    { accent: "neutral", title: title(w) },
  );
}

/** What the card says once it is not waiting for a press any more. */
export type CardEnd = "drawing" | "ready" | "refunded" | "expired" | "declined";

export function endedCard(end: CardEnd, w: CardWords): CommandReply {
  const text: Record<CardEnd, string> = {
    drawing: `${w.her}正在畫,要幾分鐘`,
    ready: "畫好了",
    refunded: `這張沒畫成,${w.coin}退給你了`,
    expired: "時間過了,沒有扣錢",
    declined: "這次不畫",
  };
  return cardReply([{ type: "text", text: text[end] }], { accent: "neutral", title: title(w) });
}

export interface FinishedPicture {
  title: string;
  data: Uint8Array;
  contentType: string;
}

/** The finished picture; `gallery`: where all of theirs are, when the site has an address. */
export function pictureCard(picture: FinishedPicture, gallery: string | null): CommandReply {
  const name = `picture.${/^image\/(\w+)$/.exec(picture.contentType)?.[1] ?? "png"}`;
  return cardReply(
    [
      { type: "image", name },
      ...(gallery === null
        ? []
        : [{ type: "buttons" as const, buttons: [{ id: "", label: "我的卡片", url: gallery }] }]),
    ],
    {
      accent: "neutral",
      title: picture.title,
      files: [{ name, data: picture.data, contentType: picture.contentType }],
    },
  );
}
