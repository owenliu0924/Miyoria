// Made-up pictures for the dev-only member demo (`../member-demo/demo.ts`) and the tests. Their images
// come from whatever `MIYORIA_CORE_URL` points the dev server at; without one the places stay blank.
// In the demo `?cards=` picks another state: `ready`, `paused`, `late`, `short` (of coins) or `new`
// (nothing yet, and no four-star pictures).

import type { CardPicture, DrawnPicture, DrawnPictures, DrawPictureRequest, MemberPictures, OwnedPicture, PictureHistory, PictureOdds } from "@miyoria/contracts/api";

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
/** What the deck holds besides those. */
const NIGHT = picture("p-night", 3, "daily", 2, "半夜的冰箱");
const BED = picture("p-bed", 3, "daily", 3, "再五分鐘");
const WALK = picture("p-snow2", 3, "trip", 5, "雪裡的腳印");
const PARTY = picture("p-game", 4, "moment", 2, "那場沒有人贏", "2026-12-12");
const NEW = picture("p-new", 5, "own", 4, "只有你看得到的尾巴");

/** How long she takes here, so that nobody has to wait to see it. */
const DRAWING_MS = 25_000;

export function picturesDemo(state?: string) {
  const deck = [VACUUM, NIGHT, CLAW, BED, SNOWMAN, WALK, null, VACUUM, PARTY, NIGHT];
  const no4 = state === "new";
  const slot = ({ id, stars, kind, number }: CardPicture, owned: boolean) => ({ id, stars: stars as 3 | 4, kind, number, owned });
  let mine: MemberPictures = {
    open: true,
    paused: state === "paused",
    price: 15,
    per_day: null,
    left: null,
    to4: no4 ? null : 6,
    to5: 21,
    balance: state === "short" ? 9 : 640,
    pictures: no4 ? [] : [have(CLAW, 1), have(VACUUM, 5), have(CAKE, 1)],
    drawing: state === "paused" || state === "late" ? [{ serial: "MYR-DEMO-0000-0001", stars: 5, created_at: "2026-12-22T04:00:00Z", started_at: null, ahead: 0, late: state === "late" }] : [],
    ready: [],
    featured: SNOWMAN,
    slots: [
      slot(VACUUM, !no4),
      slot(NIGHT, false),
      slot(BED, false),
      slot(SNOWMAN, false),
      slot(WALK, false),
      ...(no4 ? [] : [slot(CLAW, true), slot(PARTY, false)]),
    ],
  };
  const odds: PictureOdds = {
    open: true,
    price: 15,
    per_day: null,
    stars: [
      { stars: 3, percent: no4 ? 95 : 75, shown: no4 ? "95.00" : "75.00" },
      { stars: 4, percent: no4 ? 0 : 20, shown: no4 ? "0.00" : "20.00" },
      { stars: 5, percent: 5, shown: "5.00" },
    ],
    guarantee4: no4 ? null : { within: 10, stars: [{ stars: 4, percent: 80, shown: "80.00" }, { stars: 5, percent: 20, shown: "20.00" }] },
    guarantee5: { within: 30 },
  };
  const history: PictureHistory["cards"] = no4
    ? []
    : [CAKE, VACUUM, CLAW, VACUUM].map((p, i) => ({ serial: `MYR-DEMO-000${i}-HIST`, stars: p.stars, title: p.title, got_at: `2026-12-2${0}T12:0${i}:00Z` }));
  let serial = 1;
  const nextSerial = () => {
    serial += 1;
    return `MYR-DEMO-0000-${String(serial).padStart(4, "0")}`;
  };
  const give = (p: CardPicture) => {
    const had = mine.pictures.find((o) => o.id === p.id);
    mine = {
      ...mine,
      pictures: [have(p, (had?.count ?? 0) + 1), ...mine.pictures.filter((o) => o.id !== p.id)],
      slots: mine.slots.map((s) => (s.id === p.id ? { ...s, owned: true } : s)),
    };
  };
  const finish = (at: string) => {
    give(NEW);
    mine = { ...mine, drawing: mine.drawing.filter((d) => d.serial !== at), ready: [...mine.ready, { serial: at, picture: NEW }] };
  };
  if (state === "ready") finish("MYR-DEMO-0000-0001");
  let drawn = 4;
  const draw = (): DrawnPictures["cards"][number] => {
    const p = deck[drawn++ % deck.length];
    const s = nextSerial();
    history.unshift({ serial: s, stars: p?.stars ?? 5, title: p?.title ?? null, got_at: new Date().toISOString() });
    if (!p) {
      const now = new Date().toISOString();
      mine = { ...mine, drawing: [{ serial: s, stars: 5, created_at: now, started_at: null, ahead: 0, late: false }, ...mine.drawing] };
      setTimeout(() => finish(s), DRAWING_MS);
      return { serial: s, stars: 5, picture: null, is_new: true };
    }
    const is_new = !mine.pictures.some((o) => o.id === p.id);
    give(p);
    return { serial: s, stars: p.stars, picture: p, is_new };
  };
  return (path: string, body: unknown): { status?: number; body?: unknown } | undefined => {
    if (path === "/api/public/pictures/odds") return { body: odds };
    if (path === "/api/member/pictures") return { body: mine };
    if (path === "/api/member/pictures/history") return { body: { cards: history } satisfies PictureHistory };
    if (path === "/api/member/pictures/draws") {
      const { count = 1 } = body as DrawPictureRequest;
      const cards = Array.from({ length: count }, draw);
      const charged = mine.price * count;
      mine = { ...mine, balance: (mine.balance ?? 0) - charged };
      return { body: { cards, charged, balance: mine.balance, mine } satisfies DrawnPictures };
    }
    const opened = /^\/api\/member\/pictures\/copies\/([^/]+)\/open$/.exec(path)?.[1];
    if (opened) {
      mine = { ...mine, ready: mine.ready.filter((r) => r.serial !== opened) };
      return { body: mine };
    }
    if (path === "/api/member/pictures/exchange") {
      const { want } = body as { want: string };
      const got = [NIGHT, BED, SNOWMAN, WALK].find((p) => p.id === want);
      if (!got) return { status: 409, body: { error: "這張不能換" } };
      mine = { ...mine, pictures: mine.pictures.map((p) => (p.id === VACUUM.id ? { ...p, count: p.count - 3 } : p)) };
      give(got);
      return { body: { serial: nextSerial(), stars: 3, picture: got, charged: 0, balance: null } satisfies DrawnPicture };
    }
    return undefined;
  };
}
