// The page's states: the scene (a stand-in: jsdom draws nothing), the still page where it cannot be drawn, what a
// member and a visitor may do, and that every way in is away when the Core has no journey.

import { createMemoryHistory } from "@tanstack/react-router";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/app/App";
import { createAppRouter } from "@/app/router";
import { mockFetch, renderPage } from "@/test/render";
import { memberDemoAnswer } from "../member-demo/fixtures";
import { journeyAnswers, journeyDemo } from "./demo";
import type { SceneOptions, WorldScene } from "./scene";
import WorldPage from "./WorldPage";

const mounted = vi.hoisted(() => ({ options: null as unknown, scene: null as unknown, fail: false }));
vi.mock("./scene", () => ({
  mountScene: (_canvas: unknown, _journey: unknown, options: unknown) => {
    if (mounted.fail) throw new Error("no WebGL");
    mounted.options = options;
    mounted.scene = { update: vi.fn(), setMap: vi.fn(), info: vi.fn(), dispose: vi.fn() };
    return mounted.scene;
  },
}));
const options = () => mounted.options as SceneOptions;
const scene = () => mounted.scene as WorldScene & { dispose: ReturnType<typeof vi.fn>; setMap: ReturnType<typeof vi.fn> };

/** A browser that says it can draw. */
function webgl() {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as never);
}

const answers = (o: { journey?: string | null; member?: boolean; stranger?: boolean } = {}) => {
  const member = memberDemoAnswer({ journey: o.journey });
  const open = journeyAnswers(o.journey);
  return mockFetch((method, url, body) => {
    if (o.member === false && url.pathname.startsWith("/api/member/")) return { status: 401, body: { error: "not signed in" } };
    if (o.member === false && url.pathname === "/api/public/journey") return open(url.pathname);
    if (o.stranger && url.pathname === "/api/member/gifts") return { status: 403, body: { error: "stranger" } };
    return member(method, url, body);
  });
};

beforeEach(() => {
  mounted.options = mounted.scene = null;
  mounted.fail = false;
});
afterEach(() => vi.unstubAllGlobals());

describe("the still page", () => {
  it("has everything to read where nothing can be drawn", async () => {
    answers({ journey: "asleep" });
    renderPage(<WorldPage />);
    expect(await screen.findByText("往北 18.0 公里")).toBeInTheDocument();
    expect(screen.getByText("在雪洞裡睡著了,離樹線還有 42.0 公里")).toBeInTheDocument();
    const finds = screen.getByRole("region", { name: "碰到的東西" });
    expect(within(finds).getAllByRole("listitem")).toHaveLength(4);
    expect(within(finds).getByRole("img", { name: "她畫的半埋的雪橇" })).toBeInTheDocument();
    // what she has not found is only a number
    expect(within(finds).getByText("碰到 4 樣東西,還有 8 樣沒碰到")).toBeInTheDocument();
    expect(screen.queryByText("一隻手套")).toBeNull();
    expect(within(screen.getByRole("region", { name: "她的日記" })).getAllByRole("listitem")).toHaveLength(3);
    expect(mounted.scene).toBeNull();
  });

  it("is what is left when the scene cannot start, or loses the graphics", async () => {
    webgl();
    answers();
    mounted.fail = true;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    renderPage(<WorldPage />);
    expect(await screen.findByRole("region", { name: "碰到的東西" })).toBeInTheDocument();
  });
});

