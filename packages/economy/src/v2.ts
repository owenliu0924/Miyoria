// Economy 2.0 (docs/archive/design/v4-plan.md §10) as one object the service owns: every desk below shares
// the service's ledger, its turns and its caps. Nothing here changes a balance without a ledger row.

import { errorMessage } from "@miyoria/runtime/kernel";
import type { AccountRef } from "@miyoria/types";
import { AchievementDesk } from "./achievements.js";
import type { EconomyConfig } from "./config.js";
import type { EconomyService, Member } from "./economy.js";
import { Health } from "./health.js";
import { PlayDesk } from "./play.js";
import { QuestDesk } from "./quests.js";
import type { CoinEntry } from "./records.js";
import { RoomDesk } from "./room.js";
import type {
  AchievementsView,
  AchievementUnlocked,
  Economy2,
  HealthView,
  QuestId,
  QuestResult,
  QuestsView,
  RoomFundResult,
  RoomView,
} from "./v2-types.js";

const ACTIVITY_LABEL: Readonly<Record<string, string>> = {
  game_join: "加入遊戲",
  game_finish: "玩完一場遊戲",
  game_win: "贏了遊戲",
  sing_along: "跟她一起唱",
  headpat: "摸摸她",
  web_reaction: "網頁上的互動",
  // Predictions are gone (removed 2026-12); old rows only.
  prediction_join: "參加預測",
};

/** What a ledger row of economy 2.0 reads as in a wallet; `null` for reasons it does not own. */
export function labelV2(r: CoinEntry, _config: EconomyConfig): string | null {
  switch (r.reason) {
    case "play":
      return (r.ref !== null && ACTIVITY_LABEL[r.ref]) || "一起玩";
    case "achievement":
      return "達成成就";
    // The predictions there were (removed 2026-12; old rows): a stake, a win, the cut burned.
    case "bet":
      return "押預測";
    case "bet_win":
      return "預測猜中了";
    case "bet_cut":
      return "預測的抽成";
    case "bet_rake":
      return "預測的抽成燒掉了";
    case "room":
      return "一起佈置她的房間";
    case "quest":
      return r.ref === "all" ? "今天的任務全部完成" : "每日任務";
    default:
      return null;
  }
}

export class V2 implements Economy2 {
  readonly play: PlayDesk;
  readonly quest: QuestDesk;
  readonly achievement: AchievementDesk;
  readonly roomDesk: RoomDesk;
  readonly healthDesk: Health;

  constructor(readonly e: EconomyService) {
    this.play = new PlayDesk(e);
    this.quest = new QuestDesk(e);
    this.achievement = new AchievementDesk(e);
    this.roomDesk = new RoomDesk(e);
    this.healthDesk = new Health(e);
  }

  get currency(): string {
    return this.e.config.currency;
  }

  /**
   * What may have become true after coins were earned: milestones. Returns the achievements
   * unlocked just now, for whoever reports the earning to show. Never throws.
   */
  async afterEarn(who: Member): Promise<AchievementUnlocked[]> {
    try {
      return await this.achievement.evaluate(who);
    } catch (error) {
      this.e.log.warn({ err: errorMessage(error) }, "cannot check achievements");
      return [];
    }
  }

  /** Deletes the quest picks of days long gone. */
  async sweep(): Promise<void> {
    try {
      await this.quest.prune();
    } catch (error) {
      this.e.log.warn({ err: errorMessage(error) }, "cannot prune the old quest picks");
    }
  }

  /**
   * A quest done for someone already known; `null` when it failed (logged, never thrown at the
   * caller).
   */
  async questDone(who: Member, quest: QuestId): Promise<QuestResult | null> {
    try {
      return await this.quest.complete(who, quest);
    } catch (error) {
      this.e.log.warn({ err: errorMessage(error), quest }, "cannot tick a quest");
      return null;
    }
  }

  quests(account: AccountRef, opts: { pick?: boolean } = {}): Promise<QuestsView> {
    return this.quest.view(account, opts);
  }

  completeQuest(account: AccountRef, quest: QuestId, topic?: string): Promise<QuestResult> {
    return this.quest.completeFor(account, quest, topic);
  }

  achievements(account: AccountRef): Promise<AchievementsView> {
    return this.achievement.view(account);
  }

  room(): Promise<RoomView[]> {
    return this.roomDesk.view();
  }

  fundRoom(
    account: AccountRef,
    item: string,
    amount: number,
    key: string,
  ): Promise<RoomFundResult> {
    return this.roomDesk.fund(account, item, amount, key);
  }

  health(): Promise<HealthView> {
    return this.healthDesk.view();
  }
}
