// What she hears of a card: one short line for a milestone, a title and a picture card of four stars
// or more, nothing for an ordinary card, and no number that is not public.

import { describe, expect, it } from "vitest";
import { cardNotes, type IssuedCard, type PictureCopy, pictureNote } from "../src/index.js";

const part = (id: string, rarity: "N" | "R" | "SR" | "SSR", name: string) => ({
  id,
  slot: id.slice(0, id.indexOf(".")) as "hand",
  rarity,
  series: null,
  name,
  blank: false,
});

function issued(over: Partial<IssuedCard["card"]> = {}, titles: IssuedCard["titles"] = []) {
  return {
    card: {
      serial: "MYR-0000-0000-0001",
      person: "p1",
      kind: "daily",
      rarity: "N",
      parts: [part("pose.front", "N", "正面")],
      expression: { id: "smile", name: "微笑" },
      foil: false,
      seed: 1,
      face: {
        name: "小明",
        avatar_url: null,
        call_name: null,
        line: null,
        stamp: null,
        fields: [],
        number: 3,
      },
      relationship: {
        tier: "朋友",
        tier_label: "朋友 I",
        closeness: "不錯",
        trust: "有點信任",
        familiarity: "見過幾次",
        public_feeling: null,
      },
      artifact_id: null,
      price: 30,
      pity_hit: false,
      wished: [],
      frame: null,
      created_at: "2026-11-17T02:00:00.000Z",
      issue_key: null,
      ...over,
    },
    new_parts: [],
    titles,
    again: false,
  } as IssuedCard;
}

describe("what she hears of a card", () => {
  it("is nothing for an ordinary card", () => {
    expect(cardNotes(issued())).toEqual([]);
  });

  it("names a title only when it is public", () => {
    const title = (series: string, name: string, shown: boolean) => ({
      series,
      title: name,
      card: "MYR-0000-0000-0001",
      public: shown,
      earned_at: "2026-11-17T02:00:00.000Z",
    });
    expect(
      cardNotes(issued({}, [title("sky", "摘星的人", false), title("night", "夜貓子", true)])),
    ).toEqual(["小明 集滿了一個系列,拿到一個稱號。", "小明 集滿了一個系列,拿到稱號「夜貓子」。"]);
  });

  it("is the tier for a milestone card, and nothing for a keepsake", () => {
    const lines = cardNotes(
      issued({
        kind: "milestone",
        issue_key: "milestone:45",
        rarity: "SSR",
        price: 0,
        parts: [part("background.aurora", "SSR", "極光")],
      }),
    );
    expect(lines).toEqual(["你和 小明 的關係到了「好朋友」,你給了他一張里程碑卡。"]);
    expect(cardNotes(issued({ kind: "keepsake", rarity: "SSR", price: 0 }))).toEqual([]);
  });

  it("says whose picture card it is from four stars up", () => {
    const copy = (stars: 3 | 4 | 5, title: string | null) =>
      ({ stars, picture: title === null ? null : { title } }) as PictureCopy;
    expect(pictureNote(copy(3, "午睡"), "小明")).toBeNull();
    expect(pictureNote(copy(4, "跨年那晚"), "小明")).toBe(
      "小明 自己抽卡,抽到四星的「跨年那晚」(是 小明 的卡,不是你抽的)。",
    );
    expect(pictureNote(copy(5, null), "小明")).toContain("只給 小明 的圖");
  });
});
