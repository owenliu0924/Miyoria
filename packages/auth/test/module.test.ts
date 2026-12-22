import {
  type CommandRegistry,
  CommandRegistryKey,
  CommandReply,
  CommandsModule,
  commandName,
  commandSpec,
  Invocation,
  type ResolvedUser,
} from "@miyoria/commands";
import { EventBus, ServiceRegistry, Supervisor } from "@miyoria/runtime/kernel";
import { AuditLogKey, AuthStoreKey } from "@miyoria/store";
import {
  type AccountRef,
  type Authorizer,
  AuthorizerKey,
  type ContextKey,
  Events,
  is,
  type Subject,
} from "@miyoria/types";
import { afterEach, describe, expect, test } from "vitest";
import { AuthModule, AuthService, AuthServiceKey } from "../src/index.js";
import { FakeAudit, FakeAuthStore } from "./fake.js";

const acc = (id: string): AccountRef => ({ platform: "discord", id });

const ctx = (guild: string): ContextKey => ({
  platform: "discord",
  scope: guild,
  channel: `${guild}-chan`,
  kind: "channel",
});

const subject = (id: string, guild: string, roles: string[] = []): Subject => ({
  account: acc(id),
  context: ctx(guild),
  platform_roles: roles,
  is_guild_admin: false,
});

/** `path` with `args`, by `who` in guild `g1`. */
function inv(path: string, who: string, args: Record<string, string> = {}): Invocation {
  const invocation = Invocation.create(path, acc(who), ctx("g1"));
  for (const [k, v] of Object.entries(args)) invocation.withArg(k, v);
  return invocation;
}

function asGuildAdmin(invocation: Invocation): Invocation {
  invocation.invoker_is_guild_admin = true;
  return invocation;
}

