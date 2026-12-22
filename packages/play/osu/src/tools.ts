// Her osu! tools behind the gate: look for a map, play one, stop.

import { type Capability, CapabilityError, defineCapability } from "@miyoria/gate/actions";
import {
  type ActivitySnapshot,
  accountRefString,
  dataBlock,
  inVoice,
  isLive,
  type Principal,
  runningActivity,
  safeName,
} from "@miyoria/types";
import { z } from "zod";
import { OsuError } from "./client.js";
import type { OsuConfig } from "./config.js";
import { type Asked, lengthOf, type OsuPlayer, setLine, titleOf } from "./player.js";

const Stars = z.number().min(0).max(15).nullish();
const FindArgs = z.object({ query: z.string().trim().max(200).nullish(), stars: Stars });
const PlayArgs = z.object({
  map: z.string().trim().max(300).nullish(),
  stars: Stars,
  by: z.string().trim().max(64).nullish(),
});
const StopArgs = z.object({ all: z.boolean().nullish() });
type FindArgs = z.output<typeof FindArgs>;
type PlayArgs = z.output<typeof PlayArgs>;
type StopArgs = z.output<typeof StopArgs>;

const LIMITS = { per_day: 200, per_person_per_day: 30, cooldown_ms: 0 };

/** What stops the tools is told to her in words; anything else is a bug and stays one. */
async function told<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof OsuError) throw new CapabilityError(error.message);
    throw error;
  }
}

function askedBy(p: Principal, by: string | null | undefined): Asked {
  return {
    key: p.requester === null ? null : accountRefString(p.requester),
    name: by ? safeName(by, 32) : p.requester === null ? null : "聊天室的人",
  };
}

export interface OsuToolsOptions {
  player: OsuPlayer;
  config: OsuConfig;
  activity: () => ActivitySnapshot | null;
}

export function osuCapabilities({ player, config, activity }: OsuToolsOptions): Capability[] {
  const find = defineCapability<FindArgs>({
    name: "osu.find",
    summary: "找 osu! 的圖",
    risk: "low",
    args: FindArgs,
    permission: config.permission,
    tool: {
      name: "osu_find",
      meta: { effect: "read", speed: "instant", group: "osu" },
      framed: true,
      readOnly: true,
      description:
        "找 osu! 的圖來打:寫歌名就查那首歌,不寫就給你幾張推薦的。回傳每張圖各難度的 id 和星數,挑好了用 osu_play。",
      properties: {
        query: { type: "string", description: "歌名、歌手(省略:給推薦)" },
        stars: { type: "number", description: "想要的難度,幾星(推薦時用)" },
      },
      required: [],
    },
    async execute(args, ctx) {
      const sets = await told(() =>
        player.find(args.query || null, args.stars ?? null, ctx.signal),
      );
      const text =
        sets.length === 0
          ? "沒找到圖。"
          : dataBlock("osu.direct", "找到的圖(id=難度)", sets.map(setLine).join("\n"));
      return { text, data: { sets: sets.map((s) => s.id) } };
    },
  }) as Capability;

  const play = defineCapability<PlayArgs>({
    name: "osu.play",
    summary: "打一張 osu! 的圖",
    risk: "medium",
    args: PlayArgs,
    permission: config.permission,
    limits: LIMITS,
    tool: {
      name: "osu_play",
      meta: { effect: "act", speed: "long", group: "osu" },
      description:
        "你親自打一張 osu! 的圖(會顯示在直播上,你邊打邊跟大家聊)。想打的時候、有人叫你打的時候用。" +
        "map 可以是歌名、osu.ppy.sh 的連結或圖的 id;省略就隨便挑一張適合你的。已經在打就排在後面。不想打可以拒絕。",
      properties: {
        map: { type: "string", description: "歌名、osu.ppy.sh 連結或圖的 id(省略:隨便挑)" },
        stars: { type: "number", description: `想要的難度,幾星(省略:${config.stars})` },
        by: { type: "string", description: "點這張的人怎麼稱呼(自己想打就省略)" },
      },
      required: [],
    },
    async execute(args, ctx) {
      const snapshot = activity();
      if (snapshot && runningActivity(snapshot)?.type === "singing") {
        throw new CapabilityError("你正在唱歌,唱完再打");
      }
      // The game covers the owner's screen: she only plays with someone there to see it.
      const p = ctx.principal;
      const watched = snapshot !== null && (inVoice(snapshot) !== null || isLive(snapshot));
      if (!watched && p.kind !== "panel" && !(p.kind === "command" && p.override)) {
        throw new CapabilityError("你不在語音、也沒在直播,沒有人看得到;先進語音再打");
      }
      const asked = askedBy(p, args.by);
      const full = player.full(asked);
      if (full !== null) throw new CapabilityError(full);
      const choice = await told(() =>
        player.choose(args.map || null, args.stars ?? null, ctx.signal),
      );
      const before = await told(() => player.add(choice, asked));
      const title = titleOf(choice);
      const facts = `${choice.diff.stars.toFixed(1)} 星,${lengthOf(choice.diff.length)}`;
      const when = before === 0 ? "正在下載,準備好就會開始打" : `前面還有 ${before} 張`;
      return {
        text: `選好了:《${title}》(${facts})。${when},開始時會告訴你。`,
        data: { beatmap: choice.diff.id, title, before },
      };
    },
  }) as Capability;

  const stop = defineCapability<StopArgs>({
    name: "osu.stop",
    summary: "停下正在打的 osu!",
    risk: "low",
    args: StopArgs,
    permission: config.permission,
    tool: {
      name: "osu_stop",
      meta: { effect: "act", speed: "instant", group: "osu" },
      description: "停下你正在打的這張 osu! 圖;all 填 true 連排隊的也都不打了。",
      properties: { all: { type: "boolean", description: "排隊的也取消" } },
      required: [],
    },
    async execute(args) {
      const title = await told(() => player.stop(args.all === true));
      const text = title === null ? "你現在沒有在打。" : `停下了《${title}》。`;
      return { text: args.all ? `${text}排隊的也清掉了。` : text, data: { title } };
    },
  }) as Capability;

  return [find, play, stop];
}
