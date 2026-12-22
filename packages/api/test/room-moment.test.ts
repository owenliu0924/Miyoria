// The picture of this moment in the room's state: only the newest one offered in this very room, how
// each state of it reads, and nothing for someone she ignores.

import { type Moment, PictureCardsKey } from "@miyoria/play/cards";
import { roomContext } from "@miyoria/types";
import { describe, expect, it } from "vitest";
import { roomState } from "../src/room/state.js";
import type { ApiState } from "../src/state.js";
import { ALICE, BOB, makeRig, T0 } from "./room-rig.js";

const iso = (ms: number) => new Date(ms).toISOString();
const OFFER = {
  id: "m1",
  person: "p-1",
  place: roomContext(ALICE),
  price: 60,
  state: "offered",
  offered_at: iso(T0),
  expires_at: iso(T0 + 600_000),
  copy: null,
} as unknown as Moment;

/** What Alice's room says when `moment` is the newest offered to her. */
function rigWith(moment: Moment | null) {
  const rig = makeRig();
  const latestMoment = (person: string) => (person === moment?.person ? moment : null);
  rig.services.set(PictureCardsKey, { latestMoment });
  const state = rig.state as unknown as ApiState;
  return { rig, of: async (who = ALICE) => (await roomState(state, rig.room, who)).moment };
}

describe("the moment in her room", () => {
  it("is offered with its price and end, to that person's room only", async () => {
    const { of } = rigWith(OFFER);
    const until = OFFER.expires_at;
    expect(await of()).toEqual({ id: "m1", state: "offered", price: 60, until, picture: null });
    expect(await of(BOB)).toBeNull();
    expect(await rigWith(null).of()).toBeNull();
  });

  it("is being drawn once paid, then has the picture", async () => {
    const copy = { picture: null } as Moment["copy"];
    expect((await rigWith({ ...OFFER, state: "bought", copy }).of())?.state).toBe("drawing");
    const picture = { id: "pic 1", title: "一人一半", face_x: 0.4, face_y: 0.3 };
    const done = { ...OFFER, state: "bought", copy: { picture } } as unknown as Moment;
    expect(await rigWith(done).of()).toMatchObject({
      state: "ready",
      picture: { title: "一人一半", image: "/api/member/pictures/pic%201/image", face_x: 0.4 },
    });
  });

  it("says the coins went back, and nothing of one that ran out or is a day old", async () => {
    expect((await rigWith({ ...OFFER, state: "refunded" }).of())?.state).toBe("refunded");
    expect(await rigWith({ ...OFFER, state: "expired" }).of()).toBeNull();
    const { rig, of } = rigWith(OFFER);
    rig.clock.t = T0 + 86_400_001;
    expect(await of()).toBeNull();
  });

  it("is not here when it was offered in a DM, nor for someone she ignores", async () => {
    const place = { platform: "discord", scope: null, channel: "900", kind: "dm" } as const;
    expect(await rigWith({ ...OFFER, place }).of()).toBeNull();
    const { rig, of } = rigWith(OFFER);
    rig.blocked.add("1");
    rig.blocked.add("discord:1");
    expect(await of()).toBeNull();
  });
});
