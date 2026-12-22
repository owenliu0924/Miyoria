import {
  configureLogging,
  defineManifest,
  EventBus,
  type Module,
  type ModuleContext,
  ServiceRegistry,
  Supervisor,
  SupervisorKey,
} from "@miyoria/runtime/kernel";
import { type AuditEntry, type AuditLog, AuditLogKey } from "@miyoria/store";
import { type Authorizer, AuthorizerKey, Events, is } from "@miyoria/types";
import { describe, expect, it, vi } from "vitest";
import {
  CommandMount,
  type CommandRegistry,
  CommandRegistryKey,
  CommandReply,
  CommandsConfigSchema,
  CommandsModule,
  commandSpec,
  notice,
  parseAccount,
  SITE,
  SiteKey,
  withSiteLink,
} from "../src/index.js";
import { guildContext, inv } from "./helpers.js";

class Dummy implements Module {
  readonly manifest = defineManifest("dummy", "Dummy");

  async start(ctx: ModuleContext): Promise<void> {
    ctx.spawn(
      "idle",
      (signal) => new Promise((resolve) => signal.addEventListener("abort", () => resolve())),
    );
  }
}

/** A module that registers one command once at its start, through `CommandMount`. */
class Registers implements Module {
  readonly manifest = defineManifest("registers", "Registers", { optional: ["commands"] });
  readonly mount = new CommandMount(
    "registers",
    (registry) =>
      registry.register(commandSpec("stream status", "x"), () => CommandReply.text("ok")),
    (registry) => {
      registry.unregister("stream status");
    },
  );

  async start(ctx: ModuleContext): Promise<void> {
    this.mount.attach(ctx);
  }

  async stop(): Promise<void> {
    this.mount.detach();
  }
}

async function boot(
  config: Record<string, unknown> = {},
): Promise<{ sup: Supervisor; reg: CommandRegistry }> {
  const services = new ServiceRegistry();
  const sup = new Supervisor({ bus: new EventBus(), services });
  services.provide("app", SupervisorKey, sup);
  await sup.register(new CommandsModule(), { owners: ["discord:1"], ...config }, true);
  await sup.register(new Dummy(), null, true);
  await sup.startAll();
  return { sup, reg: services.require(CommandRegistryKey) };
}

const inGuild = (path: string, invoker: string, args: Record<string, string> = {}) =>
  inv(path, invoker, args, guildContext);

