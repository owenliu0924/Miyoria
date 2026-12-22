// 樂透 on the member page (this week's lottery and their tickets), the song
// priority ticket on the song form, a won one-of-a-kind frame among the card frames, and 經濟 / 市集 for the owner.

import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LotteryView, MarketHistory, MyTickets, WalletView } from "@miyoria/contracts/api";
import { mockFetch, renderPage, renderRoute } from "@/test/render";
import { Market } from "./Market";
import { RequestSongCard } from "./Member";
import { FramesSection } from "./Wallet";

const HOUR = 3_600_000;
const at = (ms: number) => new Date(Date.now() + ms).toISOString();

const lottery = (over: Partial<LotteryView> = {}): LotteryView => ({
  currency: "魚幣",
  running: true,
  price: 10,
  per_person: 20,
  min_buyers: 3,
  prize_share: 0.7,
  week: 20_411,
  state: "open",
  draw_at: at(3 * 24 * HOUR + HOUR),
  tickets: 23,
  buyers: 5,
  pot: 230,
  mine: { tickets: 3 },
  last: { week: 20_404, state: "drawn", drawn_at: "2026-11-15T12:00:00Z", tickets: 40, buyers: 7, pot: 400, prize: 280, burned: 120, winner: "阿貓" },
  ...over,
});

const TICKETS: MyTickets = {
  weeks: [
    { week: 20_411, draw_at: at(48 * HOUR), tickets: 3, paid: 30, state: "open", won: false, prize: 0 },
    { week: 20_404, draw_at: "2026-11-15T12:00:00Z", tickets: 5, paid: 50, state: "drawn", won: true, prize: 280 },
  ],
};

interface MarketOptions {
  lottery?: LotteryView;
  /** Every market route answers this status (503: the module is off). */
  status?: number;
  buy?: { status?: number; body: unknown };
  wallet?: WalletView;
}

function market(o: MarketOptions = {}) {
  const posts: { path: string; body: unknown; key: string | null }[] = [];
  const fn = mockFetch((method, url, body, headers) => {
    const path = url.pathname;
    if (method === "POST") posts.push({ path, body, key: headers.get("Idempotency-Key") });
    if (path === "/api/member/wallet" && o.wallet) return { body: o.wallet };
    if (!path.startsWith("/api/member/market/")) return undefined;
    if (o.status) return { status: o.status, body: { error: o.status === 503 ? "market module is not available" : "boom" } };
    if (path === "/api/member/market/lottery" && method === "GET") return { body: o.lottery ?? lottery() };
    if (path === "/api/member/market/tickets") return { body: TICKETS };
    if (path === "/api/member/market/lottery" && method === "POST") return o.buy ?? { body: { count: 5, mine: 8, charged: 50, balance: 0 } };
    return undefined;
  });
  return { fn, posts };
}

const block = async () => (await screen.findByRole("heading", { name: "樂透" })).closest("section") as HTMLElement;
const part = (name: string) => screen.getByRole("region", { name });

describe("樂透: the lottery", () => {
  it("shows the price, their tickets of the most, the pot and the prize share, the draw and the last result", async () => {
    market();
    renderPage(<Market />);
    await block();
    const l = await waitFor(() => {
      const p = part("這一週的樂透");
      expect(p).toHaveTextContent("3 / 20 張");
      return p;
    });
    expect(l).toHaveTextContent("10 魚幣");
    expect(l).toHaveTextContent("230 魚幣");
    expect(l).toHaveTextContent("中獎拿(70%)");
    expect(l).toHaveTextContent("161 魚幣");
    expect(l).toHaveTextContent("23 張 · 5 人");
    expect(l).toHaveTextContent("3 天後");
    expect(l).toHaveTextContent("阿貓 中了 280 魚幣");
    expect(l).toHaveTextContent("少於 3 個人買就不開");
  });

  it("buys five with a fresh key per press, and shows the Core's sentence on a refusal", async () => {
    const { posts } = market();
    renderPage(<Market />);
    await waitFor(() => expect(part("這一週的樂透")).toHaveTextContent("3 / 20 張"));
    await userEvent.click(screen.getByRole("button", { name: /買 5 張/ }));
    await waitFor(() => expect(posts).toHaveLength(1));
    await userEvent.click(screen.getByRole("button", { name: /買 1 張/ }));
    await waitFor(() => expect(posts).toHaveLength(2));
    expect(posts.map((p) => p.body)).toEqual([{ count: 5 }, { count: 1 }]);
    expect(posts[0]?.key).toBeTruthy();
    expect(posts[0]?.key).not.toBe(posts[1]?.key);
  });

  it("says the lottery is off when the Core does not run it", async () => {
    market({ lottery: lottery({ running: false }) });
    renderPage(<Market />);
    expect(await screen.findByText("樂透現在沒有開")).toBeInTheDocument();
  });

  it("puts a refusal under the buttons", async () => {
    market({ buy: { status: 402, body: { error: "魚幣不夠,你有 4" } } });
    renderPage(<Market />);
    await waitFor(() => expect(part("這一週的樂透")).toHaveTextContent("3 / 20 張"));
    await userEvent.click(screen.getByRole("button", { name: /買 1 張/ }));
    expect(await within(part("這一週的樂透")).findByRole("alert")).toHaveTextContent("魚幣不夠,你有 4");
  });

  it("offers nothing more once they bought the most this week", async () => {
    market({ lottery: lottery({ mine: { tickets: 20 } }) });
    renderPage(<Market />);
    await waitFor(() => expect(part("這一週的樂透")).toHaveTextContent("20 / 20 張"));
    expect(screen.getByRole("button", { name: /買 1 張/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: /買 5 張/ })).toBeDisabled();
  });
});

