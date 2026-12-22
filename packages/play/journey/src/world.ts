// What there is in the snowfield, fixed by the program: the things on the way north, each where it is
// and as it looks (nobody here knows more of them), and what people can give her for the road.

/** Something that lies on the way north. */
export interface Find {
  id: string;
  km: number;
  title: string;
  /** What she sees, for her words and her drawing. */
  look: string;
  /** Words only somebody who found it would use (`check.ts`). */
  words: readonly string[];
}

/** Where the forest begins, and how far north the world is known. */
export const FOREST_KM = 60;
export const END_KM = 64;
export const FOREST_ID = "forest";

/** By distance. */
export const FINDS: readonly Find[] = [
  {
    id: "pole",
    km: 4,
    title: "一根木桿",
    look: "一根立在雪裡的木桿,上面有一圈褪色的紅漆",
    words: ["木桿", "桿子", "紅漆"],
  },
  {
    id: "sledge",
    km: 6,
    title: "半埋的雪橇",
    look: "一台半埋在雪裡的舊雪橇,繩子還在",
    words: ["雪橇"],
  },
  {
    id: "crack",
    km: 13,
    title: "凍住的裂縫",
    look: "一條凍住的裂縫,像一條河,冰是深藍色的",
    words: ["裂縫"],
  },
  {
    id: "pole-2",
    km: 18,
    title: "第二根木桿",
    look: "又一根木桿,跟第一根一樣有一圈褪色的紅漆",
    words: ["第二根"],
  },
  {
    id: "glove",
    km: 27,
    title: "一隻手套",
    look: "一隻左手的手套,大得離譜,只有一隻",
    words: ["手套"],
  },
  {
    id: "chair",
    km: 35,
    title: "一張椅子",
    look: "一張椅子,面向北邊,旁邊什麼都沒有",
    words: ["椅子"],
  },
  {
    id: "cone",
    km: 44,
    title: "一顆松果",
    look: "一顆被風吹來的松果",
    words: ["松果", "樹"],
  },
  {
    id: "lone-tree",
    km: 53,
    title: "一棵小雲杉",
    look: "一棵孤單的小雲杉,附近沒有別的樹",
    words: ["雲杉", "樹"],
  },
  {
    id: FOREST_ID,
    km: FOREST_KM,
    title: "雪森林",
    look: "一片又高又密的雪森林的邊邊,風一進去就停了",
    words: ["森林", "樹"],
  },
  {
    id: "loud-snow",
    km: 61,
    title: "會掉的雪",
    look: "在森林裡大聲說話,樹枝上的雪就掉到頭上",
    words: [],
  },
  {
    id: "footprints",
    km: 62,
    title: "一行腳印",
    look: "只有一行腳印,走到一棵樹前面就沒了",
    words: ["別人的腳印", "一行腳印", "誰的腳印"],
  },
  {
    id: "clearing",
    km: END_KM,
    title: "一塊空地",
    look: "森林中間的一塊空地,剛好看得到一圈天空",
    words: [],
  },
];

export const findOf = (id: string): Find | null => FINDS.find((f) => f.id === id) ?? null;

export interface Thing {
  id: string;
  name: string;
}

/** What people can give her for the road; each goes along once a trip. */
export const THINGS: readonly Thing[] = [
  { id: "umbrella", name: "折疊傘" },
  { id: "spoon", name: "湯匙" },
  { id: "rubber-duck", name: "橡皮鴨" },
  { id: "heat-pack", name: "暖暖包" },
  { id: "bubble-wrap", name: "氣泡紙" },
  { id: "plunger", name: "馬桶吸盤" },
  { id: "fan", name: "小電風扇" },
  { id: "sunscreen", name: "防曬乳" },
  { id: "swim-ring", name: "游泳圈" },
  { id: "alarm-clock", name: "鬧鐘" },
  { id: "calculator", name: "計算機" },
  { id: "socks", name: "襪子" },
];

export const thingName = (id: string): string => THINGS.find((t) => t.id === id)?.name ?? id;
