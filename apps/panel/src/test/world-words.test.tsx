// A profile with other words (docs/design/v5-profiles.md): the page carries the Core's tag with
// another coin name, pronoun, persona and the plain landing, and the converted
// pages draw those words and never the first character's. The tag is set before any module reads
// it, as a served page would have it.

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  const world = { currency: "貝殼", pronoun: "他", persona: "Kuro", landing: "plain" };
  document.head.insertAdjacentHTML(
    "beforeend",
    `<meta property="og:site_name" content="Kuro" /><meta name="miyoria:world" content="${JSON.stringify(world).replace(/"/g, "&quot;")}" />`,
  );
});

import { LandingFirst } from "@/app/LandingFirst";
import { HER_NAME } from "@/components/live-state";
import { WORLD } from "@/lib/world";
import { WalletSection } from "@/pages/character/PersonSheet";
import { STATE, stateLabel } from "@/pages/public/status";
import { mockFetch, renderPage } from "./render";

const OLD = /魚幣/;

afterEach(() => vi.unstubAllGlobals());

/** Everything the page shows, the text and the names of things. */
function shown(): string {
  const labels = [...document.body.querySelectorAll("[aria-label],[title],[placeholder]")].map((e) =>
    ["aria-label", "title", "placeholder"].map((a) => e.getAttribute(a) ?? "").join(" "),
  );
  return [document.body.textContent ?? "", ...labels].join("\n");
}

function walletCore() {
  mockFetch((_method, url) => {
    const path = url.pathname;
    if (path === "/api/people/P1/wallet") return { body: { balance: 120, ledger: [{ ts: "2026-11-08T04:00:00Z", delta: 50, label: "管理員調整:活動" }] } };
    return undefined;
  });
}

describe("a profile with other words", () => {
  it("reads them from the page the Core served", () => {
    expect(WORLD).toEqual({ currency: "貝殼", pronoun: "他", persona: "Kuro", landing: "plain" });
    expect(HER_NAME).toBe("Kuro");
    expect(STATE.idle.label).toBe("他現在閒著");
    expect(stateLabel({ state: "playing", game: "minecraft" } as never)).toBe("他在玩 Minecraft");
  });

  it("names the coins on a person's wallet", async () => {
    walletCore();
    renderPage(<WalletSection personId="P1" name="阿哲" />);
    expect(await screen.findByText("120")).toBeInTheDocument();
    expect(screen.getAllByText("貝殼").length).toBeGreaterThan(0);
    expect(shown()).not.toMatch(OLD);
  });

  it("shows the plain front page with his name instead of the first character's", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        const path = new URL(String(input), "http://panel.test").pathname;
        const body = path === "/api/auth/methods" ? { token: true, discord: false } : { error: "missing or invalid bearer token" };
        return new Response(JSON.stringify(body), { status: path === "/api/auth/methods" ? 200 : 401, headers: { "content-type": "application/json" } });
      }),
    );
    render(<LandingFirst onHandOff={() => {}} />);
    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent("Kuro");
    expect(screen.getByText("Kuro 是住在 Discord 和直播裡的 AI VTuber。")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "看他直播" })).toBeInTheDocument();
    expect(shown()).not.toMatch(/Miyoria|鯨魚|女僕/);
  });
});

/** The panel's own sources, comments aside: no page spells the first character's words itself. */
describe("the panel's sources", () => {
  const root = join(__dirname, "..");
  // The first character's own landing page and art.
  const left = [/^pages[\\/]public[\\/]landing[\\/]Landing\.tsx$/, /^lib[\\/]world\.ts$/, /\.test\.tsx?$/, /^test[\\/]/];
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = join(dir, f);
      return statSync(p).isDirectory() ? files(p) : /\.tsx?$/.test(f) ? [p] : [];
    });

  it("spell no coin name outside a comment", () => {
    const found: string[] = [];
    for (const file of files(root)) {
      const rel = relative(root, file);
      if (left.some((r) => r.test(rel))) continue;
      readFileSync(file, "utf8")
        .split("\n")
        .forEach((text, i) => {
          const t = text.trim();
          if (t.startsWith("//") || t.startsWith("*") || t.startsWith("/*")) return;
          if (OLD.test(t)) found.push(`${rel}:${i + 1}: ${t}`);
        });
    }
    expect(found).toEqual([]);
  });
});
