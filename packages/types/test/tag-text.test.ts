import { describe, expect, it } from "vitest";
import { isOnlyTags } from "../src/index.js";

describe("isOnlyTags", () => {
  it("a line of nothing but tags", () => {
    for (const text of [
      "<某某/>",
      "<x></x>",
      "<沉默/>\n<感受>\n</感受>",
      "< 嗯 />",
      "<思考>",
      "  <a/> <b/>  ",
    ]) {
      expect(isOnlyTags(text), text).toBe(true);
    }
  });

  it("words, Discord markup and links are not", () => {
    for (const text of [
      "",
      "好啦 <某某/>",
      "<x>好</x>",
      "<某某/>。",
      "<3",
      "<_<",
      "a < b",
      "<@123456789>",
      "<#987654321>",
      "<:miyo_smug:112233>",
      "<a:dance:445566>",
      "<t:1794350884:R>",
      "</help:123456789>",
      "<id:customize>",
      "<https://example.com>",
      "<某某/> <@123456789>",
    ]) {
      expect(isOnlyTags(text), text).toBe(false);
    }
  });
});
