// The picture of a card, from a small form: she says what happens in it, and everything that must
// stay the same (her looks, the style, the light and its colours, the camera, the negative) is fixed
// here. She never writes a prompt; `formProblems` says what to change in words she can act on.
//
// Found by trying (2026-12): a colour named for closed eyes opens them, a hand that is told nothing
// goes wrong, words of praise make every picture the same, and lettering never comes out.

import { z } from "zod";

/** What her face does. Her eyes' colour is only said when they are open. */
const FACES = {
  guilty: "both cheeks tense, eyebrows raised, wide guilty sky-blue eyes sliding away to one side",
  bored: "eyelids half lowered over sky-blue eyes, mouth pulled into a flat line",
  smug: "chin lifted, one eyebrow up, narrowed sky-blue eyes and a crooked, pleased little smile",
  panic:
    "round, shrunken sky-blue eyes, mouth open in a wobbly line, a drop of sweat on her temple",
  pout: "cheeks puffed out, eyebrows knitted, sky-blue eyes glaring sideways",
  teary: "sky-blue eyes brimming with tears, lower lip trembling",
  shocked: "sky-blue eyes wide open, mouth fallen open, eyebrows high",
  bliss: "eyes squeezed shut in delight, cheeks pink and full, a wide happy smile",
  asleep: "both eyes fully closed, mouth slightly open, a thread of drool at its corner",
} as const;

/** The light of the picture, and the few colours that go with it. */
const LIGHTS = {
  fridge: {
    words:
      "The open refrigerator behind her is the only light in the room; it is cold and pale, hits her cheek and shoulders, and leaves the rest in flat blue-black shadow",
    colours: "ink blue, cold mint and off-white",
  },
  paper_lamp: {
    words:
      "A single paper lamp behind her lights the edges of her hair and shoulders, and the rest of the room falls into brown shadow",
    colours: "tobacco brown, dull olive and cream, her blue hair the only cool colour",
  },
  monitor: {
    words:
      "A computer monitor outside the frame is the only light; it falls on her face from one side and leaves the room behind her dark",
    colours: "deep navy, grey violet and pale cyan",
  },
  morning: {
    words:
      "The first grey-blue light of morning comes through a wide window behind her and falls softly on her hair",
    colours: "slate blue, dusty violet and pale peach",
  },
  afternoon: {
    words:
      "Low afternoon sun comes in from one side, lights half of her face and lays a long bright shape across the floor",
    colours: "warm sand, pale orange and soft teal in the shadows",
  },
  street_lamp: {
    words:
      "One street lamp above her makes a small pool of light, and the street behind her sinks into the night",
    colours: "dark teal, blue grey and a small area of amber",
  },
  snow_day: {
    words:
      "Flat white daylight under a snowy sky lights everything evenly, with cold blue in the shadows on the snow",
    colours: "white, pale blue and one small area of brick red",
  },
  sea_noon: {
    words:
      "High summer sun beats down from above, throwing short hard shadows and white glare off the water",
    colours: "bright cerulean, chalk white and pale sand",
  },
  night_market: {
    words:
      "Strings of bare bulbs over the stalls light her face warmly from above, and the crowd behind her sinks into dark blue",
    colours: "orange, brick red and dark blue",
  },
} as const;

/** Her clothes, in the words of each style. */
const OUTFITS = {
  maid: {
    everyday:
      "a navy maid dress with puffed shoulders, a navy ribbon tie with a small blue gem, and a white frilled apron",
    deluxe:
      "a muted navy and white maid uniform with gold trim, a high collar and a small blue brooch",
  },
  winter: {
    everyday:
      "an oversized navy duffle coat with wooden toggles, a thick cream scarf wound up to her chin, and mittens",
    deluxe:
      "an oversized navy duffle coat with wooden toggles, a thick cream scarf wound up to her chin, and mittens",
  },
  summer: {
    everyday: "a loose white short-sleeved shirt with a navy ribbon tie, navy shorts, and sandals",
    deluxe: "a loose white short-sleeved shirt with a navy ribbon tie, navy shorts, and sandals",
  },
  travel: {
    everyday:
      "a navy windbreaker over a white blouse with a small blue gem at the collar, a pleated navy skirt, and a big overstuffed backpack",
    deluxe:
      "a navy windbreaker over a white blouse with a small blue gem at the collar, a pleated navy skirt, and a big overstuffed backpack",
  },
} as const;

