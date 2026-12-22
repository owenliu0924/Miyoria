// The page's states: the scene (a stand-in: jsdom draws nothing), the still page where it cannot be drawn, what a
// member and a visitor may do, and that every way in is away when the Core has no journey.

import type { JourneyHomeThing as Thing } from "@miyoria/contracts/api";
import { createMemoryHistory } from "@tanstack/react-router";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/app/App";
import { createAppRouter } from "@/app/router";
import { mockFetch, renderPage } from "@/test/render";
import { memberDemoAnswer } from "../member-demo/fixtures";
import { journeyAnswers, journeyDemo } from "./demo";
import { insidePath, isInsidePath } from "./path";
import type { SceneOptions, WorldScene } from "./scene";
import type { RoomOptions } from "./scene/inside";
import { arrange, MOST } from "./scene/inside/things";
import WorldPage from "./WorldPage";

const mounted = vi.hoisted(() => ({ options: null as unknown, scene: null as unknown, inRoom: null as unknown, room: null as unknown, fail: false, whole: Promise.resolve() }));
vi.mock("./scene", () => ({
  mountScene: (_canvas: unknown, _journey: unknown, options: unknown) => {
    if (mounted.fail) throw new Error("no WebGL");
    mounted.options = options;
    mounted.scene = { whole: mounted.whole, update: vi.fn(), setMap: vi.fn(), visit: vi.fn(() => true), rest: vi.fn(), info: vi.fn(), dispose: vi.fn() };
    return mounted.scene;
  },
}));
vi.mock("./scene/inside", () => ({
  mountRoom: (_canvas: unknown, _journey: unknown, options: unknown) => {
    mounted.inRoom = options;
    mounted.room = { whole: mounted.whole, update: vi.fn(), hold: vi.fn(), placeOf: () => null, stowed: vi.fn(() => []), info: vi.fn(), dispose: vi.fn() };
    return mounted.room;
  },
}));
const inRoom = () => mounted.inRoom as RoomOptions;
const room = () => mounted.room as Record<"dispose" | "hold" | "stowed", ReturnType<typeof vi.fn>>;
const options = () => mounted.options as SceneOptions;
const scene = () => mounted.scene as WorldScene & { [k in "dispose" | "setMap" | "visit" | "rest"]: ReturnType<typeof vi.fn> };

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
  mounted.options = mounted.scene = mounted.inRoom = mounted.room = null;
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

  it("stays plain until she stands in the picture", async () => {
    webgl();
    answers({ journey: "walking" });
    let come = () => {};
    mounted.whole = new Promise<void>((done) => {
      come = done;
    });
    const { container } = renderPage(<WorldPage />);
    await waitFor(() => expect(mounted.scene).not.toBeNull());
    mounted.whole = Promise.resolve();
    expect(container.querySelector(".world-view")).not.toHaveAttribute("data-ready");
    act(() => come());
    await waitFor(() => expect(container.querySelector(".world-view")).toHaveAttribute("data-ready"));
  });

  it("stands still while one is inside her house, and is not made for a link that leads inside", async () => {
    webgl();
    answers({ journey: "home" });
    const { unmount } = renderPage(<WorldPage />);
    await waitFor(() => expect(mounted.scene).not.toBeNull());
    await userEvent.click(screen.getByRole("button", { name: "進她家" }));
    expect(scene().visit).toHaveBeenCalledWith(true);
    await waitFor(() => expect(scene().rest).toHaveBeenCalledWith(true));
    unmount();
    mounted.scene = null;
    renderPage(<WorldPage inside onInside={vi.fn()} />);
    await waitFor(() => expect(mounted.room).not.toBeNull());
    expect(mounted.scene).toBeNull();
  });
});

