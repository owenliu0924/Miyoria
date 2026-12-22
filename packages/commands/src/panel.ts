// Panels: one message that holds a whole feature's controls.
//
// A panel command (`/me`, `/song`, `/miyo`) answers with a card that has status lines, the
// controls of the current page and a way to the other pages (a selector, or buttons). Every
// control runs an existing operation (its `path`) through the registry, so permission nodes,
// argument checks, auditing and replies stay where the feature put them. A control is shown only
// when the operation exists and the invoker's node allows it; the same checks run again when it
// is pressed, because component ids can be forged.
//
// A panel is public or private like any command (`CommandSpec.ephemeral`, overridable in the
// configuration). A private panel is the invoker's own message. A public one is shared: anyone
// in the channel can press it, and a press always runs as the presser with the presser's own
// permissions. What the shared message shows never depends on private data: status lines of
// private commands are left out, and answers of private commands (and any press by someone
// other than the opener) are ephemeral messages to the presser, never written into it.
//
// Controls:
//
// - a button runs the command, or opens a modal for its arguments first;
// - a choice select offers the choices of one argument and runs the command with the pick;
// - a toggle shows an on/off setting and flips it;
// - `confirm` puts a red confirm card in front.
//
// Answers: failures are ephemeral notices; a plain success notice is written into the panel
// itself; a rich answer (a list, a file, a card with controls) is a message of its own, public
// when the command declares itself public. Replies from the commands are system text, never
// her voice.
//
// Component ids: `mi:<command>:<route>:<page>:<action>`.

import { errorMessage, getLogger, type ServiceLookup, withTimeout } from "@miyoria/runtime/kernel";
import {
  type AnyComponentRoute,
  ComponentInvocation,
  ComponentResult,
  componentId,
  defineRoute,
} from "./components.js";
import { UserResolverKey } from "./direct.js";
import type { CommandRegistry } from "./registry.js";
import {
  type ButtonStyle,
  type CardBlock,
  type CardButton,
  type CommandReply,
  cardReply,
  confirm,
  notice,
} from "./reply.js";
import {
  type ArgValue,
  type CommandSpec,
  type Invocation,
  type InvocationData,
  type ResolvedUser,
  splitPath,
} from "./spec.js";

const log = getLogger("commands.panel");

/** How long a status line may take before the panel shows it as unavailable. */
export const STATUS_TIMEOUT_MS = 2_500;
const STATUS_MAX_CHARS = 700;
/** The page selector: the page is the picked value. */
const PICKED = "-";

/** A modal text field that fills one argument of the command. */
export interface FieldAsk {
  /** Argument name of the command; also the field id. */
  arg: string;
  label: string;
  style?: "short" | "paragraph";
  placeholder?: string;
  /** Default: the command's own `required`. */
  required?: boolean;
  maxLength?: number;
}

export interface PanelAction {
  /** Unique within the panel; `[a-z0-9-]`. */
  id: string;
  label: string;
  /** The command this control runs, e.g. `"voice join"`. */
  path: string;
  style?: ButtonStyle;
  /** Fixed arguments. */
  args?: Record<string, ArgValue>;
  /** Ask for arguments in a modal first. */
  ask?: { title: string; fields: FieldAsk[] };
  /** A select with the choices of this argument (the label of each value comes from `labels`). */
  choice?: { arg: string; placeholder: string; labels?: Readonly<Record<string, string>> };
  /** Ask before running (red confirm card). */
  confirm?: string;
  /**
   * An on/off setting: `path` run without arguments reports it under `key` (`CommandReply.state`),
   * and run with `arg` set to `on` or `off` changes it. The button shows the state and flips it;
   * a state the command does not report hides the button.
   */
  toggle?: { key: string; arg: string };
}

export interface StatusLine {
  /** A view command (no side effects) whose answer is shown on the page. */
  path: string;
  label: string;
  args?: Record<string, ArgValue>;
}

export interface PanelPage {
  /** `[a-z0-9-]`. */
  id: string;
  label: string;
  /** One line in the page selector. */
  description: string;
  intro?: readonly string[];
  status?: readonly StatusLine[];
  actions: readonly PanelAction[];
  /** Show the page even when none of its controls is available to the invoker. */
  alwaysVisible?: boolean;
  /** Add a refresh button. */
  refresh?: boolean;
  /** Pages opened by a button of this one (for a panel without a selector). */
  nav?: readonly string[];
  /** Link buttons, after the controls. */
  links?: readonly CardButton[];
  /** Extra blocks after the controls (hints). */
  extra?: readonly CardBlock[];
}

