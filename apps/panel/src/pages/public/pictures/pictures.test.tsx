// The cards of the member page against the made-up pictures of `demo.ts`: the banner and a draw, being
// told of a finished five-star picture wherever they are, and the gallery. Standing still: jsdom has no
// canvas, and the show is then its short calm version.

import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DrawnPictures, MemberPictures } from "@miyoria/contracts/api";
import { mockFetch, renderPage } from "@/test/render";
import { Banner } from "./Banner";
import { waitText } from "./data";
import { picturesDemo } from "./demo";
import { Gallery } from "./Gallery";
import { PictureNews } from "./news";
import { stage } from "./show/store";

type Answer = { status?: number; body?: unknown } | undefined;
const MINE = "/api/member/pictures";
const DRAWS = "/api/member/pictures/draws";

const shown = (
  <>
    <Banner />
    <Gallery />
    <PictureNews />
  </>
);

function page(over?: (path: string) => Answer, state?: string) {
  const demo = picturesDemo(state);
  const calls: { path: string; body: unknown }[] = [];
  mockFetch((method, url, body) => {
    if (method === "POST") calls.push({ path: url.pathname, body });
    return over?.(url.pathname) ?? demo(url.pathname, body);
  });
  renderPage(shown);
  return calls;
}
const demoMine = (state?: string) => picturesDemo(state)(MINE, null)?.body as MemberPictures;
const withMine = (patch: Partial<MemberPictures>) => (path: string) => (path === MINE ? { body: { ...demoMine(), ...patch } } : undefined);

beforeEach(async () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), media: query, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("AudioContext", undefined);
  // The chunk of the stage, here before the clock is a made-up one.
  await import("./show/Show");
});
afterEach(() => {
  act(() => {
    toast.dismiss();
  });
  cleanup();
  vi.useRealTimers();
});

describe("the banner", () => {
  it("shows the newest picture, the price, and what is certain", async () => {
    page();
    const banner = await screen.findByRole("region", { name: "抽卡" });
    expect(await within(banner).findByRole("heading", { name: "它比我先到" })).toBeInTheDocument();
    expect(within(banner).getAllByAltText("它比我先到")[0]).toHaveAttribute("src", "/api/member/pictures/featured/image?of=p-snowman");
    expect(within(banner).getByRole("button", { name: /抽一張/ })).toHaveTextContent("15 魚幣");
    expect(within(banner).getByRole("button", { name: /抽十張/ })).toHaveTextContent("150 魚幣");
    expect(banner).toHaveTextContent("21 張內一定有五星");
    expect(banner).toHaveTextContent("6 張內一定有四星以上");
  });

  it("names no four-star card while there are none", async () => {
    page(undefined, "new");
    const banner = await screen.findByRole("region", { name: "抽卡" });
    expect(await within(banner).findByText(/張內一定有五星/)).toBeInTheDocument();
    expect(banner).not.toHaveTextContent("四星");
    await userEvent.click(within(banner).getByRole("button", { name: "機率" }));
    expect(await screen.findByText("95.00%")).toBeInTheDocument();
    expect(screen.queryByText("4 星")).toBeNull();
  });

  it("does not ask when the coins or the day do not allow it", async () => {
    page(withMine({ balance: 20, per_day: 5, left: 3 }));
    expect(await screen.findByText("抽十張今天只剩 3 張可以抽,今天還能抽 3 張")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /抽一張/ })).toBeEnabled();
    expect(screen.getByRole("button", { name: /抽十張/ })).toBeDisabled();
  });

  it("says how many coins are missing", async () => {
    page(undefined, "short");
    expect(await screen.findByText("還差 6 魚幣")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /抽一張/ })).toBeDisabled();
  });

  it("is closed while drawing is switched off; what waits says so, and the rest works", async () => {
    page(undefined, "paused");
    expect(await screen.findByText("抽卡暫停中,之後會再開")).toBeInTheDocument();
    for (const name of [/抽一張/, /抽十張/]) expect(screen.getByRole("button", { name })).toBeDisabled();
    expect(screen.getByRole("button", { name: /你的五星:/ })).toHaveTextContent("畫圖先暫停了,之後會接著畫");
    const all = screen.getByLabelText("收藏");
    expect(within(all).getByText("暫停中,之後會接著畫")).toBeInTheDocument();
    expect(within(all).getByRole("button", { name: "用多的卡換 No.02" })).toBeEnabled();
    expect(document.body.textContent).not.toMatch(/分鐘/);
    await userEvent.click(screen.getByRole("button", { name: "紀錄" }));
    expect(await screen.findByRole("dialog", { name: "抽到的卡" })).toBeInTheDocument();
  });

  it("lists what they drew", async () => {
    page();
    await userEvent.click(await screen.findByRole("button", { name: "紀錄" }));
    const list = await screen.findByRole("dialog", { name: "抽到的卡" });
    expect(await within(list).findByText("最後一枚硬幣")).toBeInTheDocument();
  });
});

