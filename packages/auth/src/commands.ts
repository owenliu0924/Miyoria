// What the admin panel has no page for: `admin perm allow | deny | clear` (overrides of a node in
// a server or channel) and `admin role whois` (why someone has a role here, and the overrides in
// force). Assigning roles and mapping server roles is on the panel's access page.
//
// Besides the command's permission node, every change is limited by rank: the invoker may only
// override roles ranked strictly below their own effective role. Global changes are judged by the
// invoker's global role, so a guild admin cannot change other guilds. Config owners may do
// everything.

import {
  ArgKind,
  type ArgSpec,
  argSpec,
  type CardBlock,
  type Choice,
  type CommandRegistry,
  CommandRegistryKey,
  type CommandReply,
  type CommandSpec,
  cardReply,
  commandSpec,
  type Invocation,
  notice,
} from "@miyoria/commands";
import { getLogger, type ServiceLookup } from "@miyoria/runtime/kernel";
import type { AuthScope, RoleDefinition } from "@miyoria/store";
import { type AccountRef, accountSubject, type Subject, sameAccount } from "@miyoria/types";
import { isValidPattern } from "./node.js";
import { candidateEquals, outranks, type Resolution, type Source, scopeCovers } from "./resolve.js";
import { type AuthService, accountString, errorChain } from "./service.js";

const log = getLogger("auth.commands");

export const COMMAND_PATHS = [
  "admin role whois",
  "admin perm allow",
  "admin perm deny",
  "admin perm clear",
] as const;

const NODE_WHOIS = "admin.role.whois";
const NODE_PERM = "admin.perm.set";

/**
 * Remembers which registry the commands went into, so they can be removed on stop and
 * re-registered when the `commands` module provides a different registry.
 */
export class AuthCommands {
  #installed: CommandRegistry | null = null;