export interface PanelDef {
  /** The slash command: one lowercase word. */
  command: string;
  title: string;
  description: string;
  pages: readonly PanelPage[];
  /** The command's own options (e.g. `/song song:`). */
  args?: CommandSpec["args"];
  permission?: string;
  /** `true` = the panel is private to whoever opens it. Default `false` (public). */
  ephemeral?: boolean;
  /** `false`: no page selector; pages are opened by `nav` buttons and lead back to the first. */
  selector?: boolean;
  /** An option that runs the operation `path` with it instead of opening the panel. */
  run?: { arg: string; path: string };
}

/** What a page render knows. */
interface PanelView {
  registry: CommandRegistry;
  inv: Invocation;
}

interface Usable {
  action: PanelAction;
  spec: CommandSpec;
}

interface PageState {
  page: PanelPage;
  usable: Usable[];
}

// ---- running commands ---------------------------------------------------------------------

const REFUSE_UNRESOLVED = notice(
  "warn",
  "無法確認對方的身分組，操作已取消。",
  "請稍後再試，或確認她看得到對方。",
);

/**
 * Runs the command `path` for the invoker of `inv`, as if they had typed it. Commands that take
 * a person other than the invoker get that person's roles from the platform first; when that
 * fails the call is refused, because rank checks would otherwise treat the person as a plain
 * member.
 */
export async function runCommand(
  registry: CommandRegistry,
  services: ServiceLookup | null,
  inv: Invocation,
  path: string,
  args: Record<string, ArgValue>,
  /** `audit: false` for a read the panel makes by itself (see `DispatchIo.audit`). */
  options: { audit?: boolean } = {},
): Promise<CommandReply> {
  const words = splitPath(path);
  const spec = registry.get(words);
  const resolved: Record<string, ResolvedUser> = { ...inv.resolved_users };
  if (spec) {
    const others = spec.args
      .filter((a) => a.kind.type === "user")
      .map((a) => args[a.name])
      .filter((v): v is string => typeof v === "string" && v !== "")
      .map((v) => mentionedId(v))
      .filter((id) => id !== inv.invoker.id);
    const missing = others.filter((id) => !Object.hasOwn(resolved, id));
    if (missing.length > 0 && inv.context.scope !== null) {
      const resolver = services?.get(UserResolverKey);
      try {
        const found = resolver ? await resolver.resolveUsers(inv.context, missing) : {};
        Object.assign(resolved, found);
      } catch (error) {
        log.warn({ path, error: errorMessage(error) }, "cannot resolve users for a panel action");
      }
      if (missing.some((id) => !Object.hasOwn(resolved, id))) return REFUSE_UNRESOLVED;
    }
  }
  const data: InvocationData = {
    path: words,
    args,
    invoker: inv.invoker,
    invoker_display_name: inv.invoker_display_name,
    context: inv.context,
    invoker_is_guild_admin: inv.invoker_is_guild_admin,
    platform_roles: inv.platform_roles,
    resolved_users: resolved,
  };
  return registry.dispatch(data, {
    ...(inv.canFollowUp() ? { followUp: (reply: CommandReply) => inv.followUp(reply) } : {}),
    ...(options.audit === false ? { audit: false } : {}),
  });
}

/** `<@123>` / `<@!123>` / `123` → `123`. */
function mentionedId(raw: string): string {
  const match = /^<@!?(\d+)>$/u.exec(raw.trim());
  return match?.[1] ?? raw.trim();
}

// ---- views --------------------------------------------------------------------------------

function memo(inv: Invocation): (node: string) => Promise<boolean> {
  const cache = new Map<string, Promise<boolean>>();
  return (node) => {
    if (node === "") return Promise.resolve(true);
    let hit = cache.get(node);
    if (!hit) {
      hit = inv.allowed(node);
      cache.set(node, hit);
    }
    return hit;
  };
}

async function usableActions(
  view: PanelView,
  page: PanelPage,
  allowed: (node: string) => Promise<boolean>,
): Promise<Usable[]> {
  const out: Usable[] = [];
  for (const action of page.actions) {
    const spec = view.registry.get(splitPath(action.path));
    if (!spec || !(await allowed(spec.permission))) continue;
    out.push({ action, spec });
  }
  return out;
}

function clip(text: string, max: number): string {
  const chars = [...text.trim()];
  return chars.length <= max ? chars.join("") : `${chars.slice(0, max - 1).join("")}…`;
}