describe("a draw", () => {
  it("pays once per press, shows the card, and asks for nothing else", async () => {
    const fetched = vi.fn();
    const calls = page((path) => {
      fetched(path);
      return undefined;
    });
    await userEvent.click(await screen.findByRole("button", { name: /抽一張/ }));
    const card = await screen.findByRole("dialog", { name: "它比我先到" }, { timeout: 4_000 });
    expect(within(card).getByRole("link", { name: "下載" })).toHaveAttribute("href", "/api/member/pictures/p-snowman/image?download=1");
    expect(within(card).getByText("第一次抽到")).toBeInTheDocument();
    expect(calls).toEqual([{ path: DRAWS, body: { key: expect.stringMatching(/^[\w:.-]{8,128}$/), count: 1 } }]);
    // One request a draw: the answer has the new page in it.
    expect(fetched.mock.calls.filter(([p]) => p === MINE)).toHaveLength(1);
    await userEvent.click(within(card).getByRole("button", { name: "完成" }));
    expect(within(screen.getByLabelText("收藏")).getByText("它比我先到")).toBeInTheDocument();
  });

  it("of ten can be skipped as far as the five-star card, then shows them all", async () => {
    const calls = page();
    await userEvent.click(await screen.findByRole("button", { name: /抽十張/ }));
    expect(calls[0]?.body).toMatchObject({ count: 10 });
    await userEvent.click(await screen.findByRole("button", { name: "跳過" }));
    // She picks the star up: there is nothing to skip any more.
    expect(await screen.findByRole("dialog", { name: "她撿起了金色的星星" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "跳過" })).toBeNull();
    const wait = await screen.findByRole("dialog", { name: "她正在畫你的五星" }, { timeout: 4_000 });
    expect(within(wait).getByRole("status")).toHaveTextContent("大約還要 3 分鐘");
    await userEvent.click(within(wait).getByRole("button", { name: "看這次抽到的" }));
    const all = await screen.findByRole("list", { name: "這次抽到的" });
    const cards = within(all).getAllByRole("button");
    expect(cards).toHaveLength(10);
    expect(cards[0]).toHaveAccessibleName("五星,她正在畫");
    expect(within(all).getAllByText("新").length).toBeGreaterThan(0);
    await userEvent.click(within(all).getByRole("button", { name: /^那場沒有人贏/ }));
    await userEvent.click(await screen.findByRole("button", { name: "回去" }));
    expect(screen.getByRole("button", { name: /再抽十張/ })).toHaveTextContent("150");
  });

  it("of ten comes back to all ten after the five-star was watched to its end", async () => {
    let done = false;
    const demo = picturesDemo();
    const own = demoMine().pictures.find((p) => p.stars === 5) as MemberPictures["pictures"][number];
    let serial = "";
    mockFetch((_, url, body) => {
      const answer = demo(url.pathname, body);
      if (url.pathname === DRAWS) serial = (answer?.body as DrawnPictures | undefined)?.cards.find((c) => c.stars === 5)?.serial ?? "";
      if (url.pathname !== MINE || !done) return answer;
      const mine = answer?.body as MemberPictures;
      return { body: { ...mine, drawing: [], ready: [{ serial, picture: own }] } };
    });
    const { queryClient } = renderPage(shown);
    await userEvent.click(await screen.findByRole("button", { name: /抽十張/ }));
    await userEvent.click(await screen.findByRole("button", { name: "跳過" }));
    await screen.findByRole("dialog", { name: "她正在畫你的五星" }, { timeout: 4_000 });
    done = true;
    await act(() => queryClient.invalidateQueries());
    const card = await screen.findByRole("dialog", { name: own.title }, { timeout: 5_000 });
    await userEvent.click(within(card).getByRole("button", { name: "看這次抽到的" }));
    const all = await screen.findByRole("list", { name: "這次抽到的" });
    expect(within(all).getAllByRole("button")).toHaveLength(10);
    expect(within(all).getAllByRole("button")[0]).toHaveAccessibleName(new RegExp(`^${own.title}`));
    expect(screen.getByRole("button", { name: "完成" })).toBeInTheDocument();
  });

  it("that is refused closes the stage and says why", async () => {
    page((path) => (path === DRAWS ? { status: 409, body: { error: "抽卡暫停中,之後會再開" } } : undefined));
    await userEvent.click(await screen.findByRole("button", { name: /抽一張/ }));
    expect(await screen.findByText(/抽卡暫停中/)).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

/** A Core that takes 162 s for a five-star picture and refuses the first `refuse` reads after a draw. */
function core(refuse = 0) {
  let mine: MemberPictures = { ...demoMine(), balance: 9_000 };
  const own = mine.pictures.find((p) => p.stars === 5) as MemberPictures["pictures"][number];
  let refusing = 0;
  let serial = 0;
  const seen = { gets: 0, posts: [] as string[], down: false, finish: () => {} };
  mockFetch((method, url) => {
    if (seen.down) return { status: 503, body: { error: "down" } };
    if (method === "GET" && refusing-- > 0) return { status: 429, body: { error: "too many" } };
    if (method === "GET" && url.pathname === MINE) {
      seen.gets += 1;
      return { body: mine };
    }
    if (method !== "POST") return undefined;
    seen.posts.push(url.pathname);
    const opened = /copies\/([^/]+)\/open$/.exec(url.pathname)?.[1];
    if (opened) {
      mine = { ...mine, ready: mine.ready.filter((r) => r.serial !== opened) };
      return { body: mine };
    }
    refusing = refuse;
    serial += 1;
    const s = `S${serial}`;
    const picture = { ...own, id: `new-${s}`, title: `給你的 ${s}`, count: 1 };
    mine = { ...mine, drawing: [{ serial: s, stars: 5, created_at: new Date().toISOString(), started_at: null, ahead: 0, late: false }, ...mine.drawing] };
    seen.finish = () => {
      mine = { ...mine, drawing: mine.drawing.filter((d) => d.serial !== s), pictures: [picture, ...mine.pictures], ready: [...mine.ready, { serial: s, picture }] };
    };
    setTimeout(seen.finish, 162_000);
    return { body: { cards: [{ serial: s, stars: 5, picture: null, is_new: true }], charged: 15, balance: 1, mine } };
  });
  return seen;
}
/** In short pieces: React shows what changed when an `act` ends, and the stage goes on from there. */
const wait = async (ms: number) => {
  for (let left = ms; left > 0; left -= 500)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(Math.min(left, 500));
    });
};
const press = async (name: string | RegExp) => {
  fireEvent.click(screen.getAllByRole("button", { name })[0] as HTMLElement);
  await wait(50);
};
const NOTICE = "你的五星畫好了";

describe("a five-star picture she finishes", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  it("is shown to whoever stayed to watch, by itself, and counts as seen then", async () => {
    const seen = core();
    renderPage(shown);
    await wait(500);
    await press(/抽一張/);
    await wait(5_000);
    expect(screen.getByRole("dialog", { name: "她正在畫你的五星" })).toBeInTheDocument();
    await wait(100_000);
    expect(screen.getByRole("status")).toHaveTextContent("大約還要 1 分鐘");
    await wait(80_000);
    expect(screen.getByRole("dialog", { name: "給你的 S1" })).toBeInTheDocument();
    expect(seen.posts.filter((p) => p.endsWith("/S1/open"))).toHaveLength(1);
    await press("完成");
    await wait(1_000);
    expect(screen.queryByText(NOTICE)).toBeNull();
  });

  // What the owner met: the page asked again only once an answer had said that she draws, and that
  // answer was one of three requests a draw made. Refused for being too many, it never came.
  it("is told of although the Core refuses the reads after the draw", async () => {
    const seen = core(3);
    renderPage(shown);
    await wait(500);
    await press(/抽一張/);
    await wait(4_000);
    await press(/先離開/);
    await wait(170_000);
    expect(seen.gets).toBeGreaterThan(1);
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
  });

  it("is told of after the Core was away for a while", async () => {
    const seen = core();
    renderPage(shown);
    await wait(500);
    await press(/抽一張/);
    await wait(4_000);
    await press(/先離開/);
    seen.down = true;
    await wait(120_000);
    seen.down = false;
    await wait(60_000);
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
  });

  it("is each its own when several were drawn in a row", async () => {
    core();
    renderPage(shown);
    await wait(500);
    await press(/抽一張/);
    await wait(4_000);
    await press(/先離開/);
    await wait(56_000);
    await press(/抽一張/);
    // The first is done while they watch her draw the second: it stays the second's page.
    await wait(110_000);
    expect(screen.getByRole("dialog", { name: "她正在畫你的五星" })).toBeInTheDocument();
    await wait(70_000);
    expect(screen.getByRole("dialog", { name: "給你的 S2" })).toBeInTheDocument();
    await press("還有一張畫好了");
    await wait(4_000);
    expect(screen.getByRole("dialog", { name: "給你的 S1" })).toBeInTheDocument();
  });

  it("is still asked for behind another tab", async () => {
    core();
    renderPage(shown);
    await wait(500);
    await press(/抽一張/);
    await wait(4_000);
    await press(/先離開/);
    const state = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    fireEvent(window, new Event("visibilitychange"));
    await wait(170_000);
    state.mockRestore();
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
  });

  it("is told of at once on coming back to a phone that slept", async () => {
    const seen = core();
    renderPage(shown);
    await wait(500);
    await press(/抽一張/);
    await wait(4_000);
    await press(/先離開/);
    const state = vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
    fireEvent(window, new Event("visibilitychange"));
    // Asleep: nothing of the page runs, while the Core finishes the picture.
    seen.finish();
    const before = seen.gets;
    state.mockReturnValue("visible");
    fireEvent(window, new Event("visibilitychange"));
    await wait(200);
    state.mockRestore();
    expect(seen.gets).toBe(before + 1);
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
  });
});

describe("a finished picture nobody has looked at", () => {
  it("is told of on any page later, opens with its reveal, and lies closed in the gallery until then", async () => {
    const calls = page(undefined, "ready");
    expect(await screen.findByText(NOTICE)).toBeInTheDocument();
    const all = await screen.findByLabelText("收藏");
    expect(await within(all).findByText("畫好了,打開看")).toBeInTheDocument();
    expect(within(all).queryByText("只有你看得到的尾巴")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "看" }));
    expect(await screen.findByRole("dialog", { name: "只有你看得到的尾巴" }, { timeout: 4_000 })).toBeInTheDocument();
    await waitFor(() => expect(calls.map((c) => c.path)).toEqual(["/api/member/pictures/copies/MYR-DEMO-0000-0001/open"]));
    await userEvent.click(screen.getByRole("button", { name: "完成" }));
    expect(await within(all).findByText("只有你看得到的尾巴")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(NOTICE)).toBeNull());
    expect(stage.now()).toBeNull();
  });
});