describe("樂透: what they did, and its states", () => {
  it("lists their tickets in words", async () => {
    market();
    renderPage(<Market />);
    await block();
    const tickets = await waitFor(() => {
      const p = part("你的彩券");
      expect(p).toHaveTextContent("中了 280 魚幣");
      return p;
    });
    expect(tickets).toHaveTextContent("還沒開獎");
  });

  it("has loading, module-off, error and no-route states", async () => {
    vi.stubGlobal("fetch", () => new Promise(() => {}));
    const a = renderPage(<Market />);
    expect((await screen.findAllByLabelText("載入中")).length).toBeGreaterThan(0);
    a.unmount();
    market({ status: 503 });
    const b = renderPage(<Market />);
    expect(await screen.findByText("樂透現在沒有開")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "重新檢查" })).toBeInTheDocument();
    b.unmount();
    market({ status: 500 });
    const c = renderPage(<Market />);
    // A failure that is not the module or the route is asked again twice before it shows.
    expect((await screen.findAllByRole("alert", undefined, { timeout: 8000 }))[0]).toHaveTextContent("boom");
    c.unmount();
    // An older Core without the routes: no block at all.
    mockFetch(() => undefined);
    renderPage(
      <>
        <p>會員頁</p>
        <Market />
      </>,
    );
    await screen.findByText("會員頁");
    await waitFor(() => expect(screen.queryAllByLabelText("載入中")).toHaveLength(0));
    expect(screen.queryByRole("heading", { name: "樂透" })).not.toBeInTheDocument();
  });
});

const WALLET: WalletView = {
  currency: "魚幣",
  balance: 128,
  can_earn: true,
  today_earned: 0,
  checked_in_today: true,
  streak: 1,
  earn: [],
  shop: [{ id: "frame:sakura", kind: "frame", label: "櫻花", price: 100, available: true, why: null }],
  frames: { owned: ["sakura", "one-L-1"], selected: null },
  hungry: null,
  recent: [],
  on_board: false,
  transfer_fee: 0.05,
};

describe("a won one-of-a-kind frame", () => {
  it("is listed by its name among the frames, theirs to put on", async () => {
    const { posts } = market({ wallet: WALLET });
    renderPage(<FramesSection />);
    const row = (await screen.findByText("只此一件")).closest("li") as HTMLElement;
    expect(row).not.toHaveTextContent("one-L-1");
    await userEvent.click(within(row).getByRole("button", { name: "使用 只此一件" }));
    await waitFor(() => expect(posts.at(-1)).toMatchObject({ path: "/api/member/frame", body: { select: "one-L-1" } }));
  });
});

