// Whose slots a helper job takes: the person who asked, by their person id when she knows them, else
// by the account. An owner is never held.

import { AuthorizerKey, accountRefString, isOwnerAccount } from "@miyoria/types";
import type { Agent } from "../../agent/src/index.js";
import type { WakeAuthor } from "../../self/src/index.js";

export function jobHolder(agent: Agent, from: WakeAuthor): string | null {
  if (isOwnerAccount(agent.ctx.services.get(AuthorizerKey), from.account)) return null;
  return agent.attitude(from.account)?.person ?? accountRefString(from.account);
}