async function eventually(f: () => boolean): Promise<void> {
  for (let i = 0; i < 200; i++) {
    if (f()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error("condition not reached");
}

class Harness {
  readonly services = new ServiceRegistry();
  readonly sup: Supervisor;

  private constructor(
    readonly store: FakeAuthStore,
    readonly audit: FakeAudit,
  ) {
    this.sup = new Supervisor({ bus: new EventBus(), services: this.services });
  }

  static async boot(store = new FakeAuthStore()): Promise<Harness> {
    const h = new Harness(store, new FakeAudit());
    h.services.provide("app", AuthStoreKey, store);
    h.services.provide("app", AuditLogKey, h.audit);
    await h.sup.register(new CommandsModule(), { owners: ["discord:1"] }, true);
    await h.sup.register(new AuthModule(), null, true);
    await h.sup.startAll();
    return h;
  }

  registry(): CommandRegistry {
    return this.services.require(CommandRegistryKey);
  }

  authorizer(): Authorizer {
    return this.services.require(AuthorizerKey);
  }

  async run(invocation: Invocation): Promise<string> {
    return (await this.registry().dispatch(invocation)).text;
  }
}

let harness: Harness | undefined;

afterEach(async () => {
  await harness?.sup.stopAll();
  harness = undefined;
});

async function boot(store?: FakeAuthStore): Promise<Harness> {
  harness = await Harness.boot(store);
  return harness;
}

describe("auth module", () => {
  test("seeds_roles_and_replaces_the_fallback", async () => {
    const h = await boot();
    expect(h.store.roleList).toHaveLength(7);
    const auth = h.authorizer();
    expect(auth.allows(acc("1"), "owner.shutdown")).toBe(true);
    // The fallback would allow unknown non-admin nodes; RBAC does not.
    expect(auth.allows(acc("5"), "zzz.unknown")).toBe(false);
    expect(auth.allows(acc("5"), "voice.join")).toBe(true);
    const admin = { ...subject("2", "g1"), is_guild_admin: true };
    expect(auth.allowsSubject(admin, "admin.module.toggle")).toBe(true);
    expect(auth.allowsSubject(admin, "owner.shutdown")).toBe(false);
    // Only what the admin panel has no page for.
    expect(
      h
        .registry()
        .specs()
        .map(commandName)
        .filter((c) => c.startsWith("admin")),
    ).toEqual(["admin perm allow", "admin perm clear", "admin perm deny", "admin role whois"]);
    const denied = await h.run(inv("admin role whois", "5"));
    expect(denied, denied).toContain("權限");
  });

  test("mappings_are_preloaded_and_explained", async () => {
    const store = new FakeAuthStore();
    store.mappingList.push({
      platform: "discord",
      guild: "g1",
      platform_role: "r-trusted",
      role: "trusted",
    });
    const h = await boot(store);
    h.registry().register(
      commandSpec("probe", "Needs a trusted node", { permission: "tools.probe" }),
      () => CommandReply.public("ok"),
    );

    // Not cached yet: dispatch preloads the guild's mappings first.
    const probe = inv("probe", "7");
    probe.platform_roles = ["r-trusted"];
    expect(await h.run(probe)).toBe("ok");
    expect(await h.run(inv("probe", "7"))).not.toBe("ok");

    await h.services.require(AuthServiceKey).mapRole("discord:1", {
      platform: "discord",
      guild: "g1",
      platform_role: "r-mod",
      role: "moderator",
    });
    expect(h.authorizer().allowsSubject(subject("8", "g1", ["r-mod"]), "admin.channel.mode")).toBe(
      true,
    );

    const whois = inv("admin role whois", "1", { user: "8" });
    const resolved: ResolvedUser = {
      display_name: "eight",
      platform_roles: ["r-mod", "r-trusted"],
      is_guild_admin: false,
    };
    whois.resolved_users["8"] = resolved;
    const reply = await h.run(whois);
    expect(reply, reply).toContain("的角色是 `moderator`");
    expect(reply, reply).toContain("<@&r-mod> 的對應");
    expect(reply, reply).toContain("`trusted`");
  });

  test("node_overrides", async () => {
    const h = await boot();
    const auth = h.authorizer();
    let reply = await h.run(
      asGuildAdmin(inv("admin perm deny", "2", { role: "user", node: "voice.join" })),
    );
    expect(reply, reply).toContain("已禁止 `user` 在這個伺服器使用 `voice.join`");
    expect(auth.allowsSubject(subject("9", "g1"), "voice.join")).toBe(false);
    expect(auth.allowsSubject(subject("9", "g2"), "voice.join")).toBe(true);

    // `admin role whois` lists the overrides in force here.
    const shown = await h.run(inv("admin role whois", "1", { user: "9" }));
    expect(shown, shown).toContain("voice.join");
    // The commands framework audits `admin.*` commands too, including denials.
    expect(h.audit.actions()).toContainEqual(["admin perm deny", true]);

    reply = await h.run(
      asGuildAdmin(inv("admin perm allow", "2", { role: "user", node: "owner.shutdown" })),
    );
    expect(reply, reply).toContain("你本身沒有");
    reply = await h.run(
      asGuildAdmin(inv("admin perm allow", "2", { role: "user", node: "Bad Node" })),
    );
    expect(reply, reply).toContain("格式不正確");

    reply = await h.run(
      asGuildAdmin(inv("admin perm clear", "2", { role: "user", node: "voice.join" })),
    );
    expect(reply, reply).toContain("已移除");
    expect(auth.allowsSubject(subject("9", "g1"), "voice.join")).toBe(true);
    expect(h.audit.actions()).toContainEqual(["perm.set", true]);
  });

  test("survives_commands_restart_and_restores_fallback_on_stop", async () => {
    const h = await boot();
    const path = ["admin", "role", "whois"];
    await h.sup.restart("commands");
    await eventually(() => h.services.get(CommandRegistryKey)?.get(path) !== undefined);
    // Still the RBAC authorizer.
    expect(h.services.get(AuthorizerKey)).toBeInstanceOf(AuthService);
    expect(h.services.get(AuthServiceKey)).toBeInstanceOf(AuthService);

    await h.sup.disable("auth");
    await eventually(() => !(h.services.get(AuthorizerKey) instanceof AuthService));
    expect(h.registry().get(path)).toBeUndefined();

    await h.sup.enable("auth");
    expect(h.services.get(AuthorizerKey)).toBeInstanceOf(AuthService);
    expect(h.registry().get(path)).toBeDefined();
  });
});

describe("auth module config", () => {
  test("owners_come_from_auth_and_commands_config", async () => {
    const services = new ServiceRegistry();
    services.provide("app", AuthStoreKey, new FakeAuthStore());
    const sup = new Supervisor({ bus: new EventBus(), services });
    await sup.register(new CommandsModule(), { owners: ["discord:1"] }, true);
    await sup.register(new AuthModule(), { owners: ["discord:2"] }, true);
    await sup.startAll();
    try {
      const auth = services.require(AuthorizerKey);
      expect(auth.allows(acc("1"), "owner.shutdown")).toBe(true);
      expect(auth.allows(acc("2"), "owner.shutdown")).toBe(true);
      expect(auth.allows(acc("3"), "owner.shutdown")).toBe(false);
    } finally {
      await sup.stopAll();
    }
  });

  test("invalid_owner_fails_the_start", async () => {
    const bus = new EventBus();
    const states = bus.subscribe("system.module.state");
    const services = new ServiceRegistry();
    services.provide("app", AuthStoreKey, new FakeAuthStore());
    const sup = new Supervisor({ bus, services });
    await sup.register(new AuthModule(), { owners: ["nope"] }, true);
    await sup.startAll();
    try {
      for (;;) {
        const env = await states.recv();
        if (env !== null && is(Events.SystemModuleState, env) && env.data.state === "failed") {
          expect(env.data.reason).toContain("invalid account `nope`");
          break;
        }
      }
    } finally {
      await sup.stopAll();
    }
  });

  test("works_without_commands_and_audit", async () => {
    const services = new ServiceRegistry();
    services.provide("app", AuthStoreKey, new FakeAuthStore());
    const sup = new Supervisor({ bus: new EventBus(), services });
    await sup.register(new AuthModule(), null, true);
    await sup.startAll();
    try {
      expect(services.require(AuthorizerKey).allows(acc("5"), "voice.join")).toBe(true);
      expect(services.has(CommandRegistryKey)).toBe(false);
    } finally {
      await sup.stopAll();
    }
  });
});
