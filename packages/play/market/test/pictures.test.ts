// The market's pictures (docs/archive/design/v5-play.md §11.5): the lottery's notices (the week, the draw
// or the refund) carry the `lottery` picture above their text with its summary as the alt text;
// `/me lottery` shows the member's own tickets on it. Without a renderer, when it answers nothing,
// throws or is too slow, or when the channel takes no upload, the text card goes alone. A purchase
// never waits for a picture.

import { type CardBlock, CommandRegistry, type CommandReply, Permissions } from "@miyoria/commands";
import type { AccountRef, ContextKey, LotteryPictureData, Pictures } from "@miyoria/types";
import { describe, expect, it } from "vitest";
import { registerCommands } from "../src/commands.js";
import { drawPicture } from "../src/pictures.js";
import { ALICE, BOB, CAROL, DRAW, FakePictures, rig } from "./rig.js";

const ctx: ContextKey = { platform: "discord", scope: "g", channel: "100", kind: "channel" };

const image = (reply: CommandReply | undefined): CardBlock | undefined =>
  reply?.card?.blocks[0]?.type === "image" ? reply.card.blocks[0] : undefined;

describe("a notice without its picture", () => {
  it("is the text card, for no renderer, a null, a throw or a channel without uploads", async () => {
    const bare = await rig();
    await bare.service.tick();
    expect(image(bare.posted[0]?.reply)).toBeUndefined();
    expect(bare.posted[0]?.reply.files).toBeUndefined();
    for (const mode of ["null", "throw"] as const) {
      const pictures = new FakePictures();
      pictures.mode = mode;
      const r = await rig({}, { pictures });
      await r.service.tick();
      expect(pictures.drawn).toHaveLength(1);
      expect(image(r.posted[0]?.reply)).toBeUndefined();
      expect(r.posted[0]?.reply.text).toContain("一張 10");
    }
    // The post with the picture does not go: the same notice goes as text.
    const noUploads = await rig({}, { pictures: new FakePictures(), noUploads: true });
    await noUploads.service.tick();
    expect(noUploads.posted).toHaveLength(1);
    expect(image(noUploads.posted[0]?.reply)).toBeUndefined();
    expect(noUploads.store.weeksIn(["open"])[0]?.notice_message).toBe("m1");
  });

  it("gives up on a renderer that is too slow", async () => {
    const pictures: Pictures = {
      render: () => new Promise(() => undefined),
      forMember: async () => null,
    };
    expect(await drawPicture(pictures, "lottery", {} as LotteryPictureData, 20)).toBeNull();
    expect(await drawPicture(null, "lottery", {} as LotteryPictureData)).toBeNull();
  });
});

describe("the commands' pictures", () => {
  const who = (account: AccountRef, name: string) => ({
    invoker: account,
    invoker_display_name: name,
    context: ctx,
    invoker_is_guild_admin: false,
  });

  it("show the member's own tickets on /me lottery and after a purchase that went through", async () => {
    const pictures = new FakePictures();
    const r = await rig({}, { pictures });
    r.wallet.fund(BOB, 100);
    const registry = new CommandRegistry(Permissions.fromStrings(["discord:2"]));
    registerCommands(registry, () => r.service);
    pictures.mode = "throw";
    const bought = await registry.dispatch({
      path: ["me", "lottery"],
      args: { count: 3 },
      ...who(BOB, "Bob"),
    });
    // Paid, whatever the picture did.
    expect(bought.text).toContain("買了 3 張");
    expect(r.wallet.balanceOf("p-bob")).toBe(70);
    expect(image(bought)).toBeUndefined();
    pictures.mode = "ok";
    const view = await registry.dispatch({ path: ["me", "lottery"], args: {}, ...who(BOB, "Bob") });
    expect(image(view)).toMatchObject({ alt: "lottery 的摘要" });
    expect(view.text).toContain("你有 3 張");
    expect(pictures.drawn.at(-1)?.data).toMatchObject({
      state: "open",
      mine: { tickets: 3 },
      tickets: 3,
      players: 1,
      pot: 30,
    } satisfies Partial<LotteryPictureData>);
  });
});

describe("the lottery's pictures", () => {
  it("go above the week's notice and the draw, and say when it was refunded", async () => {
    const pictures = new FakePictures();
    const r = await rig({}, { pictures });
    await r.service.tick();
    const week = r.posted[0]?.reply;
    expect(week?.card?.title).toBe("每週樂透");
    expect(image(week)).toMatchObject({ alt: "lottery 的摘要" });
    expect(week?.files?.map((x) => x.name)).toEqual(["miyoria-lottery.png"]);
    expect(pictures.drawn[0]?.data).toMatchObject({
      state: "open",
      mine: null,
      ticket_price: 10,
      per_person: 20,
      min_players: 3,
      prize_share: 0.7,
      draw_at: new Date(DRAW).toISOString(),
    });
    for (const a of [ALICE, BOB, CAROL]) {
      r.wallet.fund(a, 100);
      await r.service.buyTickets(a, 2, `k${a.id}`);
    }
    r.dice.push(3);
    r.clock.at = DRAW;
    await r.service.tick();
    const drawn = r.posted.find((p) => p.reply.text.includes("開獎了"))?.reply;
    expect(image(drawn)).toBeDefined();
    const data = pictures.drawn.find((d) => (d.data as LotteryPictureData).state === "drawn");
    expect(data?.data).toMatchObject({
      state: "drawn",
      tickets: 6,
      players: 3,
      pot: 60,
      prize_share: 0.7,
      winners: [{ name: "Bob", prize: 42 }],
    });

    const few = await rig({}, { pictures: new FakePictures() });
    few.wallet.fund(ALICE, 100);
    await few.service.buyTickets(ALICE, 1, "k");
    few.clock.at = DRAW;
    await few.service.tick();
    const refunded = few.posted.find((p) => p.reply.text.includes("不開獎"))?.reply;
    expect(image(refunded)).toBeDefined();
  });
});
