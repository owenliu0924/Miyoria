import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminPicture } from "@miyoria/contracts/api";
import { mockFetch, renderPage } from "@/test/render";
import { PicturesPage } from "./PicturesPage";

const picture = (id: string, number: number, over: Partial<AdminPicture> = {}): AdminPicture => ({
  id,
  stars: 3,
  title: `圖${id}`,
  kind: "daily",
  number,
  happened_at: null,
  face_x: 0.5,
  face_y: 0.3,
  state: "review",
  form: {},
  created_at: "2026-12-20T00:00:00Z",
  ...over,
});

/** A Core with these pictures; `refuse` is the sentence of a 400 on any change. */
function core(pictures: AdminPicture[], refuse?: string) {
  const pool = [...pictures];
  const sent: unknown[] = [];
  const fetch = mockFetch((method, url, body) => {
    if (url.pathname.endsWith("/image")) return { text: "png", headers: { "content-type": "image/png" } };
    if (url.pathname === "/api/pictures/import") {
      return { body: { imported: [picture("new", 9)], problems: [{ file: "bad.png", problem: "圖太小了" }] } };
    }
    if (url.pathname === "/api/pictures" && method === "GET") return { body: { pictures: pool } };
    if (method === "PATCH") {
      sent.push(body);
      if (refuse) return { status: 400, body: { error: refuse } };
      const i = pool.findIndex((p) => url.pathname === `/api/pictures/${p.id}`);
      pool[i] = { ...(pool[i] as AdminPicture), ...(body as Partial<AdminPicture>) };
      return { body: pool[i] };
    }
    return undefined;
  });
  return { fetch, sent };
}

const open = async (name: RegExp) => {
  await userEvent.click(await screen.findByRole("button", { name }));
  return within(await screen.findByRole("dialog"));
};

describe("Pictures", () => {
  beforeEach(() => {
    // jsdom has no object URLs.
    URL.createObjectURL = vi.fn(() => "blob:picture");
    URL.revokeObjectURL = vi.fn();
  });

  it("counts each state, lets one in and opens the next waiting one", async () => {
    const { sent } = core([picture("a", 1), picture("b", 2), picture("c", 3, { state: "approved" })]);
    renderPage(<PicturesPage />);
    expect(await screen.findByRole("radio", { name: "待看 2" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "可以抽 1" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "收起來 0" })).toBeInTheDocument();

    const dialog = await open(/打開 No\.01/);
    expect(dialog.getByRole("button", { name: "儲存" })).toBeDisabled();
    await userEvent.click(dialog.getByRole("button", { name: "放進卡池" }));
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveTextContent("No.02"));
    expect(sent).toEqual([{ state: "approved" }]);
    expect(screen.getByRole("radio", { name: "可以抽 2", hidden: true })).toBeInTheDocument();
  });

  it("lets every waiting one in at once", async () => {
    const { sent } = core([picture("a", 1), picture("b", 2), picture("c", 3, { state: "retired" })]);
    renderPage(<PicturesPage />);
    await userEvent.click(await screen.findByRole("button", { name: "全部放進卡池" }));
    expect(await screen.findByRole("radio", { name: "可以抽 2" })).toBeInTheDocument();
    expect(sent).toEqual([{ state: "approved" }, { state: "approved" }]);
    expect(screen.queryByRole("button", { name: "全部放進卡池" })).toBeNull();
  });

  it("moves between pictures with the arrow keys", async () => {
    core([picture("a", 1), picture("b", 2)]);
    renderPage(<PicturesPage />);
    await open(/打開 No\.01/);
    await userEvent.keyboard("{ArrowRight}");
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveTextContent("No.02"));
    await userEvent.keyboard("{ArrowLeft}");
    await waitFor(() => expect(screen.getByRole("dialog")).toHaveTextContent("No.01"));
  });

  it("shows the Core's sentence when it will not let one in", async () => {
    core([picture("a", 1, { stars: 4 })], "四星要填發生的日子才能核可");
    renderPage(<PicturesPage />);
    const dialog = await open(/打開 No\.01/);
    await userEvent.click(dialog.getByRole("button", { name: "放進卡池" }));
    expect(await dialog.findByRole("alert")).toHaveTextContent("四星要填發生的日子才能核可");
    expect(screen.getByRole("dialog")).toHaveTextContent("No.01");
  });

  it("sets her face where the picture is clicked and saves it", async () => {
    const { sent } = core([picture("a", 1)]);
    renderPage(<PicturesPage />);
    const dialog = await open(/打開 No\.01/);
    const target = await dialog.findByRole("button", { name: "點一下標出她的臉" });
    target.getBoundingClientRect = () => ({ left: 100, top: 50, width: 200, height: 400 }) as DOMRect;
    fireEvent.click(target, { clientX: 150, clientY: 150 });
    expect(dialog.getByTestId("face-marker")).toHaveStyle({ left: "25%", top: "25%" });
    await userEvent.click(dialog.getByRole("button", { name: "儲存" }));
    await waitFor(() => expect(sent).toEqual([{ face_x: 0.25, face_y: 0.25 }]));
  });

  it("imports and lists what stayed behind", async () => {
    core([]);
    renderPage(<PicturesPage />);
    expect(await screen.findByText("沒有待看的圖")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "匯入" }));
    expect(await screen.findByText("匯入了 1 張")).toBeInTheDocument();
    const problems = screen.getByRole("list", { name: "沒匯入的檔案" });
    expect(problems).toHaveTextContent("bad.png");
    expect(problems).toHaveTextContent("圖太小了");
  });

  it("is read only for an account that cannot write", async () => {
    core([picture("a", 1)]);
    renderPage(<PicturesPage />, { session: { session: { method: "token", user: null, permissions: { write: false } }, logout: () => {} } });
    expect(await screen.findByRole("button", { name: /匯入/ })).toBeDisabled();
    const dialog = await open(/打開 No\.01/);
    expect(dialog.getByRole("button", { name: "放進卡池" })).toBeDisabled();
    expect(dialog.getByRole("button", { name: "收起來" })).toBeDisabled();
    expect(dialog.getByLabelText("名稱")).toBeDisabled();
  });
});
