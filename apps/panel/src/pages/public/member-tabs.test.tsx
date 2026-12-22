// The member area in tabs: which tab holds which block (every block that was on the old single
// page, each in exactly one tab), the addresses (each tab its own, old links landing on the right
// one), that only the open tab asks the Core and the push stream for anything, the keyboard, and
// the one place the server is chosen.

import { createMemoryHistory } from "@tanstack/react-router";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/app/App";
import { createAppRouter } from "@/app/router";
import { WORLD } from "@/lib/world";
import { DEMO_LIVE_HELLO, type DemoOptions, memberDemoAnswer } from "./member-demo/fixtures";
import { isOwnPath, MEMBER_TABS, memberTabIn, memberTabPath, type SectionKey, tabSections } from "./member-tabs";
import { SECTIONS } from "./PublicSite";

/**
 * Every block the member page has had, by its region name today. A new block goes into `SECTIONS`
 * and a tab; this list only guards that none of these was dropped.
 */
const BLOCKS = [
  "她眼中的你",
  "簽到",
  "餵她",
  "今天的任務",
  "她的懸賞",
  "現在",
  "你和她說的話",
  "她這兩週",
  "一起的回憶",
  "抽卡",
  "收藏",
  "卡框",
  "她發給你的卡",
  "現場",
  "直播醒目留言",
  "送她禮物",
  "她收到的東西",
  "點歌",
  "你點的歌",
  "歌單",
  "她做給我的",
  "餘額",
  "怎麼賺",
  "最近",
  "轉給朋友",
  "樂透",
  "贊助排行榜",
];

const placed = MEMBER_TABS.flatMap((t) => tabSections(t).map((key) => ({ tab: t.id, key })));
const labelOf = (key: SectionKey) => SECTIONS[key].label;

describe("which tab holds what", () => {
  it("places every block in exactly one tab", () => {
    const keys = Object.keys(SECTIONS) as SectionKey[];
    for (const key of keys) expect(placed.filter((p) => p.key === key), key).toHaveLength(1);
    expect(placed).toHaveLength(keys.length);
  });

  it("keeps every block, each in one tab", () => {
    const labels = placed.map((p) => labelOf(p.key));
    for (const name of BLOCKS) expect(labels.filter((l) => l === name), name).toHaveLength(1);
    expect(new Set(labels).size).toBe(labels.length);
  });

  it("has four tabs, today's first, with what there is to do today in the approved order", () => {
    expect(MEMBER_TABS.map((t) => t.label)).toEqual(["今天", "卡片", "和她玩", WORLD.currency]);
    expect(MEMBER_TABS[0] && tabSections(MEMBER_TABS[0])).toEqual([
      "profile",
      "checkin",
      "feed",
      "quests",
      "bounties",
      "now",
      "activity",
      "herDays",
      "memories",
    ]);
  });
});

