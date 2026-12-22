import { ServiceRegistry } from "@miyoria/runtime/kernel";
import { type AuditEntry, AuditLogKey } from "@miyoria/store";
import {
  AuthorizerKey,
  BaseAuthorizer,
  CharacterKey,
  DEFAULT_CHARACTER,
  type Subject,
} from "@miyoria/types";
import { describe, expect, it } from "vitest";
import {
  ArgKind,
  type ArgSpec,
  argSpec,
  type CardBlock,
  CHANNEL_TIERS,
  CommandRegistry,
  type CommandReply,
  type ComponentInvocationData,
  type ComponentOutcome,
  ComponentResult,
  commandSpec,
  type Invocation,
  type Modal,
  notice,
  Permissions,
  panelDefs,
  pathsOf,
  type ResolvedUser,
  registerPanels,
  tierOf,
  type UserResolver,
  UserResolverKey,
} from "../src/index.js";
import { guildContext, inv } from "./helpers.js";

const OWNER = "1";
const MEMBER = "5";

/** Every operation the repository's modules register; only the panels run them. */
const INVENTORY = [
  "admin autonomy pause",
  "admin autonomy resume",
  "admin autonomy status",
  "admin perm allow",
  "admin perm clear",
  "admin perm deny",
  "admin role whois",
  "channel activeness",
  "channel mode",
  "me call",
  "me checkin",
  "me feed",
  "me link",
  "me memory export",
  "me memory forget",
  "me memory show",
  "me privacy",
  "me profile",
  "me quests",
  "me titles",
  "me wallet",
  "me week",
  "queue song list",
  "queue song request",
  "queue song skip",
  "queue song stop",
  "queue song voteskip",
  "stream scene",
  "stream start",
  "stream status",
  "stream stop",
  "voice consent",
  "voice golive start",
  "voice golive status",
  "voice golive stop",
  "voice join",
  "voice leave",
  "voice mode",
];

/** Operations with another way in: the person menu, and the keepsakes' old cards. */
const ELSEWHERE = ["admin person show", "me card"];

const SITE_ORIGIN = "https://miyo.example";

interface Call {
  path: string;
  args: Record<string, unknown>;
  resolved: string[];
}

interface Fake {
  path: string;
  permission?: string;
  ephemeral?: boolean;
  args?: ArgSpec[];
  reply?: (inv: Invocation) => CommandReply;
}

const FAKES: Fake[] = [
  { path: "voice join", permission: "voice.join", ephemeral: false },
  {
    path: "voice consent",
    permission: "voice.consent",
    ephemeral: true,
    args: [argSpec("state", "s", ArgKind.choice(["on", "off"]), { required: false })],
  },
  {
    path: "me privacy",
    permission: "me.privacy",
    ephemeral: true,
    args: ["dm", "approach", "presence"].map((n) =>
      argSpec(n, n, ArgKind.choice(["on", "off"]), { required: false }),
    ),
    reply: (call) =>
      Object.keys(call.args).length > 0
        ? notice("success", "ok me privacy")
        : { ...notice("info", "now"), state: { dm: true, approach: false } },
  },
  { path: "me profile", permission: "me.profile", ephemeral: true },
  {
    path: "me call",
    permission: "me.call",
    ephemeral: true,
    args: [argSpec("name", "n", ArgKind.string)],
  },
  {
    path: "queue song request",
    permission: "queue.song.request",
    ephemeral: false,
    args: [
      argSpec("song", "s", ArgKind.string),
      argSpec("key", "k", ArgKind.integer, { required: false }),
    ],
  },
  { path: "queue song list", permission: "queue.song.list", ephemeral: false },
  { path: "queue song stop", permission: "queue.song.stop", ephemeral: false },
  {
    path: "channel mode",
    permission: "channel.mode.view",
    ephemeral: true,
    args: [
      argSpec("mode", "m", ArgKind.choice(["off", "mention-only", "quiet", "normal", "reset"]), {
        required: false,
      }),
    ],
  },
  { path: "admin autonomy pause", permission: "admin.autonomy.toggle", ephemeral: true },
  {
    path: "admin role whois",
    permission: "admin.role.whois",
    ephemeral: true,
    args: [argSpec("user", "u", ArgKind.user, { required: false })],
  },
];

class Grants extends BaseAuthorizer {
  constructor(private readonly nodes: ReadonlyMap<string, readonly string[]>) {
    super();
  }

  allowsSubject(subject: Subject, node: string): boolean {
    return node === "" || (this.nodes.get(subject.account.id) ?? []).includes(node);
  }
}

