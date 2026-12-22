// Made-up pictures for the dev-only member demo (`../member-demo/demo.ts`) and the tests. Their images
// come from whatever `MIYORIA_CORE_URL` points the dev server at; without one the places stay blank.

import type { CardPicture, DrawnPicture, MemberPictures, OwnedPicture, PictureOdds } from "@miyoria/contracts/api";

const picture = (id: string, stars: CardPicture["stars"], kind: CardPicture["kind"], number: number, title: string, happened_at: string | null = null): CardPicture => ({
  id,
  stars,
  kind,
  number,
  title,
  happened_at,
  face_x: 0.5,
  face_y: 0.35,
});
const have = (p: CardPicture, count: number): OwnedPicture => ({ ...p, count, last_at: "2026-12-20T12:00:00Z" });

const VACUUM = picture("p-vacuum", 3, "daily", 1, "跟吸塵器吵架");
const CLAW = picture("p-claw", 4, "moment", 1, "最後一枚硬幣", "2026-12-18");
const CAKE = picture("p-cake", 5, "own", 3, "留給你的那一塊");
const SNOWMAN = picture("p-snowman", 3, "trip", 4, "它比我先到");

export function picturesDemo() {
  let mine: MemberPictures = {
    open: true,
    price: 15,
    per_day: 5,
    left: 4,
    to4: 6,
    to5: 21,
    balance: 240,
    pictures: [have(CLAW, 1), have(VACUUM, 5), have(CAKE, 1)],
    drawing: [{ serial: "MYR-DEMO-0000-0001", stars: 5, created_at: "2026-12-22T04:00:00Z" }],
    slots: [
      { ...VACUUM, owned: true },
      { id: "s2", stars: 3 as const, kind: "daily" as const, number: 2, owned: false },
      { id: "s3", stars: 3 as const, kind: "daily" as const, number: 3, owned: false },
      { ...SNOWMAN, owned: false },
      { id: "s5", stars: 3 as const, kind: "trip" as const, number: 5, owned: false },
      { ...CLAW, owned: true },
      { id: "s7", stars: 4 as const, kind: "moment" as const, number: 2, owned: false },
    ].map(({ id, stars, kind, number, owned }) => ({ id, stars, kind, number, owned })) as MemberPictures["slots"],
  };
  const odds: PictureOdds = {
    open: true,
    price: 15,
    per_day: 5,
    stars: [
      { stars: 3, percent: 75, shown: "75.00" },
      { stars: 4, percent: 20, shown: "20.00" },
      { stars: 5, percent: 5, shown: "5.00" },
    ],
    guarantee4: { within: 10, stars: [{ stars: 4, percent: 80, shown: "80.00" }, { stars: 5, percent: 20, shown: "20.00" }] },
    guarantee5: { within: 30 },
  };
  const give = (p: CardPicture) => {
    mine = { ...mine, pictures: [have(p, 1), ...mine.pictures.filter((o) => o.id !== p.id)], slots: mine.slots.map((s) => (s.id === p.id ? { ...s, owned: true } : s)) };
  };
  return (path: string, body: unknown): { status?: number; body?: unknown } | undefined => {
    if (path === "/api/public/pictures/odds") return { body: odds };
    if (path === "/api/member/pictures") return { body: mine };
    if (path === "/api/member/pictures/draw") {
      if (mine.left === 0) return { status: 429, body: { error: "今天抽完了,明天再來" } };
      give(SNOWMAN);
      mine = { ...mine, left: mine.left - 1, balance: (mine.balance ?? 0) - mine.price };
      return { body: { serial: "MYR-DEMO-0000-0002", stars: 3, picture: SNOWMAN, charged: mine.price, balance: mine.balance } satisfies DrawnPicture };
    }
    if (path === "/api/member/pictures/exchange") {
      const { want } = body as { want: string };
      const slot = mine.slots.find((s) => s.id === want);
      if (!slot) return { status: 409, body: { error: "這張不能換" } };
      const got = picture(slot.id, slot.stars, slot.kind, slot.number, "新換來的");
      mine = { ...mine, pictures: mine.pictures.map((p) => (p.id === VACUUM.id ? { ...p, count: p.count - 3 } : p)) };
      give(got);
      return { body: { serial: "MYR-DEMO-0000-0003", stars: 3, picture: got, charged: 0, balance: null } satisfies DrawnPicture };
    }
    return undefined;
  };
}
