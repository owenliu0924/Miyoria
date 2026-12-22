// `me memory show | export | forget`: someone's own memories, on the `/me` panel. Clearing
// everything she remembers is on the data page of the admin panel.

import {
  type AnyComponentRoute,
  ArgKind,
  argSpec,
  type CardBlock,
  type CommandRegistry,
  type CommandReply,
  type ComponentInvocation,
  ComponentResult,
  cancelled,
  cardReply,
  commandSpec,
  componentId,
  confirm,
  defineRoute,
  type Invocation,
  intParam,
  notice,
  pageButtons,
  pageOf,
} from "@miyoria/commands";
import { errorMessage, getLogger, type ServiceLookup } from "@miyoria/runtime/kernel";
import type { MemoryKind, MemoryRecord } from "@miyoria/store";
import {
  type AccountRef,
  type Clock,
  NotebookKey,
  type PersonId,
  systemClock,
  toTimestamp,
} from "@miyoria/types";
import type { ForgetReport, MemoryEngine } from "./engine.js";
import { isEventRef } from "./evidence.js";
import { hasScope, scopeLabel, visibleScopes } from "./scope.js";
import { effectiveConfidence, relativeDate } from "./score.js";

const log = getLogger("memory.commands");

export const PATHS = ["me memory show", "me memory export", "me memory forget"] as const;

const PAGE_SIZE = 10;

/** What `me memory forget` removes, said before it is asked and again after it is done. */
export const FORGET_REMOVES =
  "會刪除：關於你的記憶、你告訴她的事，以及從你說過的話整理出來的記憶（經歷、事實、她的筆記）；全部忘記時，她會把你當成剛認識的人：還會刪除她筆記本裡關於你的頁面、聊天紀錄裡你說過的話的內容（只留下時間）、你們累積的羈絆、信任、熟悉和已經到過的分級、她怎麼稱呼你，以及她對你的印象、和你相處的方式、還沒聊完的事、你們的梗、會員頁上她對你說的那句話，和她記下心情變化時引用的話；你自己取名送她的禮物上你的名字也會拿掉（禮物留在她的收藏裡，不寫是誰送的；還在等她回答的那一份會退回給你）。";
/** What it leaves, and why. */
export const FORGET_KEEPS =
  "不會刪除：她對你的不滿（負的羈絆、心結，被扣掉的信任和好感）不會因此消失；事件紀錄裡的其他事（只有擁有者能在管理面板清除）；以及和你無關、也不是從你的話整理出來的記憶。用關鍵字忘記時，只刪符合的記憶，聊天紀錄、羈絆和她對你的印象都不變。之後你再說起同樣的事，她可能會重新記下來。";

const R = {
  showPage: "me:memory:page",
  forgetAsk: "me:memory:forget:ask",
  forgetAll: "me:memory:forget:all",
  forgetKeyword: "me:memory:forget:keyword",
  forgetNo: "me:memory:forget:no",
} as const;

export interface MemoryCommandDeps {
  services: ServiceLookup;
  clock?: Clock;
}

/** What `forget` would take from someone, as far as a place may show it. */
export interface OwnMemories {
  records: MemoryRecord[];
  person: PersonId | null;
  /** Ids of the records derived from what they said (the rest are about them). */
  derived: ReadonlySet<string>;
}

/**
 * The records about `account`, then the ones derived from what they said, newest first, keeping
 * what `visible` allows. `me memory show` passes the scopes of the invocation, the member page its own
 * rule. `derived: false` skips those: finding them walks every memory.
 */
export async function ownMemories(
  engine: MemoryEngine,
  account: AccountRef,
  visible: (record: MemoryRecord, person: PersonId | null) => boolean,
  options: { derived?: boolean } = {},
): Promise<OwnMemories> {
  const person = await engine.personOf(account);
  const own = (await engine.memoriesOf(person, account, false)).filter((r) => visible(r, person));
  const found =
    options.derived === false
      ? { records: [] }
      : await engine.derivedFrom(person, account, new Set(own.map((r) => r.id)));
  const derived = found.records.filter((r) => r.superseded_by === null && visible(r, person));
  const records = [...own, ...derived].sort(
    (a, b) => Date.parse(b.created_at) - Date.parse(a.created_at) || (b.id < a.id ? -1 : 1),
  );
  return { records, person, derived: new Set(derived.map((r) => r.id)) };
}

class Handler {
  readonly clock: Clock;

  constructor(
    readonly engine: MemoryEngine,
    readonly deps: MemoryCommandDeps,
  ) {
    this.clock = deps.clock ?? systemClock;
  }

  /**
   * What `forget` would take, as far as it may be shown in the invocation's context: the
   * records about the invoker, then the ones derived from what they said (`derived`).
   */
  async visible(inv: Invocation): Promise<OwnMemories> {
    // Only the invoker is "in" the context of the reply, so DM memories show up only in the
    // invoker's own DM.
    return ownMemories(this.engine, inv.invoker, (r, person) =>
      hasScope(visibleScopes(inv.context, [inv.invoker], person === null ? [] : [person]), r.scope),
    );
  }