function setup(
  options: { grants?: Map<string, string[]>; resolver?: UserResolver; site?: string } = {},
) {
  const services = new ServiceRegistry();
  if (options.grants) services.provide("test", AuthorizerKey, new Grants(options.grants));
  if (options.resolver) services.provide("test", UserResolverKey, options.resolver);
  const registry = new CommandRegistry(Permissions.fromStrings([`discord:${OWNER}`]), {
    services,
  });
  const calls: Call[] = [];
  const fakes = [...FAKES];
  const add = (fake: Fake) => {
    registry.register(
      commandSpec(fake.path, `desc ${fake.path}`, {
        args: fake.args ?? [],
        permission: fake.permission ?? "",
        ephemeral: fake.ephemeral ?? true,
      }),
      (call) => {
        calls.push({
          path: call.path.join(" "),
          args: { ...call.args },
          resolved: Object.keys(call.resolved_users),
        });
        return fake.reply?.(call) ?? notice("success", `ok ${fake.path}`);
      },
    );
  };
  for (const fake of fakes) add(fake);
  registerPanels(registry, {
    services,
    policyUrl: "https://example.com/privacy",
    site: options.site ?? null,
  });
  return { registry, services, calls, add };
}

const session = (id: string) => ({
  initiator: { platform: "discord", id },
  initiator_only: true,
  data: null,
});

function click(
  customId: string,
  invoker: string,
  extra: Partial<ComponentInvocationData> = {},
): ComponentInvocationData {
  return {
    custom_id: customId,
    invoker: { platform: "discord", id: invoker },
    invoker_display_name: invoker,
    context: guildContext,
    invoker_is_guild_admin: false,
    message_id: "m1",
    session: session(invoker),
    ...extra,
  };
}

function blocks(reply: CommandReply): CardBlock[] {
  return reply.card?.blocks ?? [];
}

function buttons(reply: CommandReply) {
  return blocks(reply).flatMap((b) => {
    if (b.type === "buttons") return b.buttons;
    return b.type === "section" ? [b.button] : [];
  });
}

function selectOf(reply: CommandReply) {
  for (const b of blocks(reply)) if (b.type === "select") return b.select;
  return null;
}

function button(reply: CommandReply, label: string) {
  const found = buttons(reply).find((b) => b.label === label);
  if (!found) throw new Error(`no button ${label}: ${buttons(reply).map((b) => b.label)}`);
  return found;
}

async function open(
  registry: CommandRegistry,
  command: string,
  invoker: string,
  args: Record<string, string> = {},
): Promise<CommandReply> {
  return registry.dispatch(inv(command, invoker, args, guildContext));
}

/** Opens `page` of `/me` through its button on the first page. */
async function mePage(registry: CommandRegistry, label: string, who = MEMBER) {
  const home = await open(registry, "me", who);
  return updated(await registry.dispatchComponent(click(button(home, label).id, who)));
}

function resultOf<T extends ComponentOutcome["result"]["type"]>(
  outcome: ComponentOutcome | null,
  type: T,
): Extract<ComponentOutcome["result"], { type: T }> {
  if (outcome === null) throw new Error("not a Miyoria component id");
  expect(outcome.result.type).toBe(type);
  return outcome.result as Extract<ComponentOutcome["result"], { type: T }>;
}

function updated(outcome: ComponentOutcome | null): CommandReply {
  return resultOf(outcome, "update").reply;
}

function replied(outcome: ComponentOutcome | null): CommandReply {
  return resultOf(outcome, "reply").reply;
}

function modalOf(outcome: ComponentOutcome | null): Modal {
  return resultOf(outcome, "modal").modal;
}

