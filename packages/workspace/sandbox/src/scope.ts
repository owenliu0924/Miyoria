// Her workspace is one, shared: a call made for anybody works in the same place she works in
// herself, with the same paths, and her sandbox sessions are shared the same way. What a member
// had her make, another member can have her read.
//
// `people/` is the exception. Each person once had a folder of their own there, and those folders
// are still on disk with private files in them. Nobody but an owner (`WORKSPACE_ALL`) and the
// admin panel may see them: for every other call `people/` cannot be listed, read, written,
// deleted, exported or mounted into a run. Nothing deletes or moves them on its own either.
//
// `skills/` holds her skills, which end up in her prompt. Everybody may read them, but work done
// for someone who is no owner (nor holds `SKILLS_MANAGE`) changes nothing there, and neither does a
// program, unless an owner had it run: her own runs share sessions and files with members' runs, so
// what a program does is not surely hers. She changes them with the skill and the file tools.
//
// The view without `people/` goes through the whole workspace's own methods, so every path defence
// stays: the path is checked lexically first (no `..`, absolute paths, drive letters or
// backslashes), then the workspace checks every component from its root with `lstat` (a planted
// link is never followed) and opens with O_NOFOLLOW.

import { SKILLS_MANAGE, WORKSPACE_ALL } from "@miyoria/gate/actions";
import type { ServiceLookup } from "@miyoria/runtime/kernel";
import { AuthorizerKey, type Principal } from "@miyoria/types";
import { normalizeRelativePath, topName } from "./paths.js";
import { type RunFor, SandboxError } from "./types.js";
import type {
  ReadOptions,
  WorkspaceApi,
  WorkspaceEntry,
  WorkspaceLimits,
  WorkspaceRead,
  WorkspaceUsage,
} from "./workspace-store.js";

/** Where the folders people once had are, in her workspace. */
export const PEOPLE_DIR = "people";

/** Where her skills are, in her workspace (`SkillStore` in module `skills`). */
export const SKILLS_DIR = "skills";

/** What of the workspace a call reaches: `all` (an owner, the panel), or `own`: all but `people/`. */
export type WorkspaceScope = { kind: "all" } | { kind: "own" };

/**
 * The scope of a call made for `principal`: everything for the panel and for someone who holds
 * `WORKSPACE_ALL` (owners), the shared workspace for everybody else, whether someone asked or she
 * acts on her own. Without an authorizer nobody is taken for an owner.
 */
export function scopeFor(principal: Principal, services: ServiceLookup): WorkspaceScope {
  if (principal.kind === "panel") return { kind: "all" };
  const requester = principal.requester;
  if (requester === null) return { kind: "own" };
  return services.get(AuthorizerKey)?.allows(requester, WORKSPACE_ALL) === true
    ? { kind: "all" }
    : { kind: "own" };
}

/**
 * Whom a run is for: what a computer of the cluster takes a job by (its owner's `[sandbox]
 * members`). Asked for by someone who is no owner, it is a member's run, also when she acts "on
 * her own" for them.
 */
export function runFor(principal: Principal, services: ServiceLookup): RunFor {
  if (scopeFor(principal, services).kind === "all") return "owner";
  return principal.requester === null ? "self" : "member";
}

/**
 * Whether a call for `principal` may change what her prompt is made of (`skills/`): the panel, an
 * owner, someone who holds `SKILLS_MANAGE`, and she herself with nobody behind the call. "On her
 * own" for someone is still that person's work.
 */
export function mayChangeSkills(principal: Principal, services: ServiceLookup): boolean {
  if (principal.kind === "panel" || principal.requester === null) return true;
  const may = services.get(AuthorizerKey);
  return (
    may?.allows(principal.requester, SKILLS_MANAGE) === true ||
    may?.allows(principal.requester, WORKSPACE_ALL) === true
  );
}

