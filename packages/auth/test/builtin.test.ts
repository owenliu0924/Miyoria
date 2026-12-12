import type { RoleDefinition } from "@miyoria/store";
import { describe, expect, test } from "vitest";
import {
  ADMIN,
  BLOCKED,
  builtinRoles,
  builtinStatus,
  LEGACY_BUILTIN_GRANTS,
  MODERATOR,
  OWNER,
  PANEL_ACCESS,
  PANEL_WRITE,
  RESTRICTED,
  removedGameNodes,
  TRUSTED,
  USER,
} from "../src/builtin.js";
import { isValidPattern, matches } from "../src/node.js";

function allows(role: RoleDefinition, node: string): boolean {
  return !role.denies.some((p) => matches(p, node)) && role.grants.some((p) => matches(p, node));
}

const sameNodes = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && [...a].sort().every((n, i) => n === [...b].sort()[i]);

describe("built-in roles", () => {
  test("builtins_are_ordered_and_valid", () => {
    const roles = builtinRoles();
    expect(roles).toHaveLength(7);
    for (let i = 1; i < roles.length; i++) {
      expect((roles[i - 1] as RoleDefinition).rank).toBeGreaterThan(
        (roles[i] as RoleDefinition).rank,
      );
    }
    for (const r of roles) {
      for (const p of [...r.grants, ...r.denies]) {
        expect(isValidPattern(p), `${r.name}: ${p}`).toBe(true);
      }
      expect(r.builtin).toBe(true);
    }
  });

  test("web_tools_for_members", () => {
    const roles = builtinRoles();
    const get = (n: string) => roles.find((r) => r.name === n) as RoleDefinition;
    for (const name of [ADMIN, MODERATOR, TRUSTED, USER]) {
      expect(allows(get(name), "tools.web"), name).toBe(true);
    }
    expect(allows(get(RESTRICTED), "tools.web")).toBe(false);
    expect(allows(get(BLOCKED), "tools.web")).toBe(false);
    // Searching the web is not a licence for every tool.
    expect(allows(get(USER), "tools.mcp.fs.write")).toBe(false);
    expect(allows(get(USER), "tools.sandbox.x")).toBe(false);
  });

  test("a_stored_role_from_before_tools_web_and_tools_file_is_upgraded", () => {
    for (const name of [ADMIN, MODERATOR, TRUSTED, USER]) {
      const current = builtinRoles().find((r) => r.name === name) as RoleDefinition;
      const legacy = LEGACY_BUILTIN_GRANTS[name] ?? [];
      expect(legacy.length, name).toBeGreaterThan(0);
      // Every version before this one still had the game nodes.
      const withGames = [...current.grants, ...removedGameNodes(name)];
      for (const old of legacy) {
        // Only the step just before `tools.remind` already has the file node.
        if (
          old.includes("tools.file") &&
          !old.includes("tools.remind") &&
          !old.includes("work.bond")
        ) {
          expect(old, name).toEqual(
            withGames.filter((g) => g !== "tools.remind" && g !== "work.bond"),
          );
        }
        expect(builtinStatus({ ...current, grants: [...old] }), name).toBe("upgrade");
      }
      // Before the file node, and before the web node (neither had `tools.remind` or `work.bond`).
      const minus = (...nodes: string[]) =>
        withGames.filter((g) => !nodes.includes(g) && g !== "work.bond");
      expect(legacy, name).toContainEqual(minus("tools.file", "tools.remind"));
      expect(legacy, name).toContainEqual(minus("tools.web", "tools.file", "tools.remind"));
      expect(builtinStatus(current), name).toBe("current");
    }
  });

  test("tools_remind_for_trusted_and_above_and_a_stored_role_from_before_it_is_upgraded", () => {
    const roles = builtinRoles();
    const get = (n: string) => roles.find((r) => r.name === n) as RoleDefinition;
    for (const name of [ADMIN, MODERATOR, TRUSTED]) {
      expect(allows(get(name), "tools.remind"), name).toBe(true);
    }
    expect(allows(get(RESTRICTED), "tools.remind")).toBe(false);
    expect(allows(get(BLOCKED), "tools.remind")).toBe(false);
    for (const name of [ADMIN, MODERATOR, TRUSTED, USER]) {
      const current = get(name);
      // As stored before `work.bond` (which came later), and before `tools.remind` on top. Both
      // versions still had the game nodes.
      const beforeWork = [...current.grants, ...removedGameNodes(name)].filter(
        (g) => g !== "work.bond",
      );
      const without = beforeWork.filter((g) => g !== "tools.remind");
      // A role stored before the node existed is an earlier version of the role (and so is
      // upgraded) exactly when the role carries the node now; a role that never listed it
      // (trusted and above: `tools.*`) is the same as the version just before `work.bond`.
      const listed = current.grants.includes("tools.remind");
      expect(listed || sameNodes(without, beforeWork), name).toBe(true);
      expect(builtinStatus({ ...current, grants: without }), name).toBe("upgrade");
      // No stored version lists it: older versions come from before it, and the current one is
      // never in the legacy lists.
      // Only the versions from `work.bond` on list it.
      const beforeGames = [...current.grants, ...removedGameNodes(name)];
      for (const old of LEGACY_BUILTIN_GRANTS[name] ?? []) {
        if (!sameNodes(old, beforeWork) && !sameNodes(old, beforeGames)) {
          expect(old, name).not.toContain("tools.remind");
        }
        expect(builtinStatus({ ...current, grants: [...old] }), name).toBe("upgrade");
      }
    }
  });

  test("work_bond_for_members_and_a_stored_role_from_before_it_is_upgraded", () => {
    const roles = builtinRoles();
    const get = (n: string) => roles.find((r) => r.name === n) as RoleDefinition;
    for (const name of [ADMIN, MODERATOR, TRUSTED, USER]) {
      const current = get(name);
      expect(allows(current, "work.bond"), name).toBe(true);
      const without = [...current.grants, ...removedGameNodes(name)].filter(
        (g) => g !== "work.bond",
      );
      expect(builtinStatus({ ...current, grants: without }), name).toBe("upgrade");
      for (const old of LEGACY_BUILTIN_GRANTS[name] ?? []) {
        if (!sameNodes(old, [...current.grants, ...removedGameNodes(name)])) {
          expect(old, name).not.toContain("work.bond");
        }
      }
    }
    expect(allows(get(RESTRICTED), "work.bond")).toBe(false);
    expect(allows(get(BLOCKED), "work.bond")).toBe(false);
  });

  test("a_stored_role_from_before_the_games_were_removed_is_upgraded", () => {
    const roles = builtinRoles();
    const get = (n: string) => roles.find((r) => r.name === n) as RoleDefinition;
    for (const name of [ADMIN, MODERATOR, TRUSTED, USER]) {
      const current = get(name);
      expect(current.grants, name).not.toContain("game.status");
      expect(current.grants, name).not.toContain("game.suggest");
      const before = [...current.grants, ...removedGameNodes(name)];
      expect(builtinStatus({ ...current, grants: before }), name).toBe("upgrade");
    }
    expect(removedGameNodes(RESTRICTED)).toEqual([]);
  });

  test("members_may_send_files", () => {
    const roles = builtinRoles();
    const get = (n: string) => roles.find((r) => r.name === n) as RoleDefinition;
    for (const name of [ADMIN, MODERATOR, TRUSTED, USER]) {
      expect(allows(get(name), "tools.file"), name).toBe(true);
    }
    expect(allows(get(RESTRICTED), "tools.file")).toBe(false);
    expect(allows(get(BLOCKED), "tools.file")).toBe(false);
  });

  test("a_stored_role_in_another_order_is_still_recognised", () => {
    // Seen live: an unedited user role from before tools.web, its nodes in a different order.
    const current = builtinRoles().find((r) => r.name === USER) as RoleDefinition;
    const old = [...(LEGACY_BUILTIN_GRANTS[USER]?.at(-1) ?? [])].reverse();
    expect(builtinStatus({ ...current, grants: old })).toBe("upgrade");
    expect(builtinStatus({ ...current, grants: [...current.grants].reverse() })).toBe("current");
    expect(builtinStatus({ ...current, grants: [...old, "extra.node"] })).toBe("edited");
  });

  test("builtin_nodes", () => {
    const roles = builtinRoles();
    const get = (n: string) => roles.find((r) => r.name === n) as RoleDefinition;
    expect(allows(get(OWNER), "owner.shutdown")).toBe(true);
    expect(allows(get(ADMIN), "owner.shutdown")).toBe(false);
    expect(allows(get(ADMIN), "admin.module.toggle")).toBe(true);
    expect(allows(get(ADMIN), "tools.mcp.fs.write")).toBe(true);
    expect(allows(get(MODERATOR), "tools.mcp.fs.write")).toBe(false);
    expect(allows(get(MODERATOR), "admin.channel.mode")).toBe(true);
    expect(allows(get(MODERATOR), "admin.module.toggle")).toBe(false);
    expect(allows(get(TRUSTED), "tools.web.search")).toBe(true);
    expect(allows(get(USER), "voice.join")).toBe(true);
    expect(allows(get(USER), "help")).toBe(true);
    expect(allows(get(USER), "queue.vote")).toBe(true);
    expect(allows(get(USER), "channel.mode.view")).toBe(true);
    expect(allows(get(MODERATOR), "admin.person.block")).toBe(true);
    expect(allows(get(MODERATOR), "memory.view.others")).toBe(false);
    expect(allows(get(USER), "queue.skip")).toBe(false);
    expect(allows(get(USER), "admin.channel.mode")).toBe(false);
    expect(allows(get(RESTRICTED), "memory.self.forget")).toBe(true);
    expect(allows(get(RESTRICTED), "voice.consent")).toBe(true);
    expect(allows(get(RESTRICTED), "voice.join")).toBe(false);
    expect(allows(get(BLOCKED), "help")).toBe(false);
  });

  test("panel_nodes_are_held_by_owner_and_admin_only", () => {
    expect(PANEL_ACCESS).toBe("admin.panel.access");
    expect(PANEL_WRITE).toBe("admin.panel.write");
    for (const r of builtinRoles()) {
      const expected = r.name === OWNER || r.name === ADMIN;
      expect(allows(r, PANEL_ACCESS), r.name).toBe(expected);
      expect(allows(r, PANEL_WRITE), r.name).toBe(expected);
    }
  });
});