describe("registration", () => {
  it("a_slash_platform_gets_the_panels_alone", () => {
    const { registry } = setup();
    expect(registry.slashSpecs().map((s) => s.path.join(" "))).toEqual(["me", "song", "miyo"]);
    expect(registry.slashSpecs().map((s) => s.args.map((a) => a.name))).toEqual([[], ["song"], []]);
    // The operations stay in the registry, for the panels to run.
    expect(registry.specs().some((s) => s.path.join(" ") === "voice join")).toBe(true);
  });

  it("only_a_listed_command_is_shown_beside_them_and_it_cannot_sit_under_a_panel", () => {
    const { registry } = setup();
    const x = () => notice("info", "x");
    registry.register(commandSpec("ext hello", "x"), x);
    expect(registry.slashSpecs()).toHaveLength(3);
    registry.register(commandSpec("ext hello", "x"), x, { listed: true });
    expect(registry.slashSpecs().map((s) => s.path.join(" "))).toContain("ext hello");
    expect(() => registry.register(commandSpec("me i", "x"), x, { listed: true })).toThrow("panel");
  });

  it("registering_twice_replaces_instead_of_duplicating", () => {
    const { registry, services } = setup();
    const before = registry.routes();
    registerPanels(registry, { services });
    expect(registry.routes()).toEqual(before);
    expect(registry.slashSpecs()).toHaveLength(3);
  });

  it("panels_are_open_to_everyone_and_not_gated_by_manage_server", () => {
    const { registry } = setup();
    const panels = registry.slashSpecs();
    for (const spec of panels) expect(spec.permission).toBe("");
    expect(panels.map((s) => [s.path.join(" "), s.ephemeral])).toEqual([
      ["me", true],
      ["song", false],
      ["miyo", false],
    ]);
    expect(registry.groupInfo("me")?.guild_only ?? false).toBe(false);
    expect(registry.groupInfo("miyo")?.guild_only).toBe(true);
    expect(registry.groupInfo("song")?.guild_only).toBe(true);
  });

  it("name_her_by_the_profile_character_and_miyoria_without_one", () => {
    const title = (defs: ReturnType<typeof panelDefs>) =>
      defs.find((d) => d.command === "miyo")?.title;
    expect(title(panelDefs())).toBe("Miyoria 控制面板");
    const services = new ServiceRegistry();
    services.provide("kernel", CharacterKey, { ...DEFAULT_CHARACTER, name: "Kuro" });
    expect(title(panelDefs({ services }))).toBe("Kuro 控制面板");
  });

  it("every_operation_has_a_control_and_every_control_an_operation", () => {
    const paths = new Set(panelDefs().flatMap(pathsOf));
    expect([...paths].sort()).toEqual([...INVENTORY].sort());
    for (const path of ELSEWHERE) expect(paths.has(path)).toBe(false);
  });

  it("the_tiers_map_onto_the_agent_levels", () => {
    expect(CHANNEL_TIERS.map((t) => [t.id, t.mode])).toEqual([
      ["off", "off"],
      ["mention", "mention-only"],
      ["chatty", "normal"],
    ]);
    expect(tierOf("off")).toBe("off");
    expect(tierOf("mention-only")).toBe("mention");
    for (const mode of ["quiet", "normal", "lively", "always"]) expect(tierOf(mode)).toBe("chatty");
  });
});

