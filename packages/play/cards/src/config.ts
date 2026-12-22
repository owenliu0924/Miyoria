// `[modules.cards]`: what a draw of a picture card costs, how many a person may draw a day, how
// likely each number of stars is and what is guaranteed, where the pictures are and what draws
// them, and how the older cards look. Every field has a default. The star weights are the public
// odds, so changing them is a config change and the config's revision is the record of it.

import { setting, settingGroups } from "@miyoria/runtime/kernel";
import { z } from "zod";
import type { DrawRules } from "./draw.js";
import type { StarRules } from "./picture-draw.js";

const weight = () => z.number().nonnegative();

/**
 * ```toml
 * [modules.cards]
 * draw_price = 40
 * draw_daily_cap = 0
 * star_weights = { s3 = 75, s4 = 20, s5 = 5 }
 * pictures_dir = "data/cards/pictures"
 * portrait = "live2d"
 * portrait_model = "C:/.../Live2DModels/DeepSeek-chan/大肥鱼.model3.json"
 * ```
 */
export const CardsConfigSchema = z
  .object({
    /** Her local time zone as a UTC offset: what a "day" is for the draws (the heart's). */
    utc_offset_minutes: z
      .number()
      .int()
      .min(-720)
      .max(840)
      .default(8 * 60),
    /**
     * Whether cards can be drawn and she draws pictures. Off: nothing new is sold or drawn, the
     * drawing service is left alone, and what was paid before waits its turn until it is on again.
     */
    drawing: z
      .boolean()
      .default(true)
      .meta(
        setting({
          kind: "switch",
          label: "開放抽卡和畫圖",
          help: "關掉的話不能抽,她也不畫;已經抽到、還沒畫的會等到再打開",
          group: "draw",
        }),
      ),
    /** Fish coins per draw. */
    draw_price: z
      .number()
      .int()
      .nonnegative()
      .default(40)
      .meta(setting({ kind: "coins", label: "抽一次的價格", group: "draw" })),
    /** Draws one person has per local day; 0: as many as they can pay for. */
    draw_daily_cap: z
      .number()
      .int()
      .nonnegative()
      .default(0)
      .meta(setting({ kind: "number", label: "每人每天幾抽（0 = 不限）", group: "draw" })),
    /** The chance of each number of stars, as weights (they need not sum to 100). */
    star_weights: z
      .object({
        s3: weight().default(75),
        s4: weight().default(20),
        s5: weight().default(5),
      })
      .refine((w) => w.s3 + w.s4 + w.s5 > 0, { message: "at least one weight must be above 0" })
      .prefault({}),
    guarantee4: z
      .number()
      .int()
      .min(2)
      .default(10)
      .meta(
        setting({
          kind: "number",
          label: "四星保底",
          help: "這麼多抽以內一定有四星以上;還沒有四星的圖時先等著",
          group: "draw",
        }),
      ),
    guarantee5: z
      .number()
      .int()
      .min(2)
      .default(30)
      .meta(
        setting({
          kind: "number",
          label: "五星保底",
          help: "這麼多抽以內一定有五星",
          group: "draw",
        }),
      ),
    /**
     * Where the pictures are, relative to the working folder; one dropped into its `inbox/` with a
     * `.json` of the same name is brought in for the owner to look at.
     */
    pictures_dir: z.string().min(1).default("data/cards/pictures"),
    /** The drawing service (`services/draw`). */
    draw_url: z.url().default("http://127.0.0.1:8786"),
    /** Pictures of her own day she draws for the pool, per local day; 0: none. */
    own_drawings_per_day: z
      .number()
      .int()
      .min(0)
      .max(10)
      .default(1)
      .meta(
        setting({
          kind: "number",
          label: "她自己每天畫幾張",
          help: "畫她這兩天的事,放進大家抽的圖裡;0 = 不畫",
          group: "own",
        }),
      ),
    /** Whether the owner looks at those before anyone can draw them. */
    own_drawings_review: z
      .boolean()
      .default(false)
      .meta(
        setting({
          kind: "switch",
          label: "她畫的要先看過",
          help: "開著的話,她畫的要你放進卡池才抽得到",
          group: "own",
        }),
      ),
    /** What a moment she offers to draw in a chat costs. */
    moment_price: z
      .number()
      .int()
      .nonnegative()
      .default(60)
      .meta(setting({ kind: "coins", label: "這一刻的價格", group: "moment" })),
    /** Minutes an offer stands. */
    moment_minutes: z
      .number()
      .positive()
      .default(10)
      .meta(setting({ kind: "number", label: "幾分鐘內要決定", group: "moment" })),
    /** Days between two offers to one person. */
    moment_person_days: z
      .number()
      .nonnegative()
      .default(7)
      .meta(setting({ kind: "number", label: "同一個人隔幾天", group: "moment" })),
    /** Offers a local day, to everyone together; 0: she offers none. */
    moment_per_day: z
      .number()
      .int()
      .nonnegative()
      .default(2)
      .meta(
        setting({
          kind: "number",
          label: "一天最多幾次",
          help: "所有人加起來;0 = 她不會提",
          group: "moment",
        }),
      ),
    /** The chance that a person can be offered one at all on a day. */
    moment_chance: z
      .number()
      .min(0)
      .max(1)
      .default(0.3)
      .meta(
        setting({
          kind: "number",
          label: "一個人一天的機會",
          help: "0 到 1,每人每天只擲一次",
          group: "moment",
        }),
      ),
    /** The chance of each rarity of a relationship card, as weights. */
    rarity_weights: z
      .object({
        N: weight().default(70),
        R: weight().default(22),
        SR: weight().default(7),
        SSR: weight().default(1),
      })
      .refine((w) => w.N + w.R + w.SR + w.SSR > 0, {
        message: "at least one weight must be above 0",
      })
      .prefault({}),
    /**
     * Her picture on a relationship card (cards.md §6): `live2d` renders it from her model by what was drawn
     * and falls back to the fixed portraits whenever it cannot; `fixed` always uses those.
     */
    portrait: z.enum(["live2d", "fixed"]).default("live2d"),
    /** Her model's `.model3.json` for `live2d`; empty: not set, the fixed portraits are used. */
    portrait_model: z.string().default(""),
    /** The card studio's folder (built per its `vendor.md`), relative to the working folder. */
    portrait_studio: z.string().default("tools/card-studio"),
    /** Where rendered pictures are kept, by the hash of what they are drawn from. */
    portrait_cache: z.string().default("data/cards/portraits"),
    /**
     * Most megabytes the kept pictures may take (about one per card): past it the ones used longest
     * ago go. Any of them can be rendered again from its card.
     */
    portrait_cache_max_mb: z.number().int().positive().default(2048),
    /** The browser playwright-core starts: `msedge` or `chrome`. */
    portrait_browser: z.enum(["msedge", "chrome"]).default("msedge"),
    /** Longest wait for one picture. */
    portrait_timeout_secs: z.number().positive().max(600).default(30),
  })
  .meta(
    settingGroups([
      { id: "draw", label: "抽卡" },
      { id: "own", label: "她自己畫的圖" },
      { id: "moment", label: "畫下這一刻" },
    ]),
  );

export type CardsConfig = z.output<typeof CardsConfigSchema>;

/** The defaults, optionally overridden. */
export function cardsConfig(overrides: Partial<CardsConfig> = {}): CardsConfig {
  return { ...CardsConfigSchema.parse({}), ...overrides };
}

/** The relationship cards' part of the config. */
export function drawRules(config: Pick<CardsConfig, "rarity_weights">): DrawRules {
  return { weights: config.rarity_weights };
}

/** The picture draw's part of the config. */
export function starRules(
  config: Pick<CardsConfig, "star_weights" | "guarantee4" | "guarantee5">,
): StarRules {
  const { star_weights: weights, guarantee4, guarantee5 } = config;
  return { weights, guarantee4, guarantee5 };
}
