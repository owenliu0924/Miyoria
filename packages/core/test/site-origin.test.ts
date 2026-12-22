// The site's address for the links in Discord replies, from what the config already has.

import { describe, expect, it } from "vitest";
import { siteOrigin } from "../src/modules.js";

type SiteConfig = Parameters<typeof siteOrigin>[0];

const origin = (api: unknown) =>
  siteOrigin({ module: () => ({ config: api }) } as unknown as SiteConfig);

describe("siteOrigin", () => {
  it("is the files' site, else where the Discord login comes back to", () => {
    const redirect_uri = "https://miyo.example/api/auth/callback";
    expect(origin({ discord_oauth: { redirect_uri } })).toBe("https://miyo.example");
    expect(origin({ files: { site: "https://a.example/" }, discord_oauth: { redirect_uri } })).toBe(
      "https://a.example",
    );
  });

  it("is null without one, or when it is this machine's own", () => {
    expect(origin(null)).toBeNull();
    expect(origin({ files: { site: "not a url" } })).toBeNull();
    for (const host of ["localhost:8080", "127.0.0.1:8080", "[::1]:8080"]) {
      expect(origin({ files: { site: `http://${host}` } })).toBeNull();
    }
  });
});