describe("what a member sees", () => {
  it("me_opens_at_once_with_the_coins_the_quests_and_the_ways_on", async () => {
    const { registry, add } = setup({ site: SITE_ORIGIN });
    add({ path: "me wallet", reply: () => notice("info", "120 幣") });
    add({ path: "me quests", reply: () => notice("info", "三個任務") });
    add({ path: "me checkin" });
    add({ path: "me feed" });
    add({ path: "me memory show" });
    const reply = await open(registry, "me", MEMBER);
    expect(reply.card?.title).toBe("我的面板");
    expect(reply.text).toContain("120 幣");
    expect(reply.text).toContain("三個任務");
    expect(buttons(reply).map((b) => b.label)).toEqual([
      "簽到",
      "送她東西",
      "隱私",
      "她記得的事",
      "你的資料",
      "重新整理",
      "開啟會員頁",
      "去她的房間",
    ]);
    expect(button(reply, "開啟會員頁").url).toBe(`${SITE_ORIGIN}/me`);
    expect(button(reply, "去她的房間").url).toBe(`${SITE_ORIGIN}/her`);
    // Pages are buttons here, not a selector.
    expect(selectOf(reply)).toBeNull();
  });

  it("without_a_site_there_is_no_link_to_it", async () => {
    const { registry } = setup();
    for (const command of ["me", "song", "miyo"]) {
      const reply = await open(registry, command, MEMBER);
      expect(buttons(reply).filter((b) => b.url !== undefined)).toEqual([]);
    }
  });

  it("the_privacy_page_has_the_policy_or_says_there_is_none", async () => {
    const { registry, services } = setup();
    const privacy = await mePage(registry, "隱私");
    expect(buttons(privacy).find((b) => b.url === "https://example.com/privacy")).toBeDefined();
    registerPanels(registry, { services });
    expect((await mePage(registry, "隱私")).text).toContain("還沒有提供隱私政策");
  });

  it("a_toggle_shows_its_state_and_a_press_flips_it_in_place", async () => {
    let consent = false;
    const { registry, calls, add } = setup();
    add({
      path: "voice consent",
      permission: "voice.consent",
      args: [argSpec("state", "s", ArgKind.choice(["on", "off"]), { required: false })],
      reply: (call) => {
        const asked = call.str("state");
        if (asked === null) return { ...notice("info", "now"), state: { consent } };
        consent = asked === "on";
        return notice("success", "已更新");
      },
    });
    const privacy = await mePage(registry, "隱私");
    // `presence` is not reported by the operation: no button claims a state for it.
    expect(buttons(privacy).map((b) => [b.label, b.style])).toEqual(
      expect.arrayContaining([
        ["私訊我：開", "success"],
        ["主動找我：關", "secondary"],
        ["語音收音：關", "secondary"],
      ]),
    );
    expect(buttons(privacy).some((b) => b.label.startsWith("看我的狀態"))).toBe(false);
    const done = await registry.dispatchComponent(
      click(button(privacy, "語音收音：關").id, MEMBER),
    );
    expect(calls.some((c) => c.path === "voice consent" && c.args.state === "on")).toBe(true);
    const after = updated(done);
    expect(after.text).toContain("已更新");
    const on = button(after, "語音收音：開");
    await registry.dispatchComponent(click(on.id, MEMBER));
    expect(consent).toBe(false);
    await registry.dispatchComponent(click(button(after, "私訊我：開").id, MEMBER));
    expect(calls.find((c) => c.args.dm === "off")).toMatchObject({ path: "me privacy" });
  });

  it("every_page_of_me_leads_back", async () => {
    const { registry } = setup();
    const privacy = await mePage(registry, "隱私");
    const back = updated(
      await registry.dispatchComponent(click(button(privacy, "返回").id, MEMBER)),
    );
    expect(button(back, "隱私")).toBeDefined();
    expect(buttons(back).some((b) => b.label === "返回")).toBe(false);
  });

  it("a_member_never_sees_admin_controls", async () => {
    const { registry } = setup();
    const me = await open(registry, "me", MEMBER);
    expect(buttons(me).some((b) => b.label.startsWith("權限"))).toBe(false);
    const owner = await open(registry, "me", OWNER);
    expect(buttons(owner).some((b) => b.label.startsWith("權限"))).toBe(true);
    const miyo = await open(registry, "miyo", MEMBER);
    const labels = selectOf(miyo)?.options.map((o) => o.label) ?? [];
    expect(labels).not.toContain("緊急停止");
  });

  it("the_owner_gets_every_page_of_miyo", async () => {
    const { registry } = setup();
    const miyo = await open(registry, "miyo", OWNER);
    // 直播 has no operation in these fixtures, so the page is not offered.
    expect(selectOf(miyo)?.options.map((o) => o.label)).toEqual([
      "總覽",
      "語音",
      "多話程度",
      "緊急停止",
    ]);
  });

  it("song_with_a_title_asks_for_it_at_once", async () => {
    const { registry, calls } = setup();
    const reply = await open(registry, "song", MEMBER, { song: " 櫻ノ詩 " });
    expect(reply.text).toContain("ok queue song request");
    expect(calls).toEqual([
      expect.objectContaining({ path: "queue song request", args: { song: "櫻ノ詩" } }),
    ]);
    expect((await open(registry, "song", MEMBER, { song: "  " })).card?.title).toBe("點歌");
  });
});

