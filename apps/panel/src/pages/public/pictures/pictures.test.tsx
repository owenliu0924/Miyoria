// 抽卡 and 收藏 on the member page, against the made-up pictures of `demo.ts`.

import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mockFetch, renderPage } from "@/test/render";
import { DrawSection } from "./DrawSection";
import { picturesDemo } from "./demo";
import { Gallery } from "./Gallery";

function page(over?: (path: string) => { status?: number; body?: unknown } | undefined) {
  const demo = picturesDemo();
  const calls: { path: string; body: unknown }[] = [];
  mockFetch((method, url, body) => {
    if (method === "POST") calls.push({ path: url.pathname, body });
    return over?.(url.pathname) ?? demo(url.pathname, body);
  });
  renderPage(
    <>
      <DrawSection />
      <Gallery />
    </>,
  );
  return calls;
}

beforeEach(() => {
  // Standing still: jsdom has no canvas and no animation to wait for.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("reduce"), media: query, addEventListener() {}, removeEventListener() {} }));
});

describe("drawing a card", () => {
  it("pays once per press, shows the card and counts the draw", async () => {
    const calls = page();
    await userEvent.click(await screen.findByRole("button", { name: /抽一張/ }));
    const stage = await screen.findByRole("dialog", { name: "它比我先到" });
    expect(within(stage).getByRole("link", { name: "下載" })).toHaveAttribute("href", "/api/member/pictures/p-snowman/image?download=1");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.body).toEqual({ key: expect.stringMatching(/^[\w:.-]{8,128}$/) });
    await userEvent.click(within(stage).getByRole("button", { name: "關閉" }));
    expect(await screen.findByRole("button", { name: /抽一張/ })).toBeEnabled();
    expect(screen.queryByText(/今天還能抽/)).toBeNull();
  });

  it("does not ask when the coins or the day do not allow it", async () => {
    const demo = picturesDemo()("/api/member/pictures", null)?.body as object;
    page((path) => (path === "/api/member/pictures" ? { body: { ...demo, balance: 9 } } : undefined));
    expect(await screen.findByText(/還差 6/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /抽一張/ })).toBeDisabled();
  });

  it("counts the day down where the Core has a limit", async () => {
    const demo = picturesDemo()("/api/member/pictures", null)?.body as object;
    page((path) => (path === "/api/member/pictures" ? { body: { ...demo, per_day: 5, left: 3 } } : undefined));
    expect(await screen.findByText("今天還能抽 3 / 5 張")).toBeInTheDocument();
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
    await waitFor(() => expect(calls).toEqual([{ path: "/api/member/pictures/exchange", body: { picture: "p-vacuum", want: "s2" } }]));
    expect(await screen.findByRole("dialog", { name: "新換來的" })).toBeInTheDocument();
  });
});