async function statusBlock(
  view: PanelView,
  services: ServiceLookup | null,
  line: StatusLine,
  allowed: (node: string) => Promise<boolean>,
  shared: boolean,
): Promise<CardBlock | null> {
  const spec = view.registry.get(splitPath(line.path));
  if (!spec || !(await allowed(spec.permission))) return null;
  // A shared message is read by everyone: only what the channel may see goes into it.
  if (shared && spec.ephemeral) return null;
  const reply = await withTimeout(
    // Drawing a page is not something anyone did: no audit entry per refresh.
    runCommand(
      view.registry,
      services,
      view.inv,
      line.path,
      { ...line.args },
      { audit: false },
    ).catch((error: unknown) => {
      log.debug({ path: line.path, error: errorMessage(error) }, "status line failed");
      return null;
    }),
    STATUS_TIMEOUT_MS,
  );
  if (reply === undefined) return { type: "muted", text: `${line.label}：讀取逾時` };
  if (reply === null || reply.tone === "warn" || reply.tone === "error") return null;
  return { type: "text", text: `**${line.label}**\n${clip(reply.text, STATUS_MAX_CHARS)}` };
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** The pages the invoker can use, each with its usable controls. */
async function pageStates(
  def: PanelDef,
  view: PanelView,
  allowed: (node: string) => Promise<boolean>,
): Promise<PageState[]> {
  const out: PageState[] = [];
  for (const page of def.pages) {
    const usable = await usableActions(view, page, allowed);
    if (usable.length > 0 || page.alwaysVisible) out.push({ page, usable });
  }
  return out;
}

// ---- rendering ----------------------------------------------------------------------------

export interface PanelOptions {
  services: ServiceLookup | null;
}

interface PanelRoutes {
  page: string;
  do: string;
  pdo: string;
  ask: string;
  pask: string;
  sel: string;
  psel: string;
  yes: string;
  pyes: string;
}

/** Everything a panel does, built once per registration. */
class Panel {
  readonly routes: PanelRoutes;

  constructor(
    readonly def: PanelDef,
    readonly registry: CommandRegistry,
    readonly options: PanelOptions,
  ) {
    const c = def.command;
    this.routes = {
      page: `${c}:page`,
      do: `${c}:do`,
      pdo: `${c}:pdo`,
      ask: `${c}:ask`,
      pask: `${c}:pask`,
      sel: `${c}:sel`,
      psel: `${c}:psel`,
      yes: `${c}:yes`,
      pyes: `${c}:pyes`,
    };
  }

  /** Whether the panel itself is a public command. */
  #panelPublic(): boolean {
    const spec = this.registry.panelSpec(this.def.command);
    return spec !== undefined && !spec.ephemeral;
  }

  /**
   * `true` when the command answers the channel, not just the invoker. A private panel keeps
   * everything private: it is the invoker's own space.
   */
  #public(spec: CommandSpec): boolean {
    return this.#panelPublic() && !spec.ephemeral;
  }

  /**
   * Whether the message this view is drawn into is shared with the channel: a public panel
   * seen by its opener. Opening a panel asks the registry; a press reads the session (a public
   * panel's session is not initiator-only). Anyone else gets a private copy.
   */
  #shared(inv: Invocation): boolean {
    if (inv instanceof ComponentInvocation) {
      const session = inv.session;
      return (
        session !== null && !session.initiator_only && sameAccount(session.initiator, inv.invoker)
      );
    }
    return this.#panelPublic();
  }

  /** Replaces the panel message, unless it is not the presser's: then a private copy. */
  #update(inv: ComponentInvocation, reply: CommandReply): ComponentResult {
    const session = inv.session;
    if (session !== null && !sameAccount(session.initiator, inv.invoker)) {
      return ComponentResult.reply({ ...reply, ephemeral: true });
    }
    return ComponentResult.update(reply);
  }

  async render(
    inv: Invocation,
    pageId: string | null,
    note: string | null = null,
  ): Promise<CommandReply> {
    const view: PanelView = { registry: this.registry, inv };
    const allowed = memo(inv);
    const shared = this.#shared(inv);
    const states = await pageStates(this.def, view, allowed);
    const current = states.find((s) => s.page.id === pageId) ?? states[0];
    if (!current) {
      return notice("warn", "你沒有可以使用的項目。", "需要的權限由管理者設定。");
    }
    const { page, usable } = current;
    const blocks: CardBlock[] = [];
    if (note) blocks.push({ type: "text", text: note }, { type: "separator" });
    blocks.push({ type: "text", text: `**${page.label}**　${page.description}` });
    if (page.intro && page.intro.length > 0) {
      blocks.push({ type: "muted", text: page.intro.join("\n") });
    }
    const [lines, settings] = await Promise.all([
      Promise.all(
        (page.status ?? []).map((line) =>
          statusBlock(view, this.options.services, line, allowed, shared),
        ),
      ),
      this.#settings(inv, usable),
    ]);
    for (const line of lines) if (line) blocks.push(line);
    blocks.push(...this.#controls(page, usable, settings, states));
    if (page.extra) blocks.push(...page.extra);

    if (this.def.selector !== false && states.length > 1) {
      blocks.push({ type: "separator" });
      blocks.push({
        type: "select",
        select: {
          id: componentId(this.routes.page, PICKED),
          placeholder: "切換分類",
          options: states.map((s) => ({
            label: s.page.label,
            value: s.page.id,
            description: s.page.description,
            default: s.page.id === page.id,
          })),
        },
      });
    }
    // A shared panel is open to everyone's presses; a private one only to its opener.
    return cardReply(blocks, {
      title: this.def.title,
      accent: "neutral",
      session: { initiatorOnly: !shared },
    });
  }

  /** The settings the page's toggles show, by operation path and key. */
  async #settings(
    inv: Invocation,
    usable: readonly Usable[],
  ): Promise<Map<string, Readonly<Record<string, boolean>>>> {
    const paths = new Set(usable.filter((u) => u.action.toggle).map((u) => u.action.path));
    const out = new Map<string, Readonly<Record<string, boolean>>>();
    await Promise.all(
      [...paths].map(async (path) => {
        const reply = await withTimeout(
          runCommand(this.registry, this.options.services, inv, path, {}, { audit: false }).catch(
            (error: unknown) => {
              log.debug({ path, error: errorMessage(error) }, "settings of a panel failed");
              return null;
            },
          ),
          STATUS_TIMEOUT_MS,
        );
        if (reply?.state) out.set(path, reply.state);
      }),
    );
    return out;
  }

  #controls(
    page: PanelPage,
    usable: readonly Usable[],
    settings: ReadonlyMap<string, Readonly<Record<string, boolean>>>,
    states: readonly PageState[],
  ): CardBlock[] {
    const blocks: CardBlock[] = [];
    const buttons: CardButton[] = [];
    const selects: CardBlock[] = [];
    for (const { action, spec } of usable) {
      if (action.choice) {
        selects.push(this.#choiceSelect(page, action, spec));
        continue;
      }
      const route = this.#public(spec) ? this.routes.pdo : this.routes.do;
      if (action.toggle) {
        const on = settings.get(action.path)?.[action.toggle.key];
        if (on === undefined) continue;
        buttons.push({
          id: componentId(route, page.id, toggleId(action, !on)),
          label: `${action.label}：${on ? "開" : "關"}`,
          style: on ? "success" : "secondary",
        });
        continue;
      }
      buttons.push({
        id: componentId(route, page.id, action.id),
        label: action.label,
        style: action.style ?? "secondary",
      });
    }
    for (const id of page.nav ?? []) {
      const to = states.find((s) => s.page.id === id)?.page;
      if (to) {
        buttons.push({
          id: componentId(this.routes.page, to.id),
          label: to.label,
          style: "secondary",
        });
      }
    }
    if (page.refresh) {
      buttons.push({
        id: componentId(this.routes.page, page.id),
        label: "重新整理",
        style: "secondary",
      });
    }
    const first = this.def.pages[0];
    if (this.def.selector === false && first && page.id !== first.id) {
      buttons.push({
        id: componentId(this.routes.page, first.id),
        label: "返回",
        style: "secondary",
      });
    }
    const links = page.links ?? [];
    if (buttons.length > 0 || selects.length > 0 || links.length > 0) {
      blocks.push({ type: "separator" });
    }
    for (const row of chunk(buttons, 5)) blocks.push({ type: "buttons", buttons: row });
    blocks.push(...selects);
    for (const row of chunk(links, 5)) blocks.push({ type: "buttons", buttons: row });
    return blocks;
  }

  #choiceSelect(page: PanelPage, action: PanelAction, spec: CommandSpec): CardBlock {
    const choice = action.choice as NonNullable<PanelAction["choice"]>;
    const arg = spec.args.find((a) => a.name === choice.arg);
    const values = arg?.kind.type === "choice" ? arg.kind.choices : [];
    return {
      type: "select",
      select: {
        id: componentId(
          this.#public(spec) ? this.routes.psel : this.routes.sel,
          page.id,
          action.id,
        ),
        placeholder: choice.placeholder,
        options: values.map((v) => ({ label: choice.labels?.[v] ?? v, value: v })),
      },
    };
  }

  // ---- interactions ------------------------------------------------------------------

  /** The reply of a finished action: into the panel, or a message of its own. */
  async #finish(
    inv: ComponentInvocation,
    reply: CommandReply,
    page: string,
    isPublic: boolean,
  ): Promise<ComponentResult> {
    if (reply.tone === "warn" || reply.tone === "error") return ComponentResult.reply(reply);
    // Into the panel only when the panel is the presser's own private message.
    if (isPublic || !plain(reply) || this.#shared(inv)) return ComponentResult.reply(reply);
    return this.#update(inv, await this.render(inv, page, reply.text));
  }

  #find(pageId: string, actionId: string): { page: PanelPage; action: PanelAction } | null {
    const page = this.def.pages.find((p) => p.id === pageId);
    for (const action of page?.actions ?? []) {
      if (page && action.toggle) {
        for (const on of [true, false]) {
          if (toggleId(action, on) !== actionId) continue;
          return { page, action: { ...action, args: { [action.toggle.arg]: on ? "on" : "off" } } };
        }
      } else if (page && action.id === actionId) return { page, action };
    }
    return null;
  }

  /** Revalidates a control: the command exists and the invoker may run it. */
  async #check(inv: ComponentInvocation, action: PanelAction): Promise<CommandSpec | null> {
    const spec = this.registry.get(splitPath(action.path));
    if (!spec) return null;
    return (await memo(inv)(spec.permission)) ? spec : null;
  }

  routesList(): AnyComponentRoute[] {
    const R = this.routes;
    const parseRef = (p: readonly string[]) => {
      const [page, action] = p;
      return page && action ? { page, action } : null;
    };
    type Ref = NonNullable<ReturnType<typeof parseRef>>;
    const common = { requiresSession: true } as const;

    const press = (isPublic: boolean) =>
      defineRoute<Ref>({
        route: isPublic ? R.pdo : R.do,
        ...common,
        ephemeral: !isPublic,
        parse: parseRef,
        handle: async (inv, ref) => this.#press(inv, ref, isPublic),
      });
    const submit = (isPublic: boolean) =>
      defineRoute<Ref>({
        route: isPublic ? R.pask : R.ask,
        ...common,
        ephemeral: !isPublic,
        parse: parseRef,
        handle: async (inv, ref) => this.#submit(inv, ref, isPublic),
      });
    const accept = (isPublic: boolean) =>
      defineRoute<Ref>({
        route: isPublic ? R.pyes : R.yes,
        ...common,
        ephemeral: !isPublic,
        parse: parseRef,
        handle: async (inv, ref) => this.#run(inv, ref, {}, isPublic),
      });

    const choose = (isPublic: boolean) =>
      defineRoute<Ref>({
        route: isPublic ? R.psel : R.sel,
        ...common,
        ephemeral: !isPublic,
        parse: parseRef,
        handle: async (inv, ref) => {
          const found = this.#find(ref.page, ref.action);
          const value = inv.values[0];
          if (!found?.action.choice || value === undefined) {
            return ComponentResult.reply(notice("error", "控制項資料無效。"));
          }
          return this.#run(inv, ref, { [found.action.choice.arg]: value }, isPublic);
        },
      });

    return [
      defineRoute<{ page: string | null }>({
        route: R.page,
        ...common,
        parse: (p) => ({ page: p[0] === undefined || p[0] === PICKED ? null : p[0] }),
        handle: async (inv, { page }) =>
          this.#update(inv, await this.render(inv, page ?? inv.values[0] ?? null)),
      }),
      press(false),
      press(true),
      submit(false),
      submit(true),
      accept(false),
      accept(true),
      choose(false),
      choose(true),
    ];
  }

  async #press(
    inv: ComponentInvocation,
    ref: { page: string; action: string },
    isPublic: boolean,
  ): Promise<ComponentResult> {
    const found = this.#find(ref.page, ref.action);
    if (!found) return ComponentResult.reply(notice("warn", "這個控制項已失效，請重新開啟面板。"));
    const { action } = found;
    const spec = await this.#check(inv, action);
    if (!spec) return ComponentResult.reply(notice("error", "你不能進行這個操作。"));
    if (action.ask) {
      const route = isPublic ? this.routes.pask : this.routes.ask;
      return ComponentResult.modal({
        id: componentId(route, ref.page, ref.action),
        title: action.ask.title,
        fields: action.ask.fields.map((f) => {
          const arg = spec.args.find((a) => a.name === f.arg);
          return {
            id: f.arg,
            label: f.label,
            ...(f.style ? { style: f.style } : {}),
            ...(f.placeholder ? { placeholder: f.placeholder } : {}),
            required: f.required ?? arg?.required ?? true,
            ...(f.maxLength ? { maxLength: f.maxLength } : {}),
          };
        }),
      });
    }
    if (action.confirm) {
      const route = isPublic ? this.routes.pyes : this.routes.yes;
      const card = confirm({
        title: action.label,
        text: action.confirm,
        confirmId: componentId(route, ref.page, ref.action),
        cancelId: componentId(this.routes.page, ref.page),
        confirmLabel: action.label,
      });
      // The confirm card is for the presser alone: never over a shared panel.
      return this.#shared(inv) ? ComponentResult.reply(card) : this.#update(inv, card);
    }
    return this.#run(inv, ref, {}, isPublic);
  }

  async #submit(
    inv: ComponentInvocation,
    ref: { page: string; action: string },
    isPublic: boolean,
  ): Promise<ComponentResult> {
    const found = this.#find(ref.page, ref.action);
    if (!found?.action.ask) return ComponentResult.reply(notice("error", "控制項資料無效。"));
    const extra: Record<string, ArgValue> = {};
    for (const field of found.action.ask.fields) {
      const value = inv.field(field.arg);
      if (value !== "") extra[field.arg] = value;
    }
    return this.#run(inv, ref, extra, isPublic);
  }

  async #run(
    inv: ComponentInvocation,
    ref: { page: string; action: string },
    extra: Record<string, ArgValue>,
    isPublic: boolean,
  ): Promise<ComponentResult> {
    const found = this.#find(ref.page, ref.action);
    if (!found) return ComponentResult.reply(notice("warn", "這個控制項已失效，請重新開啟面板。"));
    const { action } = found;
    const spec = await this.#check(inv, action);
    if (!spec) return ComponentResult.reply(notice("error", "你不能進行這個操作。"));
    const reply = await runCommand(this.registry, this.options.services, inv, action.path, {
      ...action.args,
      ...extra,
    });
    return this.#finish(inv, reply, ref.page, isPublic && this.#public(spec));
  }
}