describe("ephemeral rules", () => {
  it("public_panels_answer_public_commands_in_the_channel", async () => {
    const { registry } = setup();
    const home = await open(registry, "song", MEMBER);
    const song = home.card ? button(home, "點歌") : null;
    // `queue song request` is public, so its button uses the public route.
    const opened = await registry.dispatchComponent(click(song?.id ?? "", MEMBER));
    expect(opened?.result.type).toBe("modal");
    const modalId = modalOf(opened).id;
    expect(modalId).toContain(":pask:");
    const submitted = await registry.dispatchComponent(
      click(modalId, MEMBER, { fields: { song: "櫻ノ詩", key: "" } }),
    );
    // The success notice is a plain one, but public commands answer in the channel.
    expect(replied(submitted).text).toContain("ok queue song request");
    expect(submitted?.ephemeral).toBe(false);
  });

  it("an_ephemeral_command_stays_private", async () => {
    const { registry } = setup();
    const privacy = await mePage(registry, "隱私");
    const outcome = await registry.dispatchComponent(
      click(button(privacy, "私訊我：開").id, MEMBER),
    );
    expect(outcome?.ephemeral).toBe(true);
  });

  it("failures_are_ephemeral_and_not_written_into_the_panel", async () => {
    const { registry, add } = setup();
    add({
      path: "voice leave",
      permission: "voice.leave",
      ephemeral: false,
      reply: () => notice("warn", "她目前不在語音頻道中。"),
    });
    const miyo = await open(registry, "miyo", MEMBER);
    const nav = selectOf(miyo);
    const voice = updated(
      await registry.dispatchComponent(click(nav?.id ?? "", MEMBER, { values: ["voice"] })),
    );
    const outcome = await registry.dispatchComponent(
      click(button(voice, "離開語音頻道").id, MEMBER),
    );
    expect(replied(outcome).tone).toBe("warn");
    expect(outcome?.ephemeral).toBe(true);
  });

  it("a_rich_answer_is_its_own_message", async () => {
    const { registry, add } = setup();
    add({
      path: "me memory show",
      permission: "memory.self.show",
      reply: () =>
        notice("info", "x").card
          ? {
              text: "list",
              card: { accent: "neutral", title: "記憶", blocks: [{ type: "text", text: "list" }] },
              session: {},
            }
          : notice("info", "x"),
    });
    const mem = await mePage(registry, "她記得的事");
    // A paged card with its own session is not folded into the panel.
    const outcome = await registry.dispatchComponent(click(button(mem, "查看").id, MEMBER));
    expect(replied(outcome).card?.title).toBe("記憶");
  });
});

describe("audit", () => {
  it("drawing_a_page_leaves_no_entry_but_pressing_a_control_does", async () => {
    const { registry, services, add } = setup();
    add({ path: "admin autonomy status", permission: "admin.autonomy.view" });
    const entries: AuditEntry[] = [];
    services.provide("test", AuditLogKey, {
      append: async (entry) => {
        entries.push(entry);
      },
      recent: async () => entries,
    });
    const owner = await open(registry, "miyo", OWNER);
    const nav = selectOf(owner);
    const safety = updated(
      await registry.dispatchComponent(click(nav?.id ?? "", OWNER, { values: ["safety"] })),
    );
    // Reading a page is not an action.
    expect(entries).toEqual([]);
    // Pressing a control is a person asking, and stays audited.
    await registry.dispatchComponent(click(button(safety, "查看狀態").id, OWNER));
    expect(entries.map((e) => e.action)).toEqual(["admin autonomy status"]);
    await registry.dispatchComponent(click(button(safety, "緊急停止").id, OWNER));
    expect(entries.map((e) => e.action)).toEqual(["admin autonomy status", "admin autonomy pause"]);
  });
});

describe("permissions of controls", () => {
  it("a_forged_id_cannot_reach_a_command_the_member_may_not_run", async () => {
    const { registry, calls } = setup();
    const owner = await open(registry, "miyo", OWNER);
    const nav = selectOf(owner);
    const safety = updated(
      await registry.dispatchComponent(click(nav?.id ?? "", OWNER, { values: ["safety"] })),
    );
    const pause = button(safety, "緊急停止");
    const forged = await registry.dispatchComponent(click(pause.id, MEMBER));
    expect(replied(forged).tone).toBe("error");
    expect(calls.some((c) => c.path === "admin autonomy pause")).toBe(false);
    // The owner can.
    await registry.dispatchComponent(click(pause.id, OWNER));
    expect(calls.some((c) => c.path === "admin autonomy pause")).toBe(true);
  });

  it("an_unknown_action_id_is_refused", async () => {
    const { registry } = setup();
    const outcome = await registry.dispatchComponent(click("mi:me:do:home:nope:-", MEMBER));
    expect(replied(outcome).tone).toBe("warn");
  });

  it("only_the_opener_may_press_and_an_expired_panel_says_how_to_open_it_again", async () => {
    const { registry, calls } = setup();
    const song = button(await open(registry, "song", MEMBER), "點歌").id;
    const id = button(await open(registry, "me", MEMBER), "隱私").id;
    calls.length = 0;
    const other = await registry.dispatchComponent(click(id, "6", { session: session(MEMBER) }));
    expect(replied(other).text).toContain("只有開啟這張面板的人");
    const expired = await registry.dispatchComponent(click(id, MEMBER, { session: null }));
    expect(expired?.ephemeral).toBe(true);
    expect(replied(expired).text).toBe("這張面板過期了，再打一次 /me。");
    // After a restart there are no sessions left: the same answer, with the panel's own command.
    const old = await registry.dispatchComponent(click(song, MEMBER, { session: null }));
    expect(replied(old).text).toBe("這張面板過期了，再打一次 /song。");
    expect(calls).toEqual([]);
  });

  it("the_expiry_names_the_panel_that_leads_to_a_card", () => {
    const { registry, add } = setup();
    registry.register(commandSpec("queue song list", "x"), () => notice("info", "x"), {
      components: [
        { route: "queue:song:refresh", handle: () => ComponentResult.reply(notice("info", "x")) },
      ],
    });
    registry.register(commandSpec("other thing", "x"), () => notice("info", "x"), {
      components: [
        { route: "other:thing", handle: () => ComponentResult.reply(notice("info", "x")) },
      ],
    });
    add({ path: "voice leave" });
    expect(registry.expiredText("mi:queue:song:refresh:-")).toContain("/song");
    expect(registry.expiredText("mi:miyo:do:voice:join")).toContain("/miyo");
    // A control of an older version of the panel.
    expect(registry.expiredText("mi:me:gone:x")).toContain("/me");
    expect(registry.expiredText("mi:other:thing:-")).toBe("這張面板過期了，請重新開一次。");
  });
});

