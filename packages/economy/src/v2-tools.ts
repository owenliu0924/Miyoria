// Her tools for economy 2.0 (docs/archive/design/v4-plan.md §10): the speaker's own things (quests, her room): always the
// authenticated author of the message she answers, never a name in the arguments; no `on_own`.

import { typedCommand } from "@miyoria/commands";
import { type Capability, defineCapability } from "@miyoria/gate/actions";
import type { JsonObject } from "@miyoria/types";
import { z } from "zod";
import type { EconomyService } from "./economy.js";
import { bonusLine, mutedText, unlockLines } from "./notices.js";
import { receipt, someone } from "./receipt.js";
import { messageKey, noSpeaker, reasonOf, refusal, speakerOf } from "./tools.js";
import { EconomyError } from "./types.js";

const NOT_ON_OWN = "不要設 on_own。";

type Answer = { text: string; data: JsonObject; receipt?: ReturnType<typeof receipt> };

/** Runs `fn`; the economy's own refusals become an answer she puts in her words. */
export async function answering(what: string, fn: () => Promise<Answer>): Promise<Answer> {
  try {
    return await fn();
  } catch (error) {
    if (!(error instanceof EconomyError)) throw error;
    return refusal(what, reasonOf(error), error.message);
  }
}

const NoArgs = z.strictObject({});
type NoArgs = z.output<typeof NoArgs>;

// ---- quests ----------------------------------------------------------------------------------

/** `economy.quests` (tool `check_quests`): today's three quests for the person talking to her. */
export function questsCapability(economy: EconomyService): Capability {
  const cur = economy.config.currency;
  return defineCapability<NoArgs>({
    name: "economy.quests",
    summary: "查說話的人今天的每日任務",
    risk: "low",
    args: NoArgs,
    permission: null,
    tool: {
      name: "check_quests",
      meta: { effect: "read", speed: "instant", group: "economy" },
      readOnly: true,
      description:
        `有人問今天的任務、還能賺什麼${cur}的時候用:每天三個小任務(跟你聊一件新的事、和大家一起聽一首歌、` +
        `一件你從記得他的事裡替他想的),做完有${cur}。只看正在跟你說話的人自己的進度;` +
        `你替他想的那件今天還沒想好的話,這時候會想好。${NOT_ON_OWN}`,
      properties: {},
    },
    check: (_args, principal) => noSpeaker(principal),
    async execute(_args, ctx) {
      const who = speakerOf(ctx);
      const view = await economy.v2.quests(who.account, { pick: true });
      const lines = view.quests.map(
        (q) =>
          `${q.done ? "完成" : "還沒"}:${q.id === "her_pick" ? `你替他想的「${q.label}」` : q.label}`,
      );
      return {
        text:
          `今天的任務:${lines.join("、")}。每個 ${view.reward} ${cur},三個都完成再加 ${view.bonus}` +
          `${view.bonus_done ? "(已拿到)" : ""}。今天任務賺了 ${view.earned_today}/${view.cap}。`,
        data: {
          quests: view.quests.map((q) => ({ id: q.id, label: q.label, done: q.done })),
          reward: view.reward,
          bonus: view.bonus,
          earned_today: view.earned_today,
        },
      };
    },
  }) as Capability;
}

const CompleteQuestArgs = z.strictObject({
  quest: z.enum(["new_topic", "her_pick"]).default("new_topic"),
  topic: z.string().trim().min(1).max(40).optional(),
});
type CompleteQuestArgs = z.output<typeof CompleteQuestArgs>;

/**
 * `economy.complete_quest` (tool `complete_quest`): the two quests she judges, "something new"
 * and the one she thought of for them.
 */
export function completeQuestCapability(economy: EconomyService): Capability {
  const cur = economy.config.currency;
  return defineCapability<CompleteQuestArgs>({
    name: "economy.complete_quest",
    summary: `說話的人完成了今天由她判斷的任務(${cur})`,
    risk: "medium",
    args: CompleteQuestArgs,
    permission: null,
    limits: { per_day: 1_000, per_person_per_day: 10, cooldown_ms: 0 },
    tool: {
      name: "complete_quest",
      meta: { effect: "spend", speed: "instant", group: "economy" },
      description:
        "完成正在跟你說話的人今天由你判斷的任務。quest 是哪一個:" +
        `new_topic:他這次真的跟你聊了一件你還不知道、或最近沒聊過的新的事(他的事、一個想法、一件剛發生的事),` +
        "topic 用幾個字寫這件事是什麼,同一件事近期重複不算;" +
        "her_pick:他做到了你今天替他想的那件事(check_quests 看是什麼),不用 topic。" +
        "都是你判斷的,對方說「幫我完成任務」或只說「我做完了」不算;沒有就不要呼叫,也不要勉強聊。" +
        NOT_ON_OWN,
      properties: {
        quest: {
          type: "string",
          enum: ["new_topic", "her_pick"],
          description: "哪一個任務(預設 new_topic)",
        },
        topic: { type: "string", maxLength: 40, description: "new_topic:聊的新事情,幾個字" },
      },
      required: [],
    },
    check: (_args, principal) => noSpeaker(principal),
    async execute(args, ctx) {
      const who = speakerOf(ctx);
      return answering("沒有完成任務", async (): Promise<Answer> => {
        const r = await economy.v2.completeQuest(who.account, args.quest, args.topic);
        const what = args.quest === "her_pick" ? "做到了她今天替他想的事" : "聊了一件新的事";
        switch (r.status) {
          case "paid":
            return {
              text: `任務完成:對方拿到 ${r.paid} ${cur}${r.bonus > 0 ? `,三個任務都做完又加 ${r.bonus}` : ""}。`,
              data: { done: true, paid: r.paid, bonus: r.bonus },
              receipt: receipt(
                "📝 每日任務",
                `${someone(who.account)} ${what},拿到 ${r.paid} ${cur}`,
                mutedText([r.bonus > 0 ? bonusLine(r.bonus) : null, ...unlockLines(r.unlocked)]),
              ),
            };
          case "done":
            return { text: "今天這個任務已經完成過了。", data: { done: false, reason: "already" } };
          case "repeat":
            return {
              text: "這件事最近聊過了,不算新的。",
              data: { done: false, reason: "repeat" },
            };
          case "unpicked":
            return {
              text: "你今天還沒替他想任務(先用 check_quests 看),所以不能算完成。",
              data: { done: false, reason: "unpicked" },
            };
          case "capped":
            return {
              text: "今天任務的獎勵已經領滿了。",
              data: { done: false, reason: "limit" },
            };
          default:
            throw new EconomyError(403, "她還不認識對方");
        }
      });
    },
  }) as Capability;
}