  /** Registers the commands in the current `CommandRegistry` service, if any and not done already. */
  install(services: ServiceLookup, service: AuthService): void {
    const registry = services.get(CommandRegistryKey);
    if (!registry) {
      log.debug("no command registry, auth commands not registered");
      return;
    }
    if (this.#installed === registry) return;
    if (this.#installed) {
      unregister(this.#installed);
      this.#installed = null;
    }
    try {
      register(registry, service);
      this.#installed = registry;
    } catch (error) {
      log.warn({ error: errorChain(error) }, "could not register auth commands");
      unregister(registry);
    }
  }

  uninstall(): void {
    if (this.#installed) {
      unregister(this.#installed);
      this.#installed = null;
    }
  }
}

function unregister(registry: CommandRegistry): void {
  for (const path of COMMAND_PATHS) registry.unregister(path);
}

type Handler = (service: AuthService, inv: Invocation) => Promise<CommandReply>;

function add(registry: CommandRegistry, service: AuthService, spec: CommandSpec, handler: Handler) {
  const roleSuggestions = (_inv: Invocation, value: string): Choice[] => {
    const q = value.trim().toLowerCase();
    return service
      .roles()
      .filter((r) => q === "" || r.name.includes(q))
      .map((r) => ({ name: `${r.name}（等級 ${r.rank}）`, value: r.name }));
  };
  const hasRoleArg = spec.args.some((a) => a.name === "role");
  registry.register(
    { ...spec, ephemeral: true },
    (inv) => handler(service, inv),
    hasRoleArg ? { autocomplete: { role: roleSuggestions } } : {},
  );
}

const scopeArg = (): ArgSpec =>
  argSpec(
    "scope",
    "範圍（預設：伺服器內為 guild，私訊中為 global）",
    ArgKind.choice(["global", "guild", "channel"]),
    { required: false },
  );

const userArg = (description: string, required = true): ArgSpec =>
  argSpec("user", description, ArgKind.user, { required });

const roleArg = (): ArgSpec => argSpec("role", "Miyoria 角色，例如 moderator", ArgKind.string);

function register(registry: CommandRegistry, service: AuthService): void {
  add(
    registry,
    service,
    commandSpec("admin role whois", "查詢某人在這裡實際生效的角色與原因", {
      args: [userArg("對象（預設為你自己）", false)],
      permission: NODE_WHOIS,
    }),
    whois,
  );
  for (const op of ["allow", "deny", "clear"] as const) {
    add(
      registry,
      service,
      commandSpec(PERM_OPS[op].path, PERM_OPS[op].description, {
        args: [
          roleArg(),
          argSpec("node", "權限節點，例如 queue.skip 或 queue.*", ArgKind.string),
          scopeArg(),
        ],
        permission: NODE_PERM,
      }),
      (svc, inv) => perm(svc, inv, op),
    );
  }
}

type PermOp = "allow" | "deny" | "clear";

const PERM_OPS: Record<PermOp, { path: string; description: string }> = {
  allow: { path: "admin perm allow", description: "在某個範圍允許角色使用權限節點" },
  deny: { path: "admin perm deny", description: "在某個範圍禁止角色使用權限節點" },
  clear: { path: "admin perm clear", description: "移除某個範圍的權限節點覆寫" },
};

/** An early exit with the reply to send. */
class Refusal extends Error {
  override readonly name = "Refusal";

  constructor(readonly reply: CommandReply) {
    super(reply.text);
  }
}

/** Runs `body`, turning a `Refusal` into its reply. */
async function replying(body: () => Promise<CommandReply>): Promise<CommandReply> {
  try {
    return await body();
  } catch (error) {
    if (error instanceof Refusal) return error.reply;
    throw error;
  }
}

function failed(error: unknown): CommandReply {
  const chain = errorChain(error);
  log.warn({ error: chain }, "auth command failed");
  return notice("error", "操作失敗。", chain);
}

/** Runs a store-backed change; a failure becomes a `failed` refusal. */
async function guarded<T>(work: Promise<T>): Promise<T> {
  try {
    return await work;
  } catch (error) {
    throw new Refusal(failed(error));
  }
}

const actor = (inv: Invocation): string => accountString(inv.invoker);
const code = (s: string) => `\`${s}\``;

function who(account: AccountRef): string {
  return account.platform === "discord" ? `<@${account.id}>` : accountString(account);
}

function platformRole(inv: Invocation, id: string): string {
  return inv.context.platform === "discord" ? `<@&${id}>` : code(id);
}

function scopeLabel(inv: Invocation, scope: AuthScope): string {
  switch (scope.type) {
    case "global":
      return "全域";
    case "guild":
      return inv.context.scope === scope.guild ? "這個伺服器" : `伺服器 ${scope.guild}`;
    case "channel":
      if (scope.context.channel === inv.context.channel) return "這個頻道";
      return scope.context.platform === "discord"
        ? `<#${scope.context.channel}>`
        : `頻道 ${scope.context.channel}`;
  }
}

function sourceLabel(inv: Invocation, source: Source): string {
  switch (source.type) {
    case "config_owner":
      return "設定檔中的擁有者";
    case "assignment":
      return `${scopeLabel(inv, source.scope)}的指派（由 ${source.granted_by}）`;
    case "platform_role":
      return `身分組 ${platformRole(inv, source.platform_role)} 的對應`;
    case "guild_admin":
      return "伺服器管理員";
    case "default":
      return "預設角色";
  }
}

function parseScope(inv: Invocation): AuthScope {
  const guild = inv.context.scope;
  const inGuild = (scope: AuthScope): AuthScope => {
    if (guild !== null) return scope;
    throw new Refusal(notice("warn", "私訊中沒有伺服器或頻道範圍，請使用 global。"));
  };
  const scope = inv.str("scope");
  if ((scope === null && guild === null) || scope === "global") return { type: "global" };
  if (scope === null || scope === "guild") {
    return inGuild({ type: "guild", platform: inv.context.platform, guild: guild ?? "" });
  }
  return inGuild({ type: "channel", context: inv.context });
}

function roleNamed(svc: AuthService, inv: Invocation): RoleDefinition {
  const name = (inv.str("role") ?? "").trim().toLowerCase();
  const role = svc.role(name);
  if (!role) {
    throw new Refusal(
      notice("warn", `找不到角色 ${code(name)}。`, "所有角色在管理面板的「權限」頁。"),
    );
  }
  return role;
}

/**
 * The invoker as seen in `scope` (global changes are judged without the guild context),
 * checked against `node`.
 */
function authority(
  svc: AuthService,
  inv: Invocation,
  scope: AuthScope,
  node: string,
): { subject: Subject; resolution: Resolution } {
  const subject = scope.type === "global" ? accountSubject(inv.invoker) : inv.subject();
  if (!svc.check(subject, node)) {
    throw new Refusal(notice("error", "你在這個範圍沒有進行這項變更的權限。", `需要權限：${node}`));
  }
  return { subject, resolution: svc.resolve(subject) };
}

function outrank(resolution: Resolution, role: RoleDefinition): void {
  if (!outranks(resolution, role.rank)) {
    throw new Refusal(notice("error", `角色 ${code(role.name)} 的等級不低於你的角色，無法變更。`));
  }
}

async function whois(svc: AuthService, inv: Invocation): Promise<CommandReply> {
  const target = inv.account("user") ?? inv.invoker;
  const subject = inv.subjectFor(target);
  await svc.preload(subject);
  const r = svc.resolve(subject);
  const blocks: CardBlock[] = [
    {
      type: "text",
      text: `${who(target)} 在這裡的角色是 ${code(r.effective.role)}（等級 ${r.effective.rank}）。\n原因：${sourceLabel(
        inv,
        r.effective.source,
      )}`,
    },
  ];
  const others = r.candidates
    .filter((c) => !candidateEquals(c, r.effective))
    .map((c) => `${code(c.role)}（${sourceLabel(inv, c.source)}）`);
  if (others.length > 0)
    blocks.push({ type: "text", text: `其他符合的角色：${others.join("、")}` });
  const unknown =
    !sameAccount(target, inv.invoker) &&
    target.platform === inv.context.platform &&
    !Object.hasOwn(inv.resolved_users, target.id);
  if (unknown && inv.context.scope !== null) {
    blocks.push({ type: "muted", text: "看不到對方的身分組，只計算了指派的角色。" });
  }
  const overrides = svc.overrides().filter((o) => scopeCovers(o.scope, inv.context));
  if (overrides.length > 0) {
    const lines = overrides.map(
      (o) =>
        `${code(o.role)} 在${scopeLabel(inv, o.scope)}${o.allow ? "允許" : "禁止"} ${code(o.node)}`,
    );
    blocks.push({ type: "separator" });
    blocks.push({ type: "text", text: `**在這裡生效的覆寫**\n${lines.join("\n")}` });
  }
  return cardReply(blocks, { title: "角色查詢", accent: "neutral" });
}

function perm(svc: AuthService, inv: Invocation, op: PermOp): Promise<CommandReply> {
  return replying(async () => {
    const role = roleNamed(svc, inv);
    const node = (inv.str("node") ?? "").trim();
    if (!isValidPattern(node)) {
      throw new Refusal(
        notice("warn", `權限節點 ${code(node)} 的格式不正確。`, "範例：queue.skip 或 queue.*"),
      );
    }
    const scope = parseScope(inv);
    const { subject: meSubject, resolution: me } = authority(svc, inv, scope, NODE_PERM);
    outrank(me, role);
    // Allowing (or lifting a deny) must not hand out more than one has.
    if (op !== "deny" && !svc.check(meSubject, node)) {
      throw new Refusal(notice("error", `你本身沒有 ${code(node)} 權限，無法授予其他角色。`));
    }
    const place = scopeLabel(inv, scope);
    if (op === "clear") {
      const removed = await guarded(svc.removeOverride(actor(inv), scope, role.name, node));
      return removed
        ? notice("success", `已移除 ${code(role.name)} 在${place}對 ${code(node)} 的覆寫。`)
        : notice("info", `${code(role.name)} 在${place}沒有 ${code(node)} 的覆寫。`);
    }
    const allow = op === "allow";
    await guarded(svc.setOverride(actor(inv), { scope, role: role.name, node, allow }));
    return notice(
      "success",
      `已${allow ? "允許" : "禁止"} ${code(role.name)} 在${place}使用 ${code(node)}。`,
    );
  });
}