describe("controls", () => {
  it("a_modal_asks_for_the_arguments_and_leaves_optional_ones_out", async () => {
    const { registry, calls } = setup();
    const home = await open(registry, "song", MEMBER);
    const opened = await registry.dispatchComponent(click(button(home, "點歌").id, MEMBER));
    const modal = modalOf(opened);
    expect(modal.fields.map((f) => [f.id, f.required])).toEqual([
      ["song", true],
      ["key", false],
      ["backing", false],
    ]);
    const modalId = modalOf(opened).id;
    await registry.dispatchComponent(
      click(modalId, MEMBER, { fields: { song: "櫻ノ詩", key: "2" } }),
    );
    expect(calls.at(-1)).toMatchObject({
      path: "queue song request",
      args: { song: "櫻ノ詩", key: 2 },
    });
  });

  it("a_choice_select_offers_the_choices_of_the_argument", async () => {
    const grants = new Map([["7", ["channel.mode.view"]]]);
    const { registry, calls } = setup({ grants });
    const miyo = await open(registry, "miyo", "7");
    const chat = updated(
      await registry.dispatchComponent(click(selectOf(miyo)?.id ?? "", "7", { values: ["chat"] })),
    );
    const select = blocks(chat).flatMap((b) => (b.type === "select" ? [b.select] : []))[0];
    expect(select?.options.map((o) => o.label)).toEqual([
      "關閉",
      "只回提及",
      "安靜",
      "一般",
      "恢復預設",
    ]);
    const outcome = await registry.dispatchComponent(
      click(select?.id ?? "", "7", { values: ["mention-only"] }),
    );
    expect(calls.find((c) => c.args.mode === "mention-only")?.path).toBe("channel mode");
    expect(updated(outcome).card?.title).toBe("Miyoria 控制面板");
    // The three tiers are buttons.
    expect(buttons(chat).map((b) => b.label)).toEqual(
      expect.arrayContaining(["關閉", "只回提及", "可以聊天"]),
    );
    const tier = await registry.dispatchComponent(click(button(chat, "可以聊天").id, "7"));
    expect(tier).not.toBeNull();
    expect(calls.some((c) => c.args.mode === "normal")).toBe(true);
  });

  it("a_dangerous_control_asks_first", async () => {
    const grants = new Map([["7", ["queue.song.stop", "queue.song.list"]]]);
    const { registry, calls } = setup({ grants });
    const song = await open(registry, "song", "7");
    const stop = await registry.dispatchComponent(click(button(song, "停止並清空").id, "7"));
    const card = updated(stop);
    expect(card.card?.accent).toBe("danger");
    expect(calls.some((c) => c.path === "queue song stop")).toBe(false);
    const yes = card.card?.blocks.flatMap((b) => (b.type === "buttons" ? b.buttons : []));
    const go = await registry.dispatchComponent(
      click(yes?.find((b) => b.style === "danger")?.id ?? "", "7"),
    );
    expect(calls.some((c) => c.path === "queue song stop")).toBe(true);
    expect(go?.ephemeral).toBe(false);
    // Cancel goes back to the panel.
    const cancel = await registry.dispatchComponent(
      click(yes?.find((b) => b.style === "secondary")?.id ?? "", "7"),
    );
    expect(updated(cancel).card?.title).toBe("點歌");
  });
});

