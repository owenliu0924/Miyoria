// Where her room's ← leads.

import { describe, expect, it } from "vitest";
import { roomBack } from "./path";

const ORIGIN = "https://her.test";

describe("the way back from her room", () => {
  it("is the page the link was on, as the history entry noted it", () => {
    expect(roomBack({ cameFrom: "/me/cards" }, "", ORIGIN)).toBe("/me/cards");
    // The admin panel's own front page.
    expect(roomBack({ cameFrom: "/" }, "", ORIGIN)).toBe("/");
    // The note is newer than the browser's referrer, which is from when the page loaded.
    expect(roomBack({ cameFrom: "/watch" }, `${ORIGIN}/me`, ORIGIN)).toBe("/watch");
  });

  it("is the page the browser came from after a load, on this site only", () => {
    expect(roomBack(undefined, `${ORIGIN}/me/wallet?space=A`, ORIGIN)).toBe("/me/wallet?space=A");
    expect(roomBack(undefined, "https://elsewhere.test/me/cards", ORIGIN)).toBe("/me");
    expect(roomBack(undefined, "not an address", ORIGIN)).toBe("/me");
  });

  it("is their own page when there is none, and never her room or the login", () => {
    for (const from of ["", `${ORIGIN}/`, `${ORIGIN}/her`, `${ORIGIN}/login`, `${ORIGIN}/api/auth/oauth/callback`]) {
      expect(roomBack(null, from, ORIGIN), from).toBe("/me");
    }
    expect(roomBack({ cameFrom: "//elsewhere.test" }, "", ORIGIN)).toBe("/me");
    expect(roomBack({ cameFrom: "/her" }, "", ORIGIN)).toBe("/me");
  });
});
