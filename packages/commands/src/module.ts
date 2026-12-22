import {
  defineManifest,
  type Module,
  type ModuleContext,
  type ModuleManifest,
  type ServiceLookup,
  sleep,
} from "@miyoria/runtime/kernel";
import { type AccountRef, AuthorizerKey, Events } from "@miyoria/types";
import { z } from "zod";
import { registerCard } from "./card.js";
import { registerKeepsakes } from "./keepsakes.js";
import { registerMenus } from "./menus.js";
import { registerPanels } from "./panels.js";
import { Permissions, parseAccount } from "./perms.js";
import { CommandRegistry, CommandRegistryKey, type Visibility } from "./registry.js";
import { SiteKey } from "./site.js";

export { CommandRegistryKey } from "./registry.js";

/**
 * `[modules.commands]` config section.
 *
 * ```toml
 * [modules.commands]
 * owners = ["discord:123456789012345678"]
 *
 * # Who sees the replies of an operation: "public" (the channel) or "private" (only the invoker).
 * # Key: its path or a group prefix; the longest match wins over the declaration.
 * # Warnings and errors are always private.
 * [modules.commands.visibility]
 * "queue song list" = "private"
 * ```
 */
export const CommandsConfigSchema = z.object({
  /**
   * Accounts with the `owner` role, as `"platform:id"`. The one place to configure owners;
   * `[modules.auth] owners` is still read for compatibility.
   */
  owners: z.array(z.string()).default([]),
  /**
   * Link to the privacy policy, shown on `/me` (the privacy page). Without one the
   * panel says that none has been provided. Must be an `https://` URL.
   */
  privacy_policy_url: z
    .string()
    .refine((url) => /^https:\/\/\S+$/u.test(url), "must be an https:// URL")
    .nullable()
    .default(null),
  /**
   * Visibility overrides: operation path (`"queue song list"`) or group prefix (`"me"`) to `"public"` /
   * `"private"`. Without an entry the command's own declaration applies. Warnings and errors
   * stay private either way.
   */
  visibility: z.record(z.string().min(1), z.enum(["public", "private"])).default({}),
});

export interface CommandsModuleOptions {
  /** More owners from elsewhere in the config (the app passes `[modules.auth] owners`). */
  owners?: readonly string[];
  /** The site's origin, for the links to it; `null` when the config names none. */
  site?: string | null;
}

/**
 * Module `commands`: provides the `CommandRegistry` service and registers the four commands
 * (`/me`, `/card`, `/song`, `/miyo`; see `panels.ts` and `card.ts`) and the context menus. With
 * a site address it also provides `SiteKey`.
 *
 * The registry outlives restarts of this module, so commands other modules registered once at
 * their start stay registered. It also provides its `Permissions` as a fallback `Authorizer`
 * whenever no other module (normally `auth`) provides one, and puts it back after that module
 * stops.
 */
export class CommandsModule implements Module {
  static readonly ID = "commands";

  readonly manifest: ModuleManifest = defineManifest(CommandsModule.ID, "Commands", {
    icon: "command",
    category: "platform",
    description: "Cross-platform command framework and built-in commands",
    configSchema: CommandsConfigSchema,
  });

  readonly #extraOwners: readonly string[];
  readonly #site: string | null;
  #registry: CommandRegistry | null = null;

  constructor(options: CommandsModuleOptions = {}) {
    this.#extraOwners = [...(options.owners ?? [])];
    this.#site = options.site ?? null;
  }

  async start(ctx: ModuleContext): Promise<void> {
    const config = ctx.config(CommandsConfigSchema);
    const owners = uniqueOwners([...config.owners, ...this.#extraOwners]);
    let registry = this.#registry;
    if (registry === null) {
      registry = new CommandRegistry(new Permissions(owners), {
        services: ctx.services,
        clock: ctx.clock,
      });
      this.#registry = registry;
    } else {
      registry.permissions().setOwners(owners);
      registry.withServices(ctx.services);
    }
    registry.setVisibility(config.visibility as Record<string, Visibility>);
    if (this.#site !== null) ctx.provide(SiteKey, this.#site);
    registerBuiltins(registry, ctx, { policyUrl: config.privacy_policy_url, site: this.#site });
    if (Object.keys(config.visibility).length > 0) {
      const shown = registry;
      ctx.spawn("visibility-check", (signal) => warnUnknownVisibility(ctx, shown, signal));
    }
    ctx.provide(CommandRegistryKey, registry);
    const perms = registry.permissions();
    provideFallback(ctx, perms);

    const events = ctx.subscribe(Events.SystemModuleState.type);
    ctx.spawn("authorizer-fallback", async () => {
      for await (const _ of events) provideFallback(ctx, perms);
    });
  }
}

/**
 * Other modules register their commands while the app boots, so the keys of the visibility
 * table are checked once the registry has been quiet for a while.
 */
async function warnUnknownVisibility(
  ctx: ModuleContext,
  registry: CommandRegistry,
  signal: AbortSignal,
): Promise<void> {
  let seen = -1;
  for (let round = 0; round < 12 && seen !== registry.version(); round++) {
    seen = registry.version();
    try {
      await sleep(VISIBILITY_QUIET_MS, signal);
    } catch {
      return; // the module stopped
    }
  }
  const unknown = registry.unknownVisibility();
  if (unknown.length > 0) {
    ctx.log.warn({ keys: unknown }, "[modules.commands.visibility] names no command, ignored");
  }
}

/** The registry counts as settled after this long without a registration. */
const VISIBILITY_QUIET_MS = 5_000;

function uniqueOwners(owners: readonly string[]): AccountRef[] {
  const out = new Map<string, AccountRef>();
  for (const raw of owners) {
    const account = parseAccount(raw);
    out.set(`${account.platform}:${account.id}`, account);
  }
  return [...out.values()];
}

function provideFallback(ctx: ModuleContext, fallback: Permissions): void {
  if (ctx.services.get(AuthorizerKey) === undefined) ctx.provide(AuthorizerKey, fallback);
}

/** Registers the context menus and the four commands (`/me`, `/card`, `/song`, `/miyo`). */
export function registerBuiltins(
  registry: CommandRegistry,
  ctx: { readonly services: ServiceLookup },
  options: { policyUrl?: string | null; site?: string | null } = {},
): void {
  const site = options.site ?? null;
  registerMenus(registry, { services: ctx.services });
  registerKeepsakes(registry, ctx.services);
  registerCard(registry, ctx.services, site);
  registerPanels(registry, {
    services: ctx.services,
    policyUrl: options.policyUrl ?? null,
    site,
  });
}