describe("commands module", () => {
  it("discord_gets_exactly_four_commands", async () => {
    const { sup, reg } = await boot();
    expect(reg.slashSpecs().map((s) => [s.path.join(" "), s.ephemeral])).toEqual([
      ["card", true],
      ["me", true],
      ["song", false],
      ["miyo", false],
    ]);
    // An operation another module brings is not one more command.
    reg.register(commandSpec("voice join", "讓她加入語音"), () => CommandReply.text("ok"));
    expect(reg.slashSpecs()).toHaveLength(4);
    const auth = sup.services.require(AuthorizerKey);
    expect(auth.allows(parseAccount("discord:1"), "admin.x")).toBe(true);
    expect(auth.allows(parseAccount("discord:5"), "admin.x")).toBe(false);
    await sup.stopAll();
    expect(sup.services.get(AuthorizerKey)).toBeUndefined();
  });

  it("gives_the_site_address_to_whoever_links_to_it", async () => {
    const services = new ServiceRegistry();
    const sup = new Supervisor({ bus: new EventBus(), services });
    await sup.register(new CommandsModule({ site: "https://miyo.example" }), {}, true);
    await sup.startAll();
    expect(services.get(SiteKey)).toBe("https://miyo.example");
    const reply = withSiteLink(CommandReply.text("x"), services, SITE.wallet, "錢包");
    expect(reply.card).toBeUndefined();
    const linked = withSiteLink(notice("info", "x"), services, SITE.wallet, "錢包");
    expect(JSON.stringify(linked.card)).toContain("https://miyo.example/me/wallet");
    const none = withSiteLink(notice("info", "x"), new ServiceRegistry(), SITE.wallet, "錢包");
    expect(none).toEqual(notice("info", "x"));
    await sup.stopAll();
  });

  it("visibility_comes_from_the_config", async () => {
    expect(CommandsConfigSchema.parse({}).visibility).toEqual({});
    expect(() => CommandsConfigSchema.parse({ visibility: { "me wallet": "hidden" } })).toThrow();
    const { sup, reg } = await boot({
      visibility: { song: "private", card: "public" },
    });
    expect(reg.get(["song"])?.ephemeral).toBe(true);
    expect(reg.get(["card"])?.ephemeral).toBe(false);
    // Untouched commands keep their declaration.
    expect(reg.get(["me"])?.ephemeral).toBe(true);
    expect(reg.get(["miyo"])?.ephemeral).toBe(false);
    await sup.stopAll();
  });

  it("unknown_visibility_paths_are_warned_about_once_the_registry_is_quiet", async () => {
    const lines: string[] = [];
    configureLogging({
      level: "warn",
      destination: { write: (line: string) => void lines.push(line) },
    });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let sup: Supervisor | undefined;
    try {
      ({ sup } = await boot({ visibility: { "me wallett": "private", song: "private" } }));
      await vi.advanceTimersByTimeAsync(12_000);
    } finally {
      vi.useRealTimers();
      configureLogging({ level: "silent" });
    }
    const warned = lines.filter((l) => l.includes("modules.commands.visibility"));
    expect(warned).toHaveLength(1);
    expect(warned[0]).toContain("me wallett");
    expect(warned[0]).not.toContain('"song"');
    await sup?.stopAll();
  });

  it("restarting_commands_keeps_the_registry_and_everyones_commands", async () => {
    const services = new ServiceRegistry();
    const sup = new Supervisor({ bus: new EventBus(), services });
    services.provide("app", SupervisorKey, sup);
    const registers = new Registers();
    await sup.register(new CommandsModule(), { owners: ["discord:1"] }, true);
    await sup.register(registers, null, true);
    await sup.startAll();
    const reg = services.require(CommandRegistryKey);
    expect(reg.get(["stream", "status"])).toBeDefined();
    await sup.restart("commands");
    const after = services.require(CommandRegistryKey);
    expect(after).toBe(reg);
    expect(after.get(["stream", "status"])).toBeDefined();
    expect(after.get(["miyo"])).toBeDefined();
    // Disabled, then enabled again: the mount is still in the same registry.
    await sup.disable("commands");
    await sup.enable("commands");
    expect(services.require(CommandRegistryKey).get(["stream", "status"])).toBeDefined();
    expect(registers.mount.registry).toBe(reg);
    await sup.stopAll();
    expect(reg.get(["stream", "status"])).toBeUndefined();
  });

  it("uses_the_authorizer_service_and_audits", async () => {
    const services = new ServiceRegistry();
    const audit: AuditEntry[] = [];
    const log: AuditLog = {
      append: async (entry) => {
        audit.push(entry);
      },
      recent: async () => audit,
    };
    // Allows only `admin.thing.view`, and only in guild `10` with role `r1`.
    const guildOnly: Authorizer = {
      allows: () => false,
      allowsSubject: (subject, node) =>
        subject.context?.scope === "10" &&
        subject.platform_roles.length === 1 &&
        subject.platform_roles[0] === "r1" &&
        node === "admin.thing.view",
    };
    services.provide("app", AuthorizerKey, guildOnly);
    services.provide("app", AuditLogKey, log);
    const sup = new Supervisor({ bus: new EventBus(), services });
    await sup.register(new CommandsModule(), { owners: ["discord:1"] }, true);
    await sup.startAll();
    const reg = services.require(CommandRegistryKey);
    const own = { permission: "admin.thing.view", ephemeral: true };
    reg.register(commandSpec("admin thing", "x", own), () => CommandReply.text("reached"));

    // The owner is denied: the service decides, not the fallback.
    const denied = await reg.dispatch(inGuild("admin thing", "1"));
    expect(denied.text).toContain("權限");
    const withRole = inGuild("admin thing", "5");
    withRole.platform_roles = ["r1"];
    const listed = await reg.dispatch(withRole);
    expect(listed.text).toBe("reached");
    expect((await reg.dispatch(inGuild("song", "5"))).card).toBeDefined();

    // Only admin nodes are audited, denials too.
    expect(audit).toHaveLength(2);
    expect(audit[0]).toMatchObject({
      action: "admin thing",
      actor: "discord:1",
      ok: false,
      detail: { outcome: "denied" },
    });
    expect(audit[1]).toMatchObject({ actor: "discord:5", ok: true });
    // The app's authorizer was kept.
    expect(services.require(AuthorizerKey).allows(parseAccount("discord:1"), "x")).toBe(false);
    await sup.stopAll();
  });

  it("owners_come_from_the_config_and_the_app", async () => {
    const services = new ServiceRegistry();
    const sup = new Supervisor({ bus: new EventBus(), services });
    await sup.register(
      new CommandsModule({ owners: ["discord:9"] }),
      { owners: ["discord:1"] },
      true,
    );
    await sup.startAll();
    const perms = services.require(CommandRegistryKey).permissions();
    expect(perms.isOwner(parseAccount("discord:1"))).toBe(true);
    expect(perms.isOwner(parseAccount("discord:9"))).toBe(true);
    await sup.stopAll();
  });

  it("rejects_bad_owner_config", async () => {
    const bus = new EventBus();
    const states = bus.subscribe("system.module.state");
    const sup = new Supervisor({ bus, services: new ServiceRegistry() });
    await sup.register(new CommandsModule(), { owners: ["123"] }, true);
    await sup.startAll();
    for (;;) {
      const env = await states.recv();
      if (env !== null && is(Events.SystemModuleState, env) && env.data.state === "failed") {
        expect(env.data.reason).toContain("invalid account `123`");
        break;
      }
    }
    expect(CommandsConfigSchema.parse({}).owners).toEqual([]);
    await sup.stopAll();
  });

  it("fallback_authorizer_returns_after_the_auth_module_stops", async () => {
    const services = new ServiceRegistry();
    const sup = new Supervisor({ bus: new EventBus(), services });
    // Stand-in for the `auth` module: provides an Authorizer while running.
    const auth: Authorizer = { allows: () => true, allowsSubject: () => true };
    class FakeAuth implements Module {
      readonly manifest = defineManifest("auth", "Auth");
      async start(ctx: ModuleContext): Promise<void> {
        ctx.provide(AuthorizerKey, auth);
      }
    }
    await sup.register(new CommandsModule(), { owners: ["discord:1"] }, true);
    await sup.register(new FakeAuth(), null, true);
    await sup.startAll();
    // Whoever provided last wins; after `auth` stops, the fallback must be back.
    await sup.disable("auth");
    const fallback = services.require(AuthorizerKey);
    expect(fallback).not.toBe(auth);
    expect(fallback.allows(parseAccount("discord:1"), "owner.x")).toBe(true);
    expect(fallback.allows(parseAccount("discord:2"), "owner.x")).toBe(false);
    await sup.stopAll();
  });
});