describe("the scene", () => {
  it("shows where she is, and a find's day, words and drawing when it is pressed", async () => {
    webgl();
    answers({ journey: "resting" });
    renderPage(<WorldPage />);
    expect(await screen.findByText("往北 6.0 公里")).toBeInTheDocument();
    await waitFor(() => expect(mounted.options).not.toBeNull());
    act(() => {
      options().onMark("sledge", { x: 300, y: 200 });
      options().onMark("pole", null);
      options().onMark("glove", { x: 1, y: 1 }); // nothing she has not found has a mark
    });
    expect(screen.queryByRole("button", { name: "一隻手套" })).toBeNull();
    const mark = screen.getByRole("button", { name: "半埋的雪橇" });
    expect(mark).toHaveAttribute("data-shown", "");
    expect(screen.getByRole("button", { name: "一根木桿" })).toHaveAttribute("data-shown", "no");
    await userEvent.click(mark);
    const card = await screen.findByRole("dialog", { name: "半埋的雪橇" });
    expect(card).toHaveTextContent("那一公分是我的。");
    expect(within(card).getByRole("img", { name: "她畫的半埋的雪橇" })).toBeInTheDocument();
  });

  it("turns to the map and back, and lets go of the scene when it is left", async () => {
    webgl();
    answers();
    const { unmount } = renderPage(<WorldPage />);
    const where = await screen.findByRole("button", { name: /看地圖/ });
    await waitFor(() => expect(mounted.scene).not.toBeNull());
    await userEvent.click(where);
    expect(scene().setMap).toHaveBeenCalledWith(true);
    act(() => options().onMap(true));
    expect(screen.getByText("碰到 2 樣東西,還有 10 樣沒碰到")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /回到她身邊/ })).toHaveAttribute("aria-pressed", "true");
    unmount();
    expect(scene().dispose).toHaveBeenCalled();
  });

  it("opens the house: each thing, who gave it, and which is theirs", async () => {
    webgl();
    answers({ journey: "home" });
    renderPage(<WorldPage />);
    await userEvent.click(await screen.findByRole("button", { name: "她家" }));
    const list = within(await screen.findByRole("dialog", { name: "她家" })).getAllByRole("listitem");
    expect(list).toHaveLength(journeyDemo("home").home.length);
    expect(list[0]).toHaveTextContent("馬桶吸盤阿貓");
    expect(list[1]).toHaveTextContent("橡皮鴨你送的");
    expect(list[2]).toHaveTextContent("一位朋友");
  });
});

describe("a gift for her", () => {
  it("is the gift of the member page: named, priced, confirmed, with where it goes said first", async () => {
    const fetched = answers();
    renderPage(<WorldPage />);
    const give = await screen.findByRole("region", { name: "送她一樣東西" });
    expect(give).toHaveTextContent("她收下的東西會放在家裡,下次出門可能會帶著。");
    await userEvent.type(await within(give).findByLabelText("要送她什麼"), "會發光的橡皮鴨");
    await userEvent.click(within(give).getByRole("button", { name: "問價" }));
    expect(await within(give).findByRole("region", { name: "報價" })).toHaveTextContent("會發光的橡皮鴨");
    await userEvent.click(within(give).getByRole("button", { name: "確認" }));
    expect(await within(give).findByText("送出了,等她回應")).toBeInTheDocument();
    const posts = fetched.mock.calls.filter(([, init]) => init?.method === "POST").map(([u]) => new URL(String(u), "http://x").pathname);
    expect(posts.map((p) => p.split("/").at(-1))).toEqual(["quote", "confirm"]);
  });

  it("asks a visitor to log in, and comes back here", async () => {
    answers({ member: false });
    renderPage(<WorldPage />);
    const link = await screen.findByRole("link", { name: "登入後可以送" });
    expect(decodeURIComponent(link.getAttribute("href") ?? "")).toContain("next=/world");
    expect(screen.queryByLabelText("要送她什麼")).toBeNull();
    expect(screen.getByText("往北 12.4 公里")).toBeInTheDocument();
  });

  it("says so to someone she does not know", async () => {
    answers({ stranger: true });
    renderPage(<WorldPage />);
    expect(await screen.findByText("她還不認識你,先和她說說話吧")).toBeInTheDocument();
    expect(screen.queryByLabelText("要送她什麼")).toBeNull();
  });
});

describe("the way in", () => {
  const open = (journey: string | null) => {
    answers({ journey });
    vi.stubGlobal("EventSource", class extends EventTarget { close() {} });
    window.localStorage.setItem("miyoria.panel.connection", JSON.stringify({ baseUrl: "", token: "" }));
    return render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ["/me"] }))} />);
  };

  it("is a line in 現在 that says what she does", async () => {
    open("walking");
    const now = await screen.findByRole("region", { name: "現在" });
    expect(await within(now).findByRole("link", { name: "往北 12.4 公里,在走路" })).toHaveAttribute("href", "/world");
  });

  it("is not there on a Core without the journey", async () => {
    const fetched = answers({ journey: null });
    vi.stubGlobal("EventSource", class extends EventTarget { close() {} });
    render(<App router={createAppRouter(createMemoryHistory({ initialEntries: ["/me"] }))} />);
    const now = await screen.findByRole("region", { name: "現在" });
    await waitFor(() => expect(fetched.mock.calls.some(([u]) => String(u).includes("/api/public/journey"))).toBe(true));
    await within(now).findByText("今天唱了");
    expect(within(now).queryByText("她在哪裡")).toBeNull();
    expect(now.querySelector('a[href="/world"]')).toBeNull();
  });
});