const CAMERAS = {
  from_above: "Tall portrait-format candid shot from slightly above, tilted a little",
  from_low: "Tall portrait-format shot from low down, with her in the middle distance",
  eye_level: "Tall portrait-format, quiet shot at her eye level, with a calm area above her",
} as const;

/** Anyone else is a dark shape seen from behind: nobody's face is ever drawn. */
const OTHERS = {
  none: "",
  one_right:
    "In the foreground at the right edge, one person seen from behind is a large dark silhouette, {what}; the face is not visible.",
  one_left:
    "In the foreground at the left edge, one person seen from behind is a large dark silhouette, {what}; the face is not visible.",
  two: "In the foreground two people seen from behind lean in from the left and right edges as large dark silhouettes, {what}; their faces are not visible.",
} as const;

/** The LoRA's strength goes with the style. */
const STYLES = {
  everyday: {
    lora: 0.8,
    text: "svpstyle.\nA young whale-girl {action}. Her expression: {face}. She has long, slightly messy deep-blue hair that fades to pale cyan at the tips, one curved strand sticking up from the crown, a white frilled maid headband, and two small dark-blue whale fins with white undersides, one on each side of the headband. She wears {outfit}, and a thick dark-blue whale tail shows behind her.\nShe is {place}.{props} {others}\n{light}.\n{camera}. Painterly anime illustration with a narrow palette of {colours}. Loose visible brushwork in the background, crisp thin ink lines only on her face and hands, soft lost edges in the shadows.",
  },
  deluxe: {
    lora: 1.2,
    text: "svpstyle, Silver Palace style. A painterly anime illustration depicts a slender young woman with long, dusty slate-blue hair that pales to misty cyan at the tips and a single curved strand rising from the crown, wearing {outfit}, and a white frilled headband with one small, smooth, rounded dark-blue whale fin with a white underside on each side. She {action}. Her expression: {face}. A slim dark-blue whale tail trails behind her. She is {place}.{props} {others} {light}. {camera}. The scene uses soft, muted {colours}, rendered with smooth gradients and subtle watercolor-like washes. Ornate painterly anime illustration with fine ink linework, luminous color washes, dramatic atmosphere, and intricate decorative detail.",
  },
} as const;

export const PICTURE_NEGATIVE =
  "nsfw, worst quality, bad anatomy, extra fingers, extra arms, watermark, text, jpeg artifact, lowres, oversaturated, glossy 3d render, plastic skin, symmetrical composition, bat wings, horns, decorative frame, border, glowing particles, fish tail instead of legs";

/** [height, width] of a card's picture. */
export const PICTURE_SIZE = [1232, 880] as const;

/** Words that made the pictures generic or broke them, or say what is fixed here. */
const BANNED =
  /masterpiece|best quality|beautiful|stunning|cinematic|glow|magic|sparkl|particle|8k|detailed|looking at (?:the )?(?:viewer|camera)|sexy|nude|naked|logo|caption|\beyes?\b|\bhair\b|\bdress\b|\btail\b/gi;

const keys = <T extends object>(o: T) =>
  Object.keys(o) as [keyof T & string, ...(keyof T & string)[]];

/** What she fills in. */
export const PictureFormSchema = z.object({
  style: z.enum(keys(STYLES)),
  outfit: z.enum(keys(OUTFITS)),
  action: z.string(),
  face: z.enum(keys(FACES)),
  place: z.string(),
  props: z.array(z.string()).max(3).default([]),
  others: z.enum(keys(OTHERS)).default("none"),
  others_do: z.string().default(""),
  light: z.enum(keys(LIGHTS)),
  camera: z.enum(keys(CAMERAS)),
});
export type PictureForm = z.output<typeof PictureFormSchema>;