describe("inside her house", () => {
  const inside = async (journey: string) => {
    webgl();
    answers({ journey });
    const onInside = vi.fn();
    const page = renderPage(<WorldPage inside onInside={onInside} />);
    await waitFor(() => expect(mounted.room).not.toBeNull());
    return { ...page, onInside };
  };

  it("says what she does, and lets go of the room when it is left", async () => {
    const { onInside, unmount } = await inside("home");
    act(() => inRoom().onDoing("在看窗外"));
    expect(screen.getByText("在看窗外")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "出去" }));
    expect(onInside).toHaveBeenCalledWith(false);
    unmount();
    expect(room().dispose).toHaveBeenCalled();
  });

  it("tells a thing's name, who gave it and the day when it is pressed", async () => {
    await inside("home");
    act(() => inRoom().onPick("t1"));
    expect(room().hold).toHaveBeenLastCalledWith("t1");
    expect(await screen.findByRole("dialog", { name: "橡皮鴨" })).toHaveTextContent("你送的");
    act(() => inRoom().onPick("t2"));
    expect(await screen.findByRole("dialog", { name: "小電風扇" })).toHaveTextContent("一位朋友送的");
    act(() => inRoom().onPick(null));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("has the older things in the chest", async () => {
    await inside("home");
    room().stowed.mockReturnValue(["t5", "t6"]);
    act(() => inRoom().onPick("chest"));
    expect(within(await screen.findByRole("dialog", { name: "她的箱子" })).getAllByRole("listitem")).toHaveLength(2);
  });

  it("lists everything for the keyboard, and leads from a name to the thing", async () => {
    await inside("home");
    await userEvent.click(screen.getByRole("button", { name: "家裡的東西" }));
    const list = within(await screen.findByRole("dialog", { name: "家裡的東西" }));
    const rows = list.getAllByRole("listitem");
    expect(rows).toHaveLength(journeyDemo("home").home.length);
    expect(rows[0]).toHaveTextContent("馬桶吸盤阿貓");
    expect(rows[1]).toHaveTextContent("橡皮鴨你送的");
    expect(rows[2]).toHaveTextContent("一位朋友");
    await userEvent.click(list.getByRole("button", { name: "湯匙" }));
    await waitFor(() => expect(room().hold).toHaveBeenLastCalledWith("t3"));
  });

  it("is a page to read where nothing can be drawn, also while she is out", async () => {
    answers({ journey: "walking" });
    const onInside = vi.fn();
    renderPage(<WorldPage inside onInside={onInside} />);
    expect(await screen.findByText("她出門了")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "家裡的東西" })).getAllByRole("listitem")).toHaveLength(journeyDemo("walking").home.length);
    await userEvent.click(screen.getByRole("button", { name: "出去" }));
    expect(onInside).toHaveBeenCalledWith(false);
  });

  it("is that page too once the room loses the graphics", async () => {
    await inside("home");
    act(() => inRoom().onLost());
    expect(await screen.findByRole("region", { name: "家裡的東西" })).toBeInTheDocument();
  });
});

describe("the address", () => {
  it("knows inside from outside and keeps the rest", () => {
    expect(insidePath("/world", true)).toBe("/world?in");
    expect(insidePath("/world?journey=home", true)).toBe("/world?in&journey=home");
    expect(insidePath("/world?in&journey=home", false)).toBe("/world?journey=home");
    expect(insidePath("/world?in", false)).toBe("/world");
    expect(isInsidePath("/world?in")).toBe(true);
    expect(isInsidePath("/world?journey=in")).toBe(false);
  });

  it("goes in and out again without piling up steps back, and out of a link's inside", async () => {
    answers({ journey: "home" });
    vi.stubGlobal("EventSource", class extends EventTarget { close() {} });
    const history = createMemoryHistory({ initialEntries: ["/me", "/world?in"] });
    render(<App router={createAppRouter(history)} />);
    await userEvent.click(await screen.findByRole("button", { name: "出去" }));
    await waitFor(() => expect(history.location.href).toBe("/world"));
    expect(history.length).toBe(2);
  });
});

describe("where her things stand", () => {
  const thing = (id: number, o: Partial<Thing> = {}): Thing => ({ id: `t${id}`, name: `東西${id}`, form: "parcel", at: "2026-12-01T04:00:00.000Z", by: "阿貓", yours: false, ...o });

  it("gives the known ones their own model and place, but only the first of a name", () => {
    const { out } = arrange([thing(1, { name: "AK47", form: "box" }), thing(2, { name: " ak47 ", form: "box" })]);
    expect(out.map((p) => p.draw)).toEqual(["rifle", "box"]);
  });

  it("puts every thing out or in the chest, no two in one place, and keeps one of each friend in sight", () => {
    const forms = ["parcel", "jar", "drawing", "plush", "box"] as const;
    const many = Array.from({ length: 200 }, (_, i) => thing(i, { form: forms[i % 5] ?? "box", by: i === 199 ? "豆子" : "阿貓" }));
    const { out, chest } = arrange(many);
    expect(out.length + chest.length).toBe(200);
    expect(out.length).toBeLessThanOrEqual(MOST);
    expect(new Set(out.map((p) => p.p.join())).size).toBe(out.length);
    expect(out.some((p) => p.thing.id === "t199")).toBe(true);
    expect(arrange(many).out).toEqual(out);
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