  async show(inv: Invocation, page: number): Promise<CommandReply> {
    const { records, derived } = await this.visible(inv);
    if (records.length === 0) return notice("info", "在這裡，她還沒有記得關於你的事。");
    const now = toTimestamp(this.clock.now());
    const view = pageOf(records, page, PAGE_SIZE);
    const lines = view.items.map(
      (r) =>
        `〔${kindLabel(r.kind)}・${originLabel(r)}〕${truncate(r.content.replaceAll("\n", " "), 160)}\n-# ${relativeDate(r.created_at, now)}・${evidenceLabel(r)}${derived.has(r.id) ? "・出自你說的話" : ""}`,
    );
    const blocks: CardBlock[] = [
      { type: "text", text: lines.join("\n") },
      ...pageButtons(view, (p) => componentId(R.showPage, p)),
      {
        type: "buttons",
        buttons: [{ id: componentId(R.forgetAsk), label: "全部忘記", style: "danger" }],
      },
      {
        type: "muted",
        text: "這是她整理出來的記憶,不是聊天紀錄。完整內容用 /me 的「匯出」。",
      },
    ];
    return cardReply(blocks, {
      title: `她記得的事（${records.length}）`,
      accent: "brand",
      session: {},
    });
  }

  async export(inv: Invocation): Promise<CommandReply> {
    const { records, derived } = await this.visible(inv);
    if (records.length === 0) return notice("info", "在這裡沒有關於你的記憶可以匯出。");
    const now = toTimestamp(this.clock.now());
    const json = `${JSON.stringify(
      records.map((r) =>
        exportItem(r, effectiveConfidence(this.engine.config, r, now), derived.has(r.id)),
      ),
      null,
      2,
    )}\n`;
    const name = `memories-${toTimestamp(this.clock.now()).slice(0, 10)}.json`;
    return cardReply([{ type: "text", text: `已匯出 ${records.length} 筆記憶。` }], {
      title: "匯出記憶",
      accent: "success",
      files: [{ name, data: json, contentType: "application/json" }],
    });
  }

  async forget(inv: Invocation, keyword: string | null): Promise<CommandReply> {
    const person = await this.engine.personOf(inv.invoker);
    const report = await this.engine.forget(person, inv.invoker, keyword);
    // Her notebook pages about them go with "all" (a keyword names memories, not pages).
    const notebook = this.deps.services.get(NotebookKey);
    const pages =
      keyword === null && person !== null && notebook ? await notebook.forgetPerson(person) : 0;
    const n = report.deleted + pages;
    // Said as it is: what went, how much of it was not about the person themselves, what stayed.
    const detail = [forgetBreakdown(report), FORGET_KEEPS].filter((t) => t !== "").join("\n");
    if (keyword === null) {
      return n === 0
        ? notice("info", "她本來就沒有記得關於你的事。", unverifiedNote(report) || FORGET_KEEPS)
        : notice("success", `已讓她忘記關於你的 ${n} 件事。`, detail);
    }
    return n === 0
      ? notice("info", `她沒有記得和「${keyword}」有關的事。`, unverifiedNote(report) || null)
      : notice("success", `已讓她忘記和「${keyword}」有關的 ${n} 件事。`, detail);
  }

  askForget(raw: string): CommandReply {
    const target = raw.trim();
    if (target === "") return notice("warn", "請輸入要忘記的關鍵字。");
    if (target.toLowerCase() === "all") {
      return confirm({
        title: "忘記全部",
        text: "確定要讓她忘記關於你的所有事嗎？這無法復原。",
        detail: `${FORGET_REMOVES}\n${FORGET_KEEPS}\n需要備份的話，請先按 /me 的「匯出」。`,
        confirmId: componentId(R.forgetAll),
        cancelId: componentId(R.forgetNo),
        confirmLabel: "全部忘記",
      });
    }
    const reply = confirm({
      title: "忘記",
      text: `確定要讓她忘記和「${truncate(target, 50)}」有關的事嗎？這無法復原。`,
      detail: `${FORGET_REMOVES}\n${FORGET_KEEPS}`,
      confirmId: componentId(R.forgetKeyword),
      cancelId: componentId(R.forgetNo),
      confirmLabel: "忘記",
    });
    // The keyword may hold any text, so it travels in the panel session, not the id.
    reply.session = { data: { keyword: target } };
    return reply;
  }
}

function truncate(s: string, max: number): string {
  const chars = [...s];
  return chars.length <= max ? s : `${chars.slice(0, max - 1).join("")}…`;
}

const round2 = (x: number) => Math.round(x * 100) / 100;

/** RFC 3339 with `+00:00` instead of `Z`. */
function rfc3339(ts: string): string {
  return new Date(ts)
    .toISOString()
    .replace(/\.000Z$/, "Z")
    .replace(/Z$/, "+00:00");
}