describe("the addresses", () => {
  it("gives each tab its own, under /me", () => {
    expect(memberTabPath("overview")).toBe("/me");
    expect(memberTabPath("cards")).toBe("/me/cards");
    for (const t of MEMBER_TABS) expect(memberTabIn(memberTabPath(t.id))).toBe(t.id);
  });

  it("reads the old ones as the overview, and a tab that is not there as nothing", () => {
    expect(memberTabIn("/")).toBe("overview");
    expect(memberTabIn("/me")).toBe("overview");
    expect(memberTabIn("/me/")).toBe("overview");
    expect(memberTabIn("/me?github=linked")).toBe("overview");
    expect(memberTabIn("/me/wallet?x=1")).toBe("wallet");
    expect(memberTabIn("/me/wallet/")).toBe("wallet");
    expect(memberTabIn("/me/nope")).toBeNull();
    expect(memberTabIn("/me/overview")).toBeNull();
    // 遊戲 is gone; its bounties are on the overview.
    expect(memberTabIn("/me/play")).toBeNull();
  });

  it("keeps an address deeper under a tab on that tab", () => {
    expect(memberTabIn("/me/cards/gallery")).toBe("cards");
    expect(memberTabIn("/me/cards/gallery/12?x=1")).toBe("cards");
    expect(memberTabIn("/me/cardsgallery")).toBeNull();
    expect(memberTabIn("/me/nope/cards")).toBeNull();
  });

  it("knows its own page from the admin panel's", () => {
    for (const p of ["/me", "/me?github=taken", "/me/cards", "/me/cards/gallery?x"]) expect(isOwnPath(p)).toBe(true);
    for (const p of ["/", "/meow", "/system", "/her"]) expect(isOwnPath(p)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// the app, logged in as a member, over the made-up Core of the dev demo

/** The member stream, held open and quiet: a test reads what it was asked for. */
function streamResponse(signal: AbortSignal | undefined): Response {
  const body = new ReadableStream({
    start(ctl) {
      signal?.addEventListener("abort", () => ctl.close(), { once: true });
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

let asked: string[] = [];
const realFetch = globalThis.fetch;

function core(o: DemoOptions = {}) {
  const answer = memberDemoAnswer(o);
  asked = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(String(input instanceof Request ? input.url : input), "http://panel.test");
    asked.push(`${url.pathname}${url.search}`);
    if (url.pathname === "/api/member/stream") return streamResponse(init?.signal ?? undefined);
    const body = typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
    const res = answer(init?.method ?? "GET", url, body) ?? { status: 404, body: { error: "no such endpoint" } };
    return new Response(JSON.stringify(res.body ?? null), {
      status: res.status ?? 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
}

/** Her live feed for `LiveStage`: one hello. */
class FakeSource extends EventTarget {
  readyState = 1;
  onopen: ((ev: Event) => unknown) | null = null;
  onerror: ((ev: Event) => unknown) | null = null;
  constructor() {
    super();
    queueMicrotask(() => this.dispatchEvent(new MessageEvent("hello", { data: JSON.stringify(DEMO_LIVE_HELLO) })));
  }
  close() {
    this.readyState = 2;
  }
}

const memberPaths = () => asked.map((a) => a.split("?")[0] ?? "");
const streamTopics = () =>
  asked.filter((a) => a.startsWith("/api/member/stream")).map((a) => new URL(a, "http://x").searchParams.get("topics") ?? "");

function renderAt(path: string) {
  window.history.replaceState(null, "", path);
  const router = createAppRouter(createMemoryHistory({ initialEntries: [path] }));
  const utils = render(<App router={router} />);
  return { ...utils, history: router.history };
}

const tab = (name: string) => screen.getByRole("tab", { name });

beforeEach(() => {
  (globalThis as { EventSource?: unknown }).EventSource = FakeSource;
});

afterEach(() => {
  globalThis.fetch = realFetch;
  delete (globalThis as { EventSource?: unknown }).EventSource;
  window.history.replaceState(null, "", "/");
});

describe("each tab's address", () => {
  for (const t of MEMBER_TABS) {
    it(`${memberTabPath(t.id)} opens ${t.label} with its blocks`, async () => {
      core();
      renderAt(memberTabPath(t.id));
      expect(await screen.findByRole("tab", { name: t.label })).toHaveAttribute("aria-selected", "true");
      for (const key of tabSections(t)) {
        expect(await screen.findByRole("region", { name: labelOf(key) }, { timeout: 4000 }), key).toBeInTheDocument();
      }
      // Nothing of another tab.
      for (const other of placed.filter((p) => p.tab !== t.id)) {
        expect(screen.queryByRole("region", { name: labelOf(other.key) }), other.key).toBeNull();
      }
      expect(document.title).toContain(t.label);
    });
  }

  it("is a link a click follows in the page, and back returns to the tab before", async () => {
    core();
    const { history } = renderAt("/me");
    await screen.findByRole("region", { name: "她眼中的你" });
    expect(tab("卡片")).toHaveAttribute("href", "/me/cards");
    await userEvent.click(tab("卡片"));
    await waitFor(() => expect(history.location.pathname).toBe("/me/cards"));
    expect(await screen.findByRole("region", { name: "她發給你的卡" })).toBeInTheDocument();
    history.back();
    await waitFor(() => expect(tab("今天")).toHaveAttribute("aria-selected", "true"));
    expect(screen.getByRole("region", { name: "她眼中的你" })).toBeInTheDocument();
  });

  it("sends an address under /me that is no tab to the overview", async () => {
    core();
    const { history } = renderAt("/me/nope");
    await waitFor(() => expect(history.location.pathname).toBe("/me"));
    expect(await screen.findByRole("region", { name: "她眼中的你" })).toBeInTheDocument();
  });

  it("sends the old games tab to today, where the bounties are", async () => {
    core();
    const { history } = renderAt("/me/play");
    await waitFor(() => expect(history.location.pathname).toBe("/me"));
    expect(tab("今天")).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByRole("region", { name: "她的懸賞" })).toBeInTheDocument();
  });

  it("stays on a deeper address of the cards, and its tab leads back up", async () => {
    core();
    const { history } = renderAt("/me/cards/gallery");
    expect(await screen.findByRole("tab", { name: "卡片" })).toHaveAttribute("aria-selected", "true");
    expect(history.location.pathname).toBe("/me/cards/gallery");
    await userEvent.click(tab("卡片"));
    await waitFor(() => expect(history.location.pathname).toBe("/me/cards"));
  });

  it("lands the way back from GitHub on today, with the GitHub block open", async () => {
    core();
    renderAt("/me?github=linked");
    expect(await screen.findByText("已連結 GitHub 帳號")).toBeInTheDocument();
    expect(await screen.findByRole("dialog", { name: "GitHub" })).toBeInTheDocument();
  });

  it("is the overview at / for a member, as before", async () => {
    core();
    renderAt("/");
    expect(await screen.findByRole("tab", { name: "今天" })).toHaveAttribute("aria-selected", "true");
    expect(await screen.findByRole("region", { name: "簽到" })).toBeInTheDocument();
  });
});

describe("page transitions", () => {
  let start: ReturnType<typeof vi.fn>;
  const links: HTMLAnchorElement[] = [];
  // What the browser would do with a link nobody kept in the page: jsdom cannot load pages.
  const noLoad = (e: Event) => e.preventDefault();

  beforeEach(() => {
    start = vi.fn((options: { update: () => void }) => {
      const done = Promise.resolve().then(() => options.update());
      return { ready: done, finished: done, updateCallbackDone: done, skipTransition: () => {} };
    });
    Object.defineProperty(document, "startViewTransition", { value: start, configurable: true, writable: true });
    vi.stubGlobal("CSS", { supports: () => true });
    window.addEventListener("click", noLoad);
  });

  afterEach(() => {
    delete (document as { startViewTransition?: unknown }).startViewTransition;
    vi.unstubAllGlobals();
    window.removeEventListener("click", noLoad);
    for (const a of links.splice(0)) a.remove();
  });

  const link = (href: string) => {
    const a = document.createElement("a");
    a.href = href;
    a.textContent = href;
    document.body.append(a);
    links.push(a);
    return a;
  };

  it("fades a change of tab and the way back, not a change of query", async () => {
    core();
    const { history } = renderAt("/me");
    await screen.findByRole("region", { name: "她眼中的你" });
    await userEvent.click(tab("卡片"));
    expect(await screen.findByRole("region", { name: "她發給你的卡" })).toBeInTheDocument();
    expect(start).toHaveBeenCalledOnce();
    expect(start).toHaveBeenCalledWith(expect.objectContaining({ types: ["page"] }));

    act(() => history.back());
    await waitFor(() => expect(tab("今天")).toHaveAttribute("aria-selected", "true"));
    expect(start).toHaveBeenCalledTimes(2);

    act(() => history.push("/me?github=linked"));
    expect(await screen.findByText("已連結 GitHub 帳號")).toBeInTheDocument();
    expect(start).toHaveBeenCalledTimes(2);
  });

  it("opens a card's page from a link in the page, and leaves the Core's files to the browser", async () => {
    core();
    const { history } = renderAt("/me");
    await screen.findByRole("region", { name: "她眼中的你" });

    await userEvent.click(link("/api/member/session"));
    expect(history.location.pathname).toBe("/me");
    expect(start).not.toHaveBeenCalled();

    await userEvent.click(link("/card/MYR-TEST01"));
    await waitFor(() => expect(history.location.pathname).toBe("/card/MYR-TEST01"));
    await waitFor(() => expect(screen.queryByRole("tab", { name: "今天" })).toBeNull());
    expect(start).toHaveBeenCalledOnce();
  });
});

describe("what loads", () => {
  it("asks only for the open tab's data, and switching back draws from what it has", async () => {
    core();
    renderAt("/me/cards");
    await screen.findByRole("region", { name: "她發給你的卡" });
    await waitFor(() => expect(memberPaths()).toContain("/api/member/pictures"));
    for (const other of [
      "/api/member/me",
      "/api/member/quests",
      "/api/member/gifts",
      "/api/member/files",
      "/api/member/bounties",
      "/api/member/market/lottery",
      "/api/member/board",
    ]) {
      expect(memberPaths(), other).not.toContain(other);
    }

    await userEvent.click(tab("今天"));
    expect(await screen.findByRole("region", { name: "她眼中的你" })).toBeInTheDocument();
    await waitFor(() => expect(memberPaths()).toContain("/api/member/me"));
    expect(memberPaths()).not.toContain("/api/member/market/lottery");
    await screen.findByText("鯨鯨喜歡在下雨天聽歌");

    const before = memberPaths().filter((p) => p === "/api/member/cards").length;
    await userEvent.click(tab("卡片"));
    // Drawn at once from the cache: no wait, and not asked again.
    expect(screen.getByRole("region", { name: "她發給你的卡" })).toBeInTheDocument();
    expect(memberPaths().filter((p) => p === "/api/member/cards").length).toBe(before);
  });

  it("follows on the push stream only the header's status and the open tab's topics", async () => {
    core();
    renderAt("/me/cards");
    await screen.findByRole("region", { name: "她發給你的卡" });
    await waitFor(() => expect(streamTopics().length).toBeGreaterThan(0));
    expect(streamTopics().at(-1)).toBe("status");

    await userEvent.click(tab("和她玩"));
    await screen.findByRole("region", { name: "現場" });
    await waitFor(() => expect(streamTopics().at(-1)?.split(",")).toEqual(expect.arrayContaining(["status", "songs", "danmaku"])));

    await userEvent.click(tab("卡片"));
    await screen.findByRole("region", { name: "她發給你的卡" });
    await waitFor(() => expect(streamTopics().at(-1)).toBe("status"));
  });
});

describe("the tab row", () => {
  it("is a tab list the arrow keys move along, and the address follows", async () => {
    core();
    const { history } = renderAt("/me");
    const list = await screen.findByRole("tablist", { name: "我的頁面" });
    expect(within(list).getAllByRole("tab").map((t) => t.textContent)).toEqual(MEMBER_TABS.map((t) => t.label));
    tab("今天").focus();
    await userEvent.keyboard("{ArrowRight}{ArrowRight}");
    expect(tab("和她玩")).toHaveFocus();
    await waitFor(() => expect(tab("和她玩")).toHaveAttribute("aria-selected", "true"));
    await waitFor(() => expect(history.location.pathname).toBe("/me/gifts"));
    await userEvent.keyboard("{End}");
    await waitFor(() => expect(history.location.pathname).toBe("/me/wallet"));
    await userEvent.keyboard("{Home}");
    await waitFor(() => expect(history.location.pathname).toBe("/me"));
    expect(tab("今天")).toHaveAttribute("aria-selected", "true");
  });
});

describe("the header", () => {
  const link = (name: string | RegExp) => within(screen.getByRole("banner")).findByRole("link", { name });

  it("leads to the coins, her live page and her room, and the logo home", async () => {
    core();
    const { history } = renderAt("/me/cards");
    await screen.findByRole("region", { name: "她發給你的卡" });
    // The demo is live: the link says so, not only the dot.
    expect(await link("看直播,直播中")).toHaveAttribute("href", "/watch");
    expect(await link("她的房間")).toHaveAttribute("href", "/her");
    const coins = await link(new RegExp(WORLD.currency));
    expect(coins).toHaveAttribute("href", "/me/wallet");
    await userEvent.click(coins);
    await waitFor(() => expect(history.location.pathname).toBe("/me/wallet"));
    await userEvent.click(await link("Miyoria"));
    await waitFor(() => expect(history.location.pathname).toBe("/me"));
  });

  it("keeps the account in a menu: the data, GitHub, logging out; no panel for a member", async () => {
    core();
    renderAt("/me");
    await screen.findByRole("region", { name: "她眼中的你" });
    await link("她的房間");
    await userEvent.click(screen.getByRole("button", { name: "小鯨 的選單" }));
    const items = (await screen.findAllByRole("menuitem")).map((i) => i.textContent);
    expect(items).toEqual(["你的資料", "GitHub", "登出"]);
    await userEvent.click(screen.getByRole("menuitem", { name: "GitHub" }));
    expect(within(await screen.findByRole("dialog", { name: "GitHub" })).getByRole("link", { name: "連結 GitHub" })).toBeInTheDocument();
  });

  it("is on her live page too, with the way back to their own", async () => {
    core();
    renderAt("/watch");
    // The bar is drawn before who is watching is known.
    expect(await screen.findByRole("link", { name: "我的頁面" })).toHaveAttribute("href", "/me");
    expect(await link(new RegExp(WORLD.currency))).toHaveAttribute("href", "/me/wallet");
    expect(within(screen.getByRole("banner")).queryByRole("link", { name: /看直播/ })).toBeNull();
    expect(within(screen.getByRole("banner")).queryByRole("link", { name: "登入" })).toBeNull();
  });
});

describe("the server choice", () => {
  it("is drawn once, above the blocks of a tab that has something per server", async () => {
    core();
    renderAt("/me/wallet");
    await screen.findByRole("region", { name: "樂透" });
    const pickers = await screen.findAllByRole("radiogroup", { name: "伺服器" });
    expect(pickers).toHaveLength(1);
    const picker = pickers[0] as HTMLElement;
    for (const region of screen.getAllByRole("region")) expect(region.contains(picker)).toBe(false);
    await waitFor(() => expect(asked).toContain("/api/member/market/lottery?space=S-bay"));
    await userEvent.click(within(picker).getByRole("radio", { name: "月光島" }));
    await waitFor(() => expect(asked).toContain("/api/member/market/lottery?space=S-isle"));
    // The choice holds on the other tabs.
    await userEvent.click(tab("今天"));
    expect(within(await screen.findByRole("radiogroup", { name: "伺服器" })).getByRole("radio", { name: "月光島" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("is not on a tab with nothing per server", async () => {
    core();
    renderAt("/me/cards");
    await screen.findByRole("region", { name: "她發給你的卡" });
    await waitFor(() => expect(memberPaths()).toContain("/api/member/pictures"));
    expect(screen.queryByRole("radiogroup", { name: "伺服器" })).toBeNull();
  });

  it("is not there at all for someone in one server", async () => {
    core({ spaces: [{ id: "S-bay", name: "鯨魚灣" }] });
    renderAt("/me/wallet");
    await screen.findByRole("region", { name: "樂透" });
    await waitFor(() => expect(memberPaths()).toContain("/api/member/spaces"));
    expect(screen.queryByRole("radiogroup", { name: "伺服器" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "伺服器" })).toBeNull();
  });
});
