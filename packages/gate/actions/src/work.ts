// Who may ask her for real work. A work node (`WORK_NODES`: her files, running code, her skills,
// helpers) is held by owners (and whoever an owner gave it to); everyone else who holds
// `work.bond` (members do) may ask as well, unless they are blocked. Whether she then does it is
// hers to decide.

import { WORK_BOND, WORK_NODES } from "@miyoria/commands";
import type { AccountRef, Authorizer, SocialSignals } from "@miyoria/types";

// The nodes, for the packages that define work capabilities.
export {
  SANDBOX_CODE_RUN,
  SANDBOX_WORKSPACE,
  SKILLS_MANAGE,
  SKILLS_USE,
  WORK_BOND,
  WORK_DELEGATE,
  WORK_IMAGE,
  WORK_NODES,
  WORKSPACE_ALL,
} from "@miyoria/commands";

/** Why `account` may (or may not) ask for something that needs `node`. */
export type Permit =
  /** They hold the node. */
  | "node"
  /** A work node, as a member (`work.bond`). */
  | "member"
  /** Not theirs. */
  | "no";

export interface PermitSources {
  authorizer: Authorizer | undefined;
  social: SocialSignals | undefined;
}

/**
 * Nodes of the tools other programs bring (an extension's, an MCP server's, a declarative HTTP
 * tool's): using them is real work too, so a member may ask for them like for her files,
 * without the owner handing out each node.
 */
export const EXTERNAL_TOOL_NODE_PREFIXES: readonly string[] = [
  "tools.ext.",
  "tools.mcp.",
  "tools.http.",
];

/** Whether `node` is one a member may ask for. */
export function isWorkNode(node: string): boolean {
  return WORK_NODES.includes(node) || EXTERNAL_TOOL_NODE_PREFIXES.some((p) => node.startsWith(p));
}

/**
 * May `account` ask for what needs `node`? Without an authorizer nobody may.
 */
export function permit(s: PermitSources, account: AccountRef, node: string): Permit {
  const authorizer = s.authorizer;
  if (authorizer === undefined) return "no";
  if (authorizer.allows(account, node)) return "node";
  if (!isWorkNode(node) || !authorizer.allows(account, WORK_BOND)) return "no";
  return s.social?.attitude(account)?.blocked ? "no" : "member";
}

/** `permit` as a yes or no. */
export function permitted(p: Permit): boolean {
  return p === "node" || p === "member";
}