/** The workspace a call for `principal` works in. */
export function workspaceFor(
  root: WorkspaceApi,
  principal: Principal,
  services: ServiceLookup,
): WorkspaceApi {
  return scopeFor(principal, services).kind === "all"
    ? root
    : new OwnWorkspace(root, mayChangeSkills(principal, services));
}

/** Whether `path` names `people` or something in it (any case: file systems that ignore it alias). */
export function inPeople(path: string): boolean {
  return topName(path) === PEOPLE_DIR;
}

/** Whether `path` names `skills` or something in it (any case, as `inPeople`). */
export function inSkills(path: string): boolean {
  return topName(path) === SKILLS_DIR;
}

/**
 * The shared workspace: the whole of it without `people`, which cannot be listed, read, written,
 * deleted (the folder itself neither), exported or run. Without `changeSkills` (the default)
 * `skills` can only be read, and a script someone with more rights saved cannot be replaced.
 */
export class OwnWorkspace implements WorkspaceApi {
  readonly limits: WorkspaceLimits;

  constructor(
    readonly root: WorkspaceApi,
    readonly changeSkills = false,
  ) {
    this.limits = root.limits;
  }

  /** The path, refused when it reaches into `people/`. */
  #mine(path: string): string {
    const normalized = normalizeRelativePath(path);
    if (inPeople(normalized)) {
      throw new SandboxError(
        "invalid_path",
        `invalid workspace path \`${normalized.slice(0, 80)}\`: people/ holds other people's old folders`,
      );
    }
    return normalized;
  }

  /** The path of a change, refused in `people/` and, for most, in `skills/`. */
  #changed(path: string): string {
    const normalized = this.#mine(path);
    if (!this.changeSkills && inSkills(normalized)) {
      throw new SandboxError(
        "read_only",
        "skills/ 是你的技能,替別人做事時只能讀,不能寫、改或刪;要存就換一個資料夾。",
      );
    }
    return normalized;
  }

  usage(): Promise<WorkspaceUsage> {
    return this.root.usage();
  }

  async list(prefix?: string): Promise<{ entries: WorkspaceEntry[]; truncated: boolean }> {
    const base = prefix?.replace(/\/+$/, "") ?? "";
    const { entries, truncated } = await this.root.list(base === "" ? undefined : this.#mine(base));
    return { entries: entries.filter((e) => !inPeople(e.path)), truncated };
  }

  async read(path: string, options?: ReadOptions): Promise<WorkspaceRead> {
    return this.root.read(this.#mine(path), options);
  }

  async write(path: string, text: string, options?: { append?: boolean }): Promise<WorkspaceEntry> {
    return this.root.write(this.#changed(path), text, options);
  }

  async readBytes(path: string, maxBytes: number): Promise<Uint8Array> {
    return this.root.readBytes(this.#mine(path), maxBytes);
  }

  async remove(path: string): Promise<boolean> {
    return this.root.remove(this.#changed(path));
  }

  async exists(path: string): Promise<boolean> {
    return this.root.exists(this.#mine(path));
  }

  async saveScript(path: string, text: string): Promise<WorkspaceEntry> {
    return this.root.saveScript(this.#changed(path), text, { shared: !this.changeSkills });
  }

  async approvedScript(path: string): Promise<Awaited<ReturnType<WorkspaceApi["approvedScript"]>>> {
    let mine: string;
    try {
      mine = this.#mine(path);
    } catch {
      return null;
    }
    return this.root.approvedScript(mine);
  }
}

/** What stood in front of the name of a session opened for one person, when people had their own. */
const PERSON_SESSION = /^p[0-9a-f]{7}-/;

/**
 * Whether a call of `scope` may use, see or close the sandbox session `name`. Sessions are shared;
 * only one left under an old person tag is an owner's alone, since that person's files are in it.
 */
export function reachesSession(scope: WorkspaceScope, name: string): boolean {
  return scope.kind === "all" || !PERSON_SESSION.test(name);
}
