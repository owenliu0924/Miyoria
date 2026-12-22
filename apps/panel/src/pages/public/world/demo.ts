// A made-up journey for the dev-only demo (`/world?member-demo`, `&journey=<scene>`) and the page's tests. The
// things are the ones the world has, as they look; every line and name is invented.

import type { Journey, MemberJourney } from "@miyoria/contracts/api";

export const JOURNEY_SCENES = ["walking", "resting", "far", "home", "asleep", "forest", "start"] as const;
export type JourneyScene = (typeof JOURNEY_SCENES)[number];

const HOUR = 3_600_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const day = (n: number) => ago(n * 24 * HOUR).slice(0, 10);

/** A child's drawing of the sledge, as a picture she drew would come. */
const DRAWING = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 220" fill="none" stroke="#4a4f66" stroke-width="4" stroke-linecap="round"><rect width="320" height="220" fill="#fdfbf6" stroke="none"/><path d="M58 142q70 6 150-2 34-4 36-34-2-16-16-10M76 118l126-6M84 128l118-5M92 140l-4-20M146 140l-3-24M196 136l-4-24"/><path d="M242 100q26 34 48 30" stroke="#a8745c" stroke-width="3"/><path d="M20 164q60-22 120-8t160-8M34 186q90-14 240-4" stroke="#9db4d6"/><path d="M150 84q10-22 30-14 18-10 24 10" stroke="#9db4d6"/></svg>',
)}`;

const FINDS: Journey["finds"] = [
  { id: "pole", km: 4, title: "一根木桿", at: ago(76 * HOUR), said: "靠著它休息了一下。走的時候有跟它說再見,它沒有回。", picture: null },
  { id: "sledge", km: 6, title: "半埋的雪橇", at: ago(75 * HOUR), said: "想把它拉走,拉了十分鐘,動了一公分。那一公分是我的。", picture: DRAWING },
  { id: "crack", km: 13, title: "凍住的裂縫", at: ago(52 * HOUR), said: "趴下來看,冰好藍。然後尾巴黏住了。", picture: null },
  { id: "pole-2", km: 18, title: "第二根木桿", at: ago(50 * HOUR), said: "跟第一根一樣有紅漆。有人在帶路嗎?", picture: null },
  { id: "glove", km: 27, title: "一隻手套", at: ago(30 * HOUR), said: "左手的,大得離譜。我現在缺一隻右手的。", picture: null },
  { id: "chair", km: 35, title: "一張椅子", at: ago(27 * HOUR), said: "幫它掃了雪,坐了很久。", picture: null },
  { id: "cone", km: 44, title: "一顆松果", at: ago(8 * HOUR), said: null, picture: null },
  { id: "lone-tree", km: 53, title: "一棵小雲杉", at: ago(6 * HOUR), said: "跟它說它的同學在前面。", picture: null },
  { id: "forest", km: 60, title: "雪森林", at: ago(4 * HOUR), said: "風一進來就停了。好高。", picture: null },
  { id: "loud-snow", km: 61, title: "會掉的雪", at: ago(3 * HOUR), said: "我只是喊了一聲,整團雪就掉在我頭上。", picture: null },
];

const THINGS = [
  ["umbrella", "折疊傘"], ["spoon", "湯匙"], ["rubber-duck", "橡皮鴨"], ["heat-pack", "暖暖包"], ["bubble-wrap", "氣泡紙"], ["plunger", "馬桶吸盤"],
  ["fan", "小電風扇"], ["sunscreen", "防曬乳"], ["swim-ring", "游泳圈"], ["alarm-clock", "鬧鐘"], ["calculator", "計算機"], ["socks", "襪子"],
].map(([id = "", name = ""]) => ({ id, name }));

const HOME: Journey["home"] = [
  { id: "plunger", name: "馬桶吸盤", at: ago(5 * 24 * HOUR), by: "阿貓", yours: false },
  { id: "rubber-duck", name: "橡皮鴨", at: ago(5 * 24 * HOUR), by: "小鯨", yours: true },
  { id: "fan", name: "小電風扇", at: ago(9 * 24 * HOUR), by: null, yours: false },
  { id: "spoon", name: "湯匙", at: ago(9 * 24 * HOUR), by: "豆子", yours: false },
  { id: "alarm-clock", name: "鬧鐘", at: ago(16 * 24 * HOUR), by: "阿貓", yours: false },
  { id: "swim-ring", name: "游泳圈", at: ago(16 * 24 * HOUR), by: "小鯨", yours: true },
  { id: "calculator", name: "計算機", at: ago(23 * 24 * HOUR), by: null, yours: false },
];

export function journeyDemo(scene: JourneyScene = "walking"): Journey {
  const at = (km: number, more: Partial<Journey>): Journey => {
    const finds = FINDS.filter((f) => f.km <= km);
    return {
      place: km === 0 ? "home" : km < 60 ? "field" : "forest",
      km,
      walking: false,
      heading: km === 0 ? null : "north",
      km_per_hour: 3,
      next_km: null,
      at: ago(0),
      sleeping: false,
      pause: null,
      forest_km: 60,
      today_km: 5.4,
      finds,
      unknown: 12 - finds.length,
      diary: [
        { day: day(1), text: "今天走了九公里,都是雪。裂縫那邊的冰是藍色的,尾巴黏在上面,花了一點時間。" },
        { day: day(2), text: "找到一台雪橇。它不想走。" },
        { day: day(3), text: "出門了。沒有跟大家說。" },
      ],
      carrying: [
        { id: "umbrella", name: "折疊傘", yours: false },
        { id: "socks", name: "襪子", yours: false },
      ],
      home: HOME,
      ...more,
    };
  };
  switch (scene) {
    case "walking":
      return at(12.4, { walking: true, next_km: 12.7 });
    case "resting":
      return at(6, { pause: "resting", today_km: 2.1 });
    case "far":
      return at(35.6, { walking: true, next_km: 35.9 });
    case "home":
      return { ...at(0, { today_km: 3.2, carrying: [] }), finds: FINDS.slice(0, 2), unknown: 10 };
    case "asleep":
      return at(18, { sleeping: true, pause: "night" });
    case "forest":
      return at(61, { walking: true, next_km: 61.2 });
    case "start":
      return at(1.2, { walking: true, next_km: 1.5, today_km: 1.2 });
  }
}

/** The three routes over one journey: a gift goes into her bag, once. */
export function journeyAnswers(scene?: string | null) {
  const known = JOURNEY_SCENES.find((s) => s === scene);
  let mine: MemberJourney = { ...journeyDemo(known), gift: { can: true, why: null, things: THINGS } };
  return (path: string, body: unknown): { status?: number; body: unknown } | undefined => {
    if (path === "/api/public/journey") {
      const { gift: _gift, ...all } = mine;
      return { body: all };
    }
    if (path === "/api/member/journey") return { body: mine };
    if (path === "/api/member/journey/gift") {
      const thing = THINGS.find((t) => t.id === (body as { id?: string } | undefined)?.id);
      if (!thing) return { status: 404, body: { error: "沒有這樣東西" } };
      mine = {
        ...mine,
        carrying: [...mine.carrying, { ...thing, yours: true }],
        gift: { ...mine.gift, can: false, why: "這一趟你已經給過她東西了" },
      };
      return { body: mine };
    }
    return undefined;
  };
}