/** The most words of each text she writes. */
const WORDS = { action: 40, place: 30, others_do: 18, prop: 10 } as const;

/** Everything wrong with a form's texts; empty when it can be drawn. */
export function formProblems(f: PictureForm): string[] {
  const bad: string[] = [];
  const texts: [string, string, number][] = [
    ["action", f.action, WORDS.action],
    ["place", f.place, WORDS.place],
    ["others_do", f.others_do, WORDS.others_do],
    ...f.props.map((p, i): [string, string, number] => [`props[${i}]`, p, WORDS.prop]),
  ];
  for (const [name, text, max] of texts) {
    const words = text.split(/\s+/).filter(Boolean).length;
    if (words > max) bad.push(`${name}: at most ${max} words, this has ${words}`);
    if (/[^\x20-\x7e]/.test(text)) bad.push(`${name}: plain English only, no names of people`);
    const banned = new Set(Array.from(text.matchAll(BANNED), (m) => m[0].toLowerCase()));
    for (const word of banned) bad.push(`${name}: leave out '${word}'`);
  }
  if (f.action.trim() === "") bad.push("action: cannot be empty");
  else if (!/hand|mitten/i.test(f.action)) bad.push("action: say what her hands are doing");
  if (f.place.trim() === "") bad.push("place: cannot be empty");
  if (f.others !== "none" && f.others_do.trim() === "") {
    bad.push("others_do: say what the others are doing");
  }
  return bad;
}

/** The prompt of a form that has no problems, and the LoRA strength that goes with it. */
export function picturePrompt(f: PictureForm): { prompt: string; lora: number } {
  const plain = (s: string) => s.trim().replace(/\.+$/, "");
  const { text, lora } = STYLES[f.style];
  const light = LIGHTS[f.light];
  const values: Record<string, string> = {
    action: plain(f.action),
    face: FACES[f.face],
    outfit: OUTFITS[f.outfit][f.style],
    place: plain(f.place),
    props: f.props.length === 0 ? "" : ` Around her: ${f.props.map(plain).join(", ")}.`,
    others: OTHERS[f.others].replace("{what}", () => plain(f.others_do)),
    light: light.words,
    colours: light.colours,
    camera: CAMERAS[f.camera],
  };
  const prompt = text
    .replace(/\{(\w+)\}/g, (all, key: string) => values[key] ?? all)
    .replace(/ +/g, " ")
    .replace(/ \n/g, "\n");
  return { prompt, lora };
}

/** What she is told to fill in (zh-TW), with the choices from the tables above. */
export const PICTURE_FORM_GUIDE = `先想那一刻最有畫面的是哪一秒,只畫那一秒。沒看過對話的人,看圖就要懂你在做什麼。表情和情況配不起來才好笑:大家很認真,你很無聊;闖了禍,你很得意。
你的長相、髮色、衣服樣式和畫風都固定了,不要寫。
- action:英文,動詞開頭,最多 ${WORDS.action} 個字。你在做什麼,兩隻手各在做什麼。只有一個動作
- place:英文,最多 ${WORDS.place} 個字。在哪裡,你在畫面的哪個位置
- props:英文,最多 3 樣,每樣最多 ${WORDS.prop} 個字,只放和這件事有關的東西
- face:${Object.keys(FACES).join("、")} 選一個
- outfit:${Object.keys(OUTFITS).join("、")} 選一個(maid 是平常的衣服)
- light:${Object.keys(LIGHTS).join("、")} 選一個
- camera:from_above(像偷拍)、from_low(有氣勢)、eye_level(安靜) 選一個
- others:${Object.keys(OTHERS).join("、")} 選一個。別人只會是黑色背影
- others_do:英文,最多 ${WORDS.others_do} 個字,他們的動作;沒有別人就留空
不要寫任何人的名字、長相或私事;不要寫 beautiful、detailed 這種形容品質的字、發光或粒子;不要寫招牌、螢幕或紙上的字。`;