describe("the song priority ticket", () => {
  const me = {
    card: { call_name: null, relationship: "朋友", affinity: null, trust: null, familiarity: null, public_feeling: null },
    bond: null,
    memories: [],
    songs: [],
    activity: [],
    can_request_song: true,
    forget: { removes: "", keeps: "" },
  };

  it("is offered while the market answers, and asked for with the request", async () => {
    const posts: unknown[] = [];
    mockFetch((method, url, body) => {
      if (method === "POST") posts.push(body);
      if (url.pathname === "/api/member/me") return { body: me };
      if (url.pathname === "/api/member/market/lottery") return { body: lottery() };
      if (url.pathname === "/api/member/songs") return { body: { accepted: true } };
      return undefined;
    });
    renderPage(<RequestSongCard />);
    const box = await screen.findByRole("checkbox", { name: /用點歌優先券/ });
    await userEvent.type(screen.getByLabelText("歌名或 YouTube / bilibili 連結"), "群青");
    await userEvent.click(box);
    await userEvent.click(screen.getByRole("button", { name: "點歌" }));
    await waitFor(() => expect(posts).toEqual([{ query: "群青", priority: true }]));
  });

  it("is not offered without the market", async () => {
    mockFetch((_m, url) => (url.pathname === "/api/member/me" ? { body: me } : undefined));
    renderPage(<RequestSongCard />);
    await screen.findByRole("button", { name: "點歌" });
    expect(screen.queryByRole("checkbox", { name: /用點歌優先券/ })).not.toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// the owner's side

const HISTORY: MarketHistory = {
  weeks: [
    { week: 20_404, state: "drawn", drawn_at: "2026-11-15T12:00:00Z", tickets: 40, buyers: 7, pot: 400, prize: 280, burned: 120, winner: "阿貓" },
    { week: 20_397, state: "refunded", drawn_at: null, tickets: 4, buyers: 2, pot: 40, prize: 0, burned: 0, winner: null },
  ],
};

function admin(o: { history?: MarketHistory; status?: number; settle?: { status?: number; body: unknown } } = {}) {
  const posts: { path: string; body: unknown }[] = [];
  mockFetch((method, url, body) => {
    const path = url.pathname;
    if (method === "POST") posts.push({ path, body });
    if (path === "/api/market/history") {
      if (o.status) return { status: o.status, body: { error: "market module is not available" } };
      return { body: o.history ?? HISTORY };
    }
    if (path === "/api/market/settle") return o.settle ?? { body: { ok: true } };
    return undefined;
  });
  return posts;
}

describe("經濟 / 市集", () => {
  it("lists the lottery weeks", async () => {
    admin();
    renderRoute("/economy?tab=market");
    const weeks = await screen.findByRole("table", { name: "樂透紀錄" });
    expect(weeks).toHaveTextContent("阿貓");
    expect(weeks).toHaveTextContent("已退回");
    expect(screen.getByRole("tab", { name: "市集" })).toBeInTheDocument();
  });

  it("has empty and module-off states", async () => {
    admin({ history: { weeks: [] } });
    const a = renderRoute("/economy?tab=market");
    expect(await screen.findByText("還沒有開過獎")).toBeInTheDocument();
    a.unmount();
    admin({ status: 503 });
    renderRoute("/economy?tab=market");
    expect(await screen.findByText("市集(market 模組)沒有啟動")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "樂透現在開獎" })).not.toBeInTheDocument();
  });

  it("says why when the account may not touch the market", async () => {
    admin({ settle: { status: 403, body: { error: "this needs `admin.economy.adjust`" } } });
    renderRoute("/economy?tab=market");
    await userEvent.click(await screen.findByRole("button", { name: "樂透現在開獎" }));
    await userEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "開獎" }));
    expect(await screen.findByText(/你的帳號沒有市集的權限/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "樂透現在開獎" })).toBeDisabled();
  });

  it("draws the lottery now only after asking", async () => {
    const posts = admin();
    renderRoute("/economy?tab=market");
    await userEvent.click(await screen.findByRole("button", { name: "樂透現在開獎" }));
    const dialog = await screen.findByRole("alertdialog");
    expect(posts).toEqual([]);
    await userEvent.click(within(dialog).getByRole("button", { name: "開獎" }));
    await waitFor(() => expect(posts).toMatchObject([{ path: "/api/market/settle" }]));
  });
});

describe("樂透: one per server", () => {
  afterEach(() => window.localStorage.clear());

  it("someone in two servers picks which; every view and purchase then goes to that server", async () => {
    const user = userEvent.setup();
    const spaces = [
      { id: "A", platform: "discord", external_id: "gA", name: "本來的伺服器", primary: true },
      { id: "B", platform: "discord", external_id: "gB", name: "第二個伺服器", primary: false },
    ];
    const asked: string[] = [];
    const posts: { path: string; space: string | null }[] = [];
    mockFetch((method, url) => {
      const path = url.pathname;
      const space = url.searchParams.get("space");
      if (path === "/api/member/spaces") return { body: { spaces, default: "A" } };
      if (!path.startsWith("/api/member/market/")) return undefined;
      if (method === "POST") posts.push({ path, space });
      else asked.push(`${path.slice("/api/member/market/".length)}:${space ?? "-"}`);
      if (path === "/api/member/market/lottery" && method === "GET") return { body: lottery({ pot: space === "B" ? 900 : 230 }) };
      if (path === "/api/member/market/tickets") return { body: TICKETS };
      if (path === "/api/member/market/lottery") return { body: { count: 1, mine: 4, charged: 10, balance: 0 } };
      return undefined;
    });
    renderPage(<Market />);
    await waitFor(() => expect(part("這一週的樂透")).toHaveTextContent("230 魚幣"));
    // The default (the original server) is asked for by its id once the servers are known.
    expect(asked).toContain("lottery:A");
    await user.click(screen.getByRole("radio", { name: "第二個伺服器" }));
    await waitFor(() => expect(part("這一週的樂透")).toHaveTextContent("900 魚幣"));
    expect(asked).toEqual(expect.arrayContaining(["lottery:B", "tickets:B"]));
    await user.click(screen.getByRole("button", { name: /買 1 張/ }));
    await waitFor(() => expect(posts).toEqual([{ path: "/api/member/market/lottery", space: "B" }]));
  });

  it("someone in one server sees no picker, and the page asks as it always did", async () => {
    mockFetch((_m, url) => {
      if (url.pathname === "/api/member/spaces") return { body: { spaces: [], default: null } };
      if (url.pathname !== "/api/member/market/lottery") return undefined;
      expect(url.searchParams.has("space")).toBe(false);
      return { body: lottery() };
    });
    renderPage(<Market />);
    await waitFor(() => expect(part("這一週的樂透")).toHaveTextContent("230 魚幣"));
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });
});
