// A made-up journey for the dev-only demo (`/world?member-demo`, `&journey=<scene>`, a number after it for so many
// things in her house: `home-60`, `nap-4`, `walking-15`) and the page's tests. The finds are the ones the world has,
// as they look; every line and name is invented.

import type { Journey } from "@miyoria/contracts/api";

export const JOURNEY_SCENES = ["walking", "resting", "far", "home", "nap", "asleep", "forest", "start"] as const;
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

type Thing = Journey["home"][number];
/** Name, form, and who gave it: `me` is the reader, `-` somebody not to be named. The first four have their own models. */
const THINGS: readonly (readonly [string, Thing["form"], string])[] = [
  ["馬桶吸盤", "parcel", "阿貓"], ["橡皮鴨", "plush", "me"], ["小電風扇", "box", "-"], ["湯匙", "parcel", "豆子"], ["鬧鐘", "box", "阿貓"], ["游泳圈", "parcel", "me"], ["計算機", "box", "-"],
  ["一罐星星糖", "jar", "小雨"], ["一張海的照片", "drawing", "阿哲"], ["小熊布偶", "plush", "米果"], ["梅子醬", "jar", "阿貓"], ["神祕包裹", "parcel", "-"], ["家裡的貓", "drawing", "豆子"], ["企鵝娃娃", "plush", "小雨"], ["拼圖(少一片)", "box", "阿哲"],
  ["兔子布偶", "plush", "米果"], ["玻璃彈珠", "jar", "豆子"], ["月亮的畫", "drawing", "me"], ["收音機", "box", "阿貓"], ["鯊魚抱枕", "plush", "阿哲"], ["一碗熱湯麵的畫", "drawing", "小雨"], ["鈕扣收藏", "jar", "-"], ["防曬乳", "parcel", "米果"], ["舊相機", "box", "豆子"], ["南部的空氣", "jar", "阿哲"],
  ["貓咪布偶", "plush", "阿貓"], ["夏天", "drawing", "小雨"], ["延長線", "box", "me"], ["蜂蜜", "jar", "米果"], ["集點卡", "drawing", "-"], ["雨鞋", "parcel", "豆子"], ["青蛙布偶", "plush", "阿哲"], ["骰子", "box", "小雨"], ["貝殼", "jar", "阿貓"], ["雪山", "drawing", "米果"],
  ["暖暖包", "parcel", "me"], ["耳機", "box", "豆子"], ["襪子一隻", "parcel", "-"], ["草莓果醬", "jar", "阿哲"], ["一朵花", "drawing", "阿貓"], ["氣泡紙", "parcel", "小雨"], ["恐龍布偶", "plush", "米果"], ["遙控器", "box", "豆子"], ["會動的畫", "drawing", "-"], ["海苔醬", "jar", "me"],
  ["沒中的樂透", "parcel", "阿哲"], ["積木", "box", "阿貓"], ["松果", "jar", "小雨"], ["折疊傘", "parcel", "米果"], ["小章魚", "plush", "豆子"], ["星期五", "drawing", "阿哲"], ["茶葉", "jar", "-"], ["螺絲起子", "box", "阿貓"], ["一袋葉子", "parcel", "小雨"], ["石頭收藏", "box", "me"], ["餅乾屑", "jar", "米果"], ["晚安", "drawing", "豆子"], ["空盒子", "box", "阿哲"], ["小雞", "plush", "阿貓"], ["毛線", "parcel", "小雨"],
];
const MODELLED: readonly (readonly [string, Thing["form"], string])[] = [["用10塊白飯做成的寵物項圈", "box", "阿貓"], ["時髦家豪口罩", "parcel", "me"], ["AK47", "box", "豆子"], ["親手作的白飯戒指", "parcel", "-"]];
const homeOf = (list: typeof THINGS): Thing[] =>
  list.map(([name, form, who], i) => ({ id: `t${i}`, name, form, at: ago((3 + i * 1.6) * 24 * HOUR), by: who === "me" ? "小鯨" : who === "-" ? null : who, yours: who === "me" }));
/** `many` things, the ones with a model of their own first. */
const homeWith = (many: number) => homeOf([...MODELLED, ...THINGS].slice(0, many));
const HOME = homeOf(THINGS.slice(0, 7));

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
    case "nap":
      return { ...journeyDemo("home"), sleeping: true, pause: "night" };
    case "asleep":
      return at(18, { sleeping: true, pause: "night" });
    case "forest":
      return at(61, { walking: true, next_km: 61.2 });
    case "start":
      return at(1.2, { walking: true, next_km: 1.5, today_km: 1.2 });
  }
}

/** The two routes over one journey. */
export function journeyAnswers(scene?: string | null) {
  const [name, many] = scene?.split("-") ?? [];
  const at = journeyDemo(JOURNEY_SCENES.find((s) => s === name));
  const journey = many === undefined ? at : { ...at, home: homeWith(Number(many) || 0) };
  return (path: string): { body: Journey } | undefined =>
    path === "/api/public/journey" || path === "/api/member/journey" ? { body: journey } : undefined;
}
