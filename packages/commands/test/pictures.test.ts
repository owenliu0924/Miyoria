// Picture messages in replies (docs/archive/design/v5-play.md §11.5): `pictureParts`.

import type { PictureFile } from "@miyoria/types";
import { describe, expect, it } from "vitest";
import { cardText, pictureParts } from "../src/index.js";

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
const file = (kind: string): PictureFile => ({
  name: `miyoria-${kind}.png`,
  data: PNG,
  contentType: "image/png",
  alt: `${kind} 的一行摘要`,
  artifact_id: null,
});

describe("pictureParts", () => {
  it("is the image block with its alt and the file, or nothing", () => {
    expect(pictureParts(file("wallet"))).toEqual({
      blocks: [{ type: "image", name: "miyoria-wallet.png", alt: "wallet 的一行摘要" }],
      files: [{ name: "miyoria-wallet.png", data: PNG, contentType: "image/png" }],
    });
    expect(pictureParts(null)).toEqual({ blocks: [], files: [] });
    // A picture adds nothing to the text a text platform reads.
    const blocks = pictureParts(file("x")).blocks;
    expect(cardText({ accent: "neutral", title: null, blocks })).toBe("");
  });
});