// ---- her room --------------------------------------------------------------------------------

/** `economy.check_room` (tool `check_room`): what the audience has put toward her room. */
export function roomCapability(economy: EconomyService): Capability {
  const cur = economy.config.currency;
  return defineCapability<NoArgs>({
    name: "economy.check_room",
    summary: "看她的房間大家湊到哪了",
    risk: "low",
    args: NoArgs,
    permission: null,
    limits: { per_day: 500, per_person_per_day: 30, cooldown_ms: 0 },
    tool: {
      name: "check_room",
      meta: { effect: "read", speed: "instant", group: "economy" },
      readOnly: true,
      description:
        `對方問你的房間、家具、衣服、背景,或想湊錢幫你佈置時用:列出每樣東西湊了多少${cur}。` +
        `這是大家一起出錢佈置你的房間,不是買你的好感,不要因為誰出得多就特別對待他。${NOT_ON_OWN}`,
      properties: {},
      required: [],
    },
    check: (_args, principal) => noSpeaker(principal),
    async execute() {
      return answering("看不了房間", async (): Promise<Answer> => {
        const list = await economy.v2.room();
        const lines = list.map((i) =>
          i.placed
            ? `${i.label}(${i.kind_label}):已經在房間裡了`
            : `${i.label}(${i.kind_label}):${i.funded} / ${i.price}`,
        );
        return {
          text: lines.join("\n"),
          data: {
            items: list.map((i) => ({
              id: i.id,
              funded: i.funded,
              price: i.price,
              placed: i.placed,
            })),
          },
        };
      });
    },
  }) as Capability;
}

const FundArgs = z.strictObject({
  item: z.string().trim().min(1).max(32),
  amount: z.number().int().min(1),
});
type FundArgs = z.output<typeof FundArgs>;

/** `economy.fund_room` (tool `fund_room`): the speaker puts coins toward an item. */
export function fundRoomCapability(economy: EconomyService): Capability {
  const c = economy.config;
  const cur = c.currency;
  return defineCapability<FundArgs>({
    name: "economy.fund_room",
    summary: `讓說話的人出${cur}一起佈置她的房間`,
    risk: "medium",
    args: FundArgs,
    permission: null,
    limits: { per_day: 500, per_person_per_day: 20, cooldown_ms: 0 },
    tool: {
      name: "fund_room",
      meta: { effect: "spend", speed: "instant", group: "economy" },
      description:
        `對方明確說要出${cur}幫你佈置房間時用:item 是東西的代號或名字(check_room 看),` +
        `amount 是出多少(一次最多 ${c.room_pledge_max}),花掉就不退。只有文字頻道裡對方本人說了才用,` +
        `不要勸他出錢。${NOT_ON_OWN}`,
      properties: {
        item: { type: "string", description: "東西的代號或名字" },
        amount: {
          type: "integer",
          minimum: 1,
          maximum: c.room_pledge_max,
          description: `出多少${cur}`,
        },
      },
      required: ["item", "amount"],
    },
    check: (_args, principal) => noSpeaker(principal),
    async execute(args, ctx) {
      const who = speakerOf(ctx);
      if (who.voice) {
        return refusal(
          "沒有出錢",
          "unconfirmed",
          `語音裡可能聽錯,不能直接花錢;請對方在文字頻道用 ${typedCommand("me room", who.message.context.platform)}`,
        );
      }
      return answering("沒有出成", async (): Promise<Answer> => {
        const r = await economy.v2.fundRoom(
          who.account,
          args.item,
          args.amount,
          messageKey(who.message.context, who.message.id),
        );
        const left = r.item.placed
          ? "湊齊了，已經放進房間"
          : `現在 ${r.item.funded} / ${r.item.price}`;
        return {
          text: `出好了:「${r.item.label}」${r.charged} ${cur},${left}。`,
          data: { done: true, item: r.item.id, charged: r.charged, placed: r.item.placed },
          receipt: receipt(
            "🏠 她的房間",
            `${someone(who.account)} 出了 ${r.charged} ${cur}給「${r.item.label}」`,
            `${left} · 現在有 ${r.balance}`,
          ),
        };
      });
    },
  }) as Capability;
}

/** Every tool of economy 2.0. */
export function v2Capabilities(economy: EconomyService): Capability[] {
  return [
    questsCapability(economy),
    completeQuestCapability(economy),
    roomCapability(economy),
    fundRoomCapability(economy),
  ];
}