describe("how long it takes", () => {
  const at = Date.parse("2026-12-22T04:00:00Z");
  const w = { serial: "s", stars: 5 as const, created_at: "2026-12-22T04:00:00Z", started_at: null as string | null, ahead: 0, late: false };
  it("is counted from when she began, and is not promised when nobody knows", () => {
    expect(waitText(w, false, at)).toBe("大約還要 3 分鐘");
    expect(waitText(w, false, at + 60_000)).toBe("大約還要 2 分鐘");
    expect(waitText(w, false, at + 145_000)).toBe("快畫好了");
    expect(waitText(w, false, at + 200_000)).toBe("比平常久一點,她還在畫");
    expect(waitText({ ...w, ahead: 2 }, false, at)).toBe("前面還有 2 張,大約還要 8 分鐘");
    expect(waitText({ ...w, started_at: "2026-12-22T04:05:00Z" }, false, at + 300_000)).toBe("大約還要 3 分鐘");
    expect(waitText({ ...w, late: true }, false, at)).not.toMatch(/分鐘/);
    expect(waitText(w, true, at)).not.toMatch(/分鐘/);
  });
});

describe("the gallery", () => {
  it("shows theirs, and of the others only the number and the stars", async () => {
    page();
    const all = await screen.findByLabelText("收藏");
    expect(await within(all).findByText("集到 3 張,現在共有 8 張,她會繼續畫")).toBeInTheDocument();
    expect(within(all).getByText("最後一枚硬幣")).toBeInTheDocument();
    expect(within(all).getByText("×5")).toBeInTheDocument();
    expect(within(all).queryByText("它比我先到")).toBeNull();
    await userEvent.click(within(all).getByRole("radio", { name: "旅行" }));
    expect(within(all).queryByText("最後一枚硬幣")).toBeNull();
    expect(within(all).getByText("No.04")).toBeInTheDocument();
  });

  it("exchanges three spare copies after asking", async () => {
    const calls = page();
    await userEvent.click(await screen.findByRole("button", { name: "用多的卡換 No.02" }));
    const ask = await screen.findByRole("alertdialog");
    expect(ask).toHaveTextContent("會用掉 3 張「跟吸塵器吵架」,你還會留著 2 張。");
    await userEvent.click(within(ask).getByRole("button", { name: "換" }));
    await waitFor(() => expect(calls).toEqual([{ path: "/api/member/pictures/exchange", body: { picture: "p-vacuum", want: "p-night" } }]));
    expect(await screen.findByRole("dialog", { name: "半夜的冰箱" })).toBeInTheDocument();
  });
});