/** The control that turns the setting of `action` on or off. */
function toggleId(action: PanelAction, on: boolean): string {
  return `${action.id}-${on ? "on" : "off"}`;
}

function sameAccount(a: { platform: string; id: string }, b: { platform: string; id: string }) {
  return a.platform === b.platform && a.id === b.id;
}

/** A success / info notice with nothing to press: it fits into the panel as a line. */
function plain(reply: CommandReply): boolean {
  if (!reply.card || reply.files || reply.session) return false;
  return reply.card.blocks.every((b) => b.type === "text" || b.type === "muted");
}

/**
 * Registers the panel command `def.command` with its routes. The panel is open to every member
 * (`permission` ""): what it shows follows the presser's permission nodes.
 */
export function registerPanelCommand(
  registry: CommandRegistry,
  def: PanelDef,
  options: PanelOptions,
): void {
  const panel = new Panel(def, registry, options);
  const spec: CommandSpec = {
    path: [def.command],
    description: def.description,
    args: [...(def.args ?? [])],
    permission: def.permission ?? "",
    ephemeral: def.ephemeral ?? false,
  };
  registry.registerPanel(
    spec,
    async (inv) => {
      const value = def.run ? (inv.str(def.run.arg)?.trim() ?? "") : "";
      if (!def.run || value === "") return panel.render(inv, null);
      const { arg, path } = def.run;
      const reply = await runCommand(registry, options.services, inv, path, { [arg]: value });
      return registry.get(splitPath(path))?.ephemeral ? { ...reply, ephemeral: true } : reply;
    },
    { components: panel.routesList(), runs: pathsOf(def) },
  );
}

/** Every operation a panel has a control or status line for. */
export function pathsOf(def: PanelDef): string[] {
  const out = new Set<string>(def.run ? [def.run.path] : []);
  for (const page of def.pages) {
    for (const action of page.actions) out.add(action.path);
    for (const line of page.status ?? []) out.add(line.path);
  }
  return [...out];
}