describe("people", () => {
  const resolver = (known: Record<string, ResolvedUser>): UserResolver => ({
    platform: "discord",
    resolveUsers: async (_context, ids) =>
      Object.fromEntries(
        ids.filter((id) => id in known).map((id) => [id, known[id] as ResolvedUser]),
      ),
  });
  const mod = { display_name: "m", platform_roles: ["9"], is_guild_admin: false };

  const ask = async (registry: CommandRegistry, user: string) => {
    const page = await mePage(registry, "權限（管理）", OWNER);
    const modal = modalOf(
      await registry.dispatchComponent(click(button(page, "查詢某人的角色").id, OWNER)),
    );
    return registry.dispatchComponent(click(modal.id, OWNER, { fields: { user } }));
  };

  it("a_named_person_gets_their_roles_resolved_before_a_command_runs", async () => {
    const { registry, calls } = setup({ resolver: resolver({ "42": mod }) });
    await ask(registry, "<@42>");
    expect(calls.at(-1)).toMatchObject({
      path: "admin role whois",
      args: { user: "42" },
      resolved: ["42"],
    });
  });

  it("it_refuses_when_the_platform_cannot_say_who_they_are_but_needs_no_lookup_for_oneself", async () => {
    const { registry, calls } = setup();
    const refused = replied(await ask(registry, "42"));
    expect(refused.tone).toBe("warn");
    expect(refused.text).toContain("無法確認對方的身分組");
    expect(calls.some((c) => c.path === "admin role whois")).toBe(false);
    await ask(registry, OWNER);
    expect(calls.at(-1)).toMatchObject({ path: "admin role whois", args: { user: OWNER } });
  });
});

// ---- shared (public) panels -----------------------------------------------------------------

const shared = (opener: string) => ({
  initiator: { platform: "discord", id: opener },
  initiator_only: false,
  data: null,
});

/** `voice join` that records who ran it. */
function joinBy(ran: string[]): Fake {
  return {
    path: "voice join",
    permission: "voice.join",
    ephemeral: false,
    reply: (call) => {
      ran.push(call.invoker.id);
      return notice("success", `joined by ${call.invoker.id}`);
    },
  };
}

async function voicePage(registry: CommandRegistry, opener: string) {
  const home = await open(registry, "miyo", opener);
  const nav = selectOf(home);
  return updated(
    await registry.dispatchComponent(
      click(nav?.id ?? "", opener, { values: ["voice"], session: shared(opener) }),
    ),
  );
}

