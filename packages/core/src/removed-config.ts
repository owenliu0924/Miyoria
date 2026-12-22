// Config keys that were read once and are not any more. A file that still holds one loads as
// before (the schemas drop keys they do not name); Core names the ones it finds in one warning
// at start, so nobody keeps tuning a value that does nothing.

import type { Config } from "@miyoria/runtime/kernel";

/**
 * Dotted paths. A path that ends at a table stands for the whole table (`modules.agent.attention`
 * is every key under it); a path inside a table that is itself still read names one key.
 */
export const REMOVED_CONFIG_KEYS: readonly string[] = [
  "core.pipeline",
  "llm.thinking",
  // [modules.agent]: the old brain's turn.
  ...[
    "runner",
    "max_tool_steps",
    "tool_timeout_ms",
    "max_tool_result_chars",
    "history_after_fold",
    "time_gap_ms",
    "tools_enabled",
    "seed",
    "budget_notice_interval_ms",
    "attention",
    // The per-conversation hourly cap and the duplicate run caps: the profile's fixed ceilings took
    // over (v6-agent.md 「上限收成三種」).
    "session_usd_per_hour",
    "session_tokens_per_hour",
    "text_calls_per_round",
    "text_tokens",
    // Each person's AI and sandbox CPU quota (removed 2026-12): `[llm.budget] daily_usd` holds.
    "quota",
  ].map((key) => `modules.agent.${key}`),
  // [modules.actions]: the bond someone needed before she worked for them (removed 2026-12).
  "modules.actions.work_min_bond",
  // [modules.sandbox]: each person's folder, sessions and browser sessions (removed 2026-12); the
  // workspace and the sessions are one for everybody, with the totals beside these keys.
  "modules.sandbox.workspace.person_max_mb",
  "modules.sandbox.workspace.person_max_files",
  "modules.sandbox.sessions.per_person",
  "modules.sandbox.browser.per_person",
  // [modules.agent.delegate]: the day's cap of all jobs (the daily budget covers it),
  // the token twins of the USD caps, and per kind the fixed calls per step and token ceiling.
  ...["daily_usd", "daily_tokens", "reflect_daily_tokens"].map(
    (key) => `modules.agent.delegate.${key}`,
  ),
  ...["research", "curator", "worker"].flatMap((kind) =>
    ["calls_per_round", "tokens"].map((key) => `modules.agent.delegate.kinds.${kind}.${key}`),
  ),
  // [modules.web]: the per-person, per-job and everyone's windows, replaced by one per-person
  // hourly number for searches (`search_per_person_hour`).
  ...[
    "window_s",
    "search_per_person",
    "read_per_person",
    "image_per_person",
    "search_global",
    "read_global",
    "image_global",
    "search_per_job",
    "read_per_job",
    "image_per_job",
  ].map((key) => `modules.web.${key}`),
  ...["gray_low", "max_share_of_recent"].map((key) => `modules.agent.voice.${key}`),
  ...[
    "prompt_tokens",
    "history_lines",
    "history_chars",
    "history_trim",
    "history_floor",
    "entry_chars",
    "loop_tools",
    "loop_calls",
    "loop_round_chars",
    "loop_budget_ms",
    "voice_loop_budget_ms",
    "people_refresh_mins",
    "trace_chars",
    "trace_result_chars",
    "traces",
    "tool_chars",
    "tool_arg_chars",
    "recent_lines",
    "proposals",
    "first_token_timeout_ms",
    "reasoning_first_token_timeout_ms",
    "fallback_gap_ms",
  ].map((key) => `modules.agent.mainline.${key}`),
  // [modules.agent.work]: the work lane (first the tasks she started in it, then the steps the game
  // director drove there; removed 2026-12). Her long tasks are the sub-agents' (`delegate`).
  "modules.agent.work",
  ...["tool_text_reask", "promise_commit", "claims", "prohibition_write"].map(
    (key) => `modules.agent.corrections.${key}`,
  ),
  ...["looks_per_hour", "question_secs", "topic_gap_mins", "close_affinity"].map(
    (key) => `modules.agent.rhythm.${key}`,
  ),
  // [modules.mind]
  "modules.mind.max_intents",
  "modules.mind.daily_posts",
  // [modules.reflect]: the daily reflection's bonds part (phase 4: one reflection per person).
  "modules.reflect.max_bonds",
  // [modules.social]: the module is gone (phase 4 step 5); who people are is module `heart`'s,
  // whose `auto_owner_tag` replaces the one key still meant.
  "modules.social",
  // [modules.self]: her feelings about people are the heart's (phase 4 step 5).
  "modules.self.emotions.care_affinity",
  "modules.self.heart",
  "modules.self.bond",
  "modules.self.max_feeling_chars",
  // [modules.world]: who she cares about is the heart's 在意.
  "modules.world.care_min_affinity",
  "modules.world.care_min_familiarity",
  // [modules.mind]: Appraise, Plan, the heartbeat and her own starts are gone (phase 4 step 5).
  ...[
    "purpose",
    "max_calls_per_hour",
    "min_interval_secs",
    "heartbeat_mins",
    "min_heartbeat_mins",
    "max_heartbeat_mins",
    "coalesce_ms",
    "timeout_ms",
    "max_tokens",
    "self_start_gap_voice_secs",
    "self_start_gap_text_secs",
    "self_start_max_backoff",
    "stale_topic_mins",
    "blocked_retry_mins",
    "contributors",
    "appraise_quiet_secs",
    "appraise_min_lines",
    "appraise_max_per_hour",
    "appraise_max_tokens",
    "cared_attachment",
    "mood_drop",
    "game_share",
  ].map((key) => `modules.mind.${key}`),
  // [llm]: the model chain and the reasoning of the calls that are gone.
  "llm.purposes.mind",
  "llm.reasoning.appraise",
  "llm.reasoning.plan",
  "llm.reasoning.plan_daily",
  // [modules.economy]: phase 5 slims what coins are for; each feature sold off takes its keys.
  // Letters.
  "modules.economy.letter",
  // Buying an expression for her (her own purse still buys one for herself).
  "modules.economy.expression_cooldown_s",
  // Deals (a snack promised for a task), their trust cost and the owed meal that followed.
  ...[
    "deal_due_s",
    "deal_timeout_s",
    "deals_per_day",
    "deal_sweep_s",
    "deal_kept_trust",
    "broken_trust",
    "broken_affinity",
    "broken_growth",
    "broken_cap",
    "owe_days",
  ].map((key) => `modules.economy.${key}`),
  // Commissions (paying her to write a poem, a name, a tool, a song, a line of voice).
  ...[
    "commission_prices",
    "commissions_per_day",
    "commissions_open",
    "commission_days",
    "commission_share",
  ].map((key) => `modules.economy.${key}`),
  // Her weekly shop (titles and collectibles on a shelf that changed every week).
  ...["shop_catalog", "shop_slots", "shop_her_share"].map((key) => `modules.economy.${key}`),
  // The global hunger limit for feeding, replaced by a per-person one (feed_hunger_cap).
  "modules.economy.full_below",
  // Song tickets and dedications (extras on a song request).
  ...["song_ticket", "song_tickets_per_day", "dedication", "dedications_per_day"].map(
    (key) => `modules.economy.${key}`,
  ),
  // Goal pledges (the crowdfunding goals people pledged coins to).
  ...["goal_max_target", "goal_max_days", "goal_pledge_max", "goal_keep_days"].map(
    (key) => `modules.economy.${key}`,
  ),
  // Drawing collectibles (the album, the odds, the pity and giving spares), replaced by the cards
  // plugin's daily card and dex.
  ...[
    "draw_price",
    "draws_per_day",
    "rarity_weights",
    "draw_pity",
    "item_gifts_per_day",
    "collection_series",
  ].map((key) => `modules.economy.${key}`),
  // Re-drawing a card and picking its picture (paid card extras).
  ...["card_reroll", "card_rerolls_per_day", "card_pose", "card_poses_per_day"].map(
    (key) => `modules.economy.${key}`,
  ),
  // Online karaoke on the member page and the stream (removed; docs/archive/karaoke.md).
  "modules.karaoke",
  // The deep-sea exchange (removed 2026-12; docs/archive/design/exchange.md). Members got back what they
  // still had in it (the exchange plugin's migration 5).
  "modules.exchange",
  "character.exchange_name",
  // Her playing games (removed 2026-12; docs/archive/games.md): the game director
  // (`[modules.game]`, with `[modules.game.chat]`), the game adapters the owner let run on this
  // machine, the activity manager's game start and its pick-up after a restart, the hold on
  // `game.start` after she stopped, the facts kept about game events, what playing did to her
  // drives, the song requests that waited while she played, and the model chain of the director.
  "modules.game",
  "modules.extensions.host_game_adapters",
  ...["game_timeout_ms", "restore_grace_ms", "restore_poll_ms"].map(
    (key) => `modules.activity.${key}`,
  ),
  "modules.arbiter.game_hold_mins",
  ...["event_repeat_mins", "hazard_repeat_secs", "hazard_events", "big_damage"].map(
    (key) => `modules.facts.${key}`,
  ),
  "modules.self.satisfy.playing_per_hour",
  ...["busy_remind_secs", "busy_max_wait_mins"].map((key) => `modules.sing.${key}`),
  "llm.purposes.game",
  // The party games, song guessing and turtle soup (removed 2026-12; docs/archive/party.md): the
  // module, the song clips the singer cut for them, how soon betting closed on a prediction bound
  // to a soup, and the model chain of the soup's referee.
  "modules.party",
  ...["clips", "clip_wait_ms", "clip_refresh_secs"].map((key) => `modules.sing.${key}`),
  "modules.economy.prediction_auto_close_minutes",
  "llm.purposes.party",
  // The market's weekly auction (removed 2026-12; the lottery and the song tickets stay): the
  // module's `auction*` keys and the model chain that chose the lot. The lottery is announced only
  // in `lottery_channel` now.
  ...[
    "auction",
    "auction_channel",
    "auction_weekday",
    "auction_time",
    "auction_hours",
    "auction_opening_bid",
    "auction_step",
    "auction_extend_mins",
    "auction_extend_max_mins",
    "auction_lots",
    "auction_call_days",
    "auction_name_hours",
    "auction_purpose",
  ].map((key) => `modules.market.${key}`),
  "llm.purposes.market",
  // Predictions (removed 2026-12): the limits of a stake, how long betting stayed open, how many at
  // once, when an unsettled one gave everything back, the cut, and the coins for taking part.
  ...[
    "bet_max",
    "bet_daily_max",
    "prediction_max_minutes",
    "predictions_open",
    "prediction_expire_hours",
    "prediction_rake",
    "prediction_auto_wait_minutes",
    "play_rewards.prediction_join",
  ].map((key) => `modules.economy.${key}`),
  // The daily card and its foil, and the cards dropped in channels (removed 2026-12): the picture
  // cards took their place (`draw_price`, `draw_daily_cap`, `star_weights`).
  ...[
    "price",
    "daily_cap",
    "pity",
    "drops",
    "drop_channels",
    "drop_window_mins",
    "drop_min_people",
    "drop_min_lines",
    "drop_chance",
    "drops_per_channel_day",
    "drop_gap_mins",
    "drop_delay_min_secs",
    "drop_delay_max_secs",
    "drop_expire_mins",
    "drops_per_person_day",
  ].map((key) => `modules.cards.${key}`),
  ...["card_foil", "card_foils_per_day"].map((key) => `modules.economy.${key}`),
];

/** The removed paths `config` still holds, in the order of `REMOVED_CONFIG_KEYS`. */
export function removedConfigKeys(config: Config): string[] {
  return REMOVED_CONFIG_KEYS.filter((path) => config.section(path) !== undefined);
}

/** One warning naming every removed key the file still holds; none when it holds none. */
export function warnRemovedKeys(config: Config, warn: (message: string) => void): string[] {
  const found = removedConfigKeys(config);
  if (found.length > 0) {
    warn(`config keys no longer read, ignored: ${found.map((p) => `\`${p}\``).join(", ")}`);
  }
  return found;
}