/** How many went, by why, and what could not be checked. */
function forgetBreakdown(report: ForgetReport): string {
  const parts: string[] = [];
  if (report.about > 0) parts.push(`關於你的 ${report.about} 件`);
  if (report.derived > 0) parts.push(`你告訴她或從你的話整理出來的 ${report.derived} 件`);
  const lines = parts.length > 0 ? [`其中${parts.join("、")}。`] : [];
  const unverified = unverifiedNote(report);
  if (unverified !== "") lines.push(unverified);
  return lines.join("\n");
}

function unverifiedNote(report: ForgetReport): string {
  return report.unverified > 0
    ? `另有 ${report.unverified} 件記憶的來源事件已從事件紀錄移除，無法確認是否出自你，沒有刪除。`
    : "";
}

function originLabel(r: MemoryRecord): string {
  switch (r.origin ?? "unknown") {
    case "experienced":
      return "親歷";
    case "told":
      return r.source ? `聽 ${r.source.name} 說` : "聽說";
    case "unknown":
      return "來源不明";
  }
}

function evidenceLabel(r: MemoryRecord): string {
  const refs = r.source_events ?? [];
  if (refs.length === 0) return "舊資料，沒有證據";
  return refs.some(isEventRef) ? `有 ${refs.length} 筆證據` : "只有聊天紀錄當證據";
}

function exportItem(r: MemoryRecord, effective: number, derived: boolean): Record<string, unknown> {
  return {
    kind: r.kind,
    content: r.content,
    derived_from_you: derived,
    origin: r.origin ?? "unknown",
    said_by: r.source?.name ?? null,
    source_events: r.source_events ?? [],
    importance: round2(r.importance),
    confidence: round2(r.confidence),
    effective_confidence: round2(effective),
    scope: scopeLabel(r.scope),
    created_at: rfc3339(r.created_at),
    due: r.due === null ? null : rfc3339(r.due),
  };
}

function kindLabel(kind: MemoryKind): string {
  switch (kind) {
    case "episode":
      return "經歷";
    case "fact":
      return "事實";
    case "self_note":
      return "她的筆記";
    case "followup":
      return "之後要問";
  }
}

function unregister(registry: CommandRegistry): void {
  for (const path of PATHS) registry.unregister(path);
}

function register(registry: CommandRegistry, handler: Handler): void {
  const showRoutes: AnyComponentRoute[] = [
    defineRoute<number>({
      route: R.showPage,
      parse: (p) => intParam(p[0]),
      handle: async (inv, page) => ComponentResult.update(await handler.show(inv, page)),
    }),
  ];
  registry.register(
    commandSpec("me memory show", "查看她記得的關於你的事（只有你看得到）", {
      permission: "memory.self.show",
      ephemeral: true,
    }),
    (inv) => handler.show(inv, 0),
    { components: showRoutes },
  );

  registry.register(
    commandSpec("me memory export", "把她記得的關於你的事匯出成 JSON 檔", {
      permission: "memory.self.export",
      ephemeral: true,
    }),
    (inv) => handler.export(inv),
  );

  const forgetRoutes: AnyComponentRoute[] = [
    { route: R.forgetAsk, handle: () => ComponentResult.update(handler.askForget("all")) },
    {
      route: R.forgetAll,
      handle: async (inv: ComponentInvocation) =>
        ComponentResult.update(await handler.forget(inv, null)),
    },
    {
      route: R.forgetKeyword,
      requiresSession: true,
      handle: async (inv: ComponentInvocation) => {
        const data = inv.session?.data;
        const keyword =
          data &&
          typeof data === "object" &&
          !Array.isArray(data) &&
          typeof data.keyword === "string"
            ? data.keyword
            : null;
        if (keyword === null)
          return ComponentResult.reply(notice("warn", "這張面板過期了，再打一次 /me。"));
        return ComponentResult.update(await handler.forget(inv, keyword));
      },
    },
    { route: R.forgetNo, handle: () => ComponentResult.update(cancelled()) },
  ];
  registry.register(
    commandSpec("me memory forget", "讓她忘記關於你的事（關鍵字，或 all 忘記全部）", {
      args: [argSpec("target", "要忘記的關鍵字，或輸入 all 忘記全部", ArgKind.string)],
      permission: "memory.self.forget",
      ephemeral: true,
    }),
    (inv) => handler.askForget(inv.str("target") ?? ""),
    { components: forgetRoutes },
  );
}

/**
 * Remembers which registry the commands went into, so they can be removed on stop and
 * re-registered when the `commands` module provides a different registry.
 */
export class MemoryCommands {
  #installed: CommandRegistry | null = null;

  /** Registers the commands in `registry` unless already there. */
  install(registry: CommandRegistry, engine: MemoryEngine, deps: MemoryCommandDeps): void {
    if (this.#installed === registry) return;
    if (this.#installed !== null) {
      unregister(this.#installed);
      this.#installed = null;
    }
    const handler = new Handler(engine, deps);
    try {
      register(registry, handler);
      this.#installed = registry;
    } catch (error) {
      log.warn({ error: errorMessage(error) }, "could not register memory commands");
      unregister(registry);
    }
  }

  uninstall(): void {
    if (this.#installed !== null) {
      unregister(this.#installed);
      this.#installed = null;
    }
  }
}