describe("public panels", () => {
  it("a_public_panel_is_open_to_presses_and_a_private_one_is_not", async () => {
    const { registry } = setup();
    expect((await open(registry, "miyo", MEMBER)).session).toEqual({ initiatorOnly: false });
    expect((await open(registry, "song", MEMBER)).session).toEqual({ initiatorOnly: false });
    expect((await open(registry, "me", MEMBER)).session).toEqual({ initiatorOnly: true });
  });

  it("someone_else_presses_with_their_own_permissions_not_the_openers", async () => {
    const ran: string[] = [];
    const grants = new Map([
      ["5", ["voice.join"]],
      ["6", []],
      ["7", ["voice.join"]],
    ]);
    const { registry, add } = setup({ grants });
    add(joinBy(ran));
    const voice = await voicePage(registry, "5");
    const join = button(voice, "加入我的語音頻道");
    // 6 has no `voice.join`: a private refusal, and the command never runs.
    const refused = await registry.dispatchComponent(click(join.id, "6", { session: shared("5") }));
    expect(replied(refused).tone).toBe("error");
    expect(refused?.ephemeral).toBe(true);
    expect(ran).toEqual([]);
    // 7 has it: the command runs as 7 (not as the opener 5), and the answer is public.
    const ok = await registry.dispatchComponent(click(join.id, "7", { session: shared("5") }));
    expect(replied(ok).text).toContain("joined by 7");
    expect(ok?.ephemeral).toBe(false);
    expect(ran).toEqual(["7"]);
  });

  it("the_openers_rights_do_not_carry_over_to_a_member_without_them", async () => {
    const { registry, calls } = setup();
    // The owner opens `/miyo` and reaches the safety page; a plain member pressing its button
    // is refused, because the control is checked again for the presser.
    const home = await open(registry, "miyo", OWNER);
    const nav = selectOf(home);
    const safety = updated(
      await registry.dispatchComponent(
        click(nav?.id ?? "", OWNER, { values: ["safety"], session: shared(OWNER) }),
      ),
    );
    const pause = button(safety, "緊急停止");
    const forged = await registry.dispatchComponent(
      click(pause.id, MEMBER, { session: shared(OWNER) }),
    );
    expect(replied(forged).tone).toBe("error");
    expect(forged?.ephemeral).toBe(true);
    expect(calls.some((c) => c.path === "admin autonomy pause")).toBe(false);
  });

  it("someone_elses_navigation_is_a_private_copy_and_the_shared_message_stays", async () => {
    const { registry } = setup();
    const home = await open(registry, "miyo", "5");
    const nav = selectOf(home);
    const mine = await registry.dispatchComponent(
      click(nav?.id ?? "", "5", { values: ["voice"], session: shared("5") }),
    );
    expect(mine?.result.type).toBe("update");
    const theirs = await registry.dispatchComponent(
      click(nav?.id ?? "", "6", { values: ["voice"], session: shared("5") }),
    );
    // A new ephemeral message for 6, bound to 6 alone.
    const copy = replied(theirs);
    expect(theirs?.ephemeral).toBe(true);
    expect(copy.card?.title).toBe("Miyoria 控制面板");
    expect(copy.session).toEqual({ initiatorOnly: true });
  });

  it("a_private_answer_is_never_written_into_a_shared_panel", async () => {
    const { registry } = setup();
    const owner = await open(registry, "miyo", OWNER);
    const level = updated(
      await registry.dispatchComponent(
        click(selectOf(owner)?.id ?? "", OWNER, { values: ["chat"], session: shared(OWNER) }),
      ),
    );
    // `channel mode` is private by declaration in these fixtures.
    const pick = selectOf(level);
    expect(pick).not.toBeNull();
    const outcome = await registry.dispatchComponent(
      click(pick?.id ?? "", OWNER, { values: ["quiet"], session: shared(OWNER) }),
    );
    expect(outcome?.result.type).toBe("reply");
    expect(outcome?.ephemeral).toBe(true);
  });

  it("a_confirm_card_is_for_the_presser_alone", async () => {
    const { registry } = setup();
    const song = await open(registry, "song", OWNER);
    const stop = button(song, "停止並清空");
    const outcome = await registry.dispatchComponent(
      click(stop.id, OWNER, { session: shared(OWNER) }),
    );
    expect(outcome?.result.type).toBe("reply");
    expect(outcome?.ephemeral).toBe(true);
    expect(replied(outcome).session).toEqual({});
  });

  it("a_private_status_line_stays_out_of_a_shared_panel", async () => {
    const { registry, add } = setup();
    add({
      path: "stream status",
      permission: "stream.status",
      ephemeral: true,
      reply: () => notice("info", "SECRET"),
    });
    const miyo = await open(registry, "miyo", OWNER);
    expect(JSON.stringify(miyo)).not.toContain("SECRET");
    registry.setVisibility({ "stream status": "public" });
    expect(JSON.stringify(await open(registry, "miyo", OWNER))).toContain("SECRET");
  });

  it("a_private_answer_with_a_balance_never_reaches_the_channel_even_from_a_public_me", async () => {
    const { registry, add } = setup();
    for (const path of ["me wallet", "me checkin"]) {
      add({ path, ephemeral: true, reply: () => notice("success", "剩 120") });
    }
    registry.setVisibility({ me: "public", "me wallet": "private", "me checkin": "private" });
    const me = await open(registry, "me", MEMBER);
    expect(JSON.stringify(me)).not.toContain("120");
    const outcome = await registry.dispatchComponent(
      click(button(me, "簽到").id, MEMBER, { session: shared(MEMBER) }),
    );
    expect(replied(outcome).text).toContain("120");
    expect(outcome?.ephemeral).toBe(true);
  });

  it("the_configuration_can_make_a_panel_private_or_a_command_public", async () => {
    const { registry } = setup();
    registry.setVisibility({ miyo: "private", me: "public" });
    expect((await open(registry, "miyo", MEMBER)).session).toEqual({ initiatorOnly: true });
    expect((await open(registry, "me", MEMBER)).session).toEqual({ initiatorOnly: false });
    expect(registry.get(["miyo"])?.ephemeral).toBe(true);
    expect(registry.get(["me"])?.ephemeral).toBe(false);
    // The prefix covers the whole group; the longest key wins.
    registry.setVisibility({ me: "private", "me profile": "public" });
    expect(registry.get(["me", "call"])?.ephemeral).toBe(true);
    expect(registry.get(["me", "profile"])?.ephemeral).toBe(false);
    expect(registry.unknownVisibility()).toEqual([]);
    registry.setVisibility({ "me wallett": "private", nothing: "public", me: "public" });
    expect(registry.unknownVisibility().sort()).toEqual(["me wallett", "nothing"]);
  });
});
