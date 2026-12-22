// The slash commands' groups and platform gates, declared in one place.
//
// Discord shows four commands (see `panels.ts` and `card.ts`):
//
//   /me     private: coins, check-in, quests, gifts, privacy, what she remembers
//   /card   private: the latest picture card, and drawing one
//   /song   public: song requests and the set list
//   /miyo   public: voice, live, how much she talks here, the emergency stop
//
// Everything else in the registry is an operation those panels run. Only the commands an installed
// extension brings are listed beside them.

import type { GroupInfo } from "./spec.js";

type GroupInit = Partial<Omit<GroupInfo, "description">> & { description: string };

export const COMMAND_GROUPS: Readonly<Record<string, GroupInit>> = {
  miyo: { description: "語音、直播、她在這裡多話的程度與緊急停止", guild_only: true },
  song: { description: "點歌與歌單", guild_only: true },
};

export function groupInfo(init: GroupInit): GroupInfo {
  return {
    description: init.description,
    guild_only: init.guild_only ?? false,
    member_permission: init.member_permission ?? null,
  };
}
