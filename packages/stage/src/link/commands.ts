// `stream start | stop | status | scene`, the operations of `/miyo`'s live page. Starting, stopping and switching
// scenes go through the actuator registry's gate (principal `command`, override).

import {
  ArgKind,
  argSpec,
  type CardBlock,
  type CommandRegistry,
  type CommandReply,
  ComponentResult,
  cardReply,
  commandSpec,
  componentId,
  type Invocation,
  notice,
} from "@miyoria/commands";
import { type ActuatorRegistry, deniedText } from "@miyoria/gate/actions";
import { errorMessage, getLogger } from "@miyoria/runtime/kernel";
import { isJsonObject, type JsonObject, Principals } from "@miyoria/types";
import { defaultStageStatus, type StageStatus, type StreamAction } from "../protocol.js";
import type { StageLink } from "./link.js";

const log = getLogger("stage.link");

/** Paths registered by `registerStreamCommands`. */
export const PATHS = ["stream start", "stream stop", "stream scene", "stream status"] as const;

/** The select of the scene card. */
const SCENE_ROUTE = "stream:scene";

const offline = () => notice("warn", "直播機目前沒有連線。", "請在直播機上執行 miyoria stage。");

/** One-line summary of a status. */
export function describeStatus(status: StageStatus): string {
  const on = (b: boolean) => (b ? "已連線" : "未連線");
  return `VTube Studio：${on(status.vts)}｜OBS：${on(status.obs)}｜場景：${status.scene ?? "—"}｜直播：${
    status.streaming ? "直播中" : "未直播"
  }`;
}

/**
 * OBS scene names the stage node reported, if its status carries them (`scenes`), plus the
 * current scene.
 */
export function sceneNames(status: StageStatus | null): string[] {
  const listed = (status as (StageStatus & { scenes?: unknown }) | null)?.scenes;
  const names = Array.isArray(listed)
    ? listed.filter((s): s is string => typeof s === "string")
    : [];
  if (status?.scene && !names.includes(status.scene)) names.unshift(status.scene);
  return names;
}

function statusCard(status: StageStatus): CommandReply {
  const blocks: CardBlock[] = [
    {
      type: "text",
      text: [
        `直播：${status.streaming ? "直播中" : "未直播"}`,
        `場景：${status.scene ?? "—"}`,
        `OBS：${status.obs ? "已連線" : "未連線"}　VTube Studio：${status.vts ? "已連線" : "未連線"}`,
      ].join("\n"),
    },
  ];
  if (status.obs && status.obs_warning) blocks.push({ type: "text", text: status.obs_warning });
  return cardReply(blocks);
}

/** The scenes to pick from. Anyone may press: the pick needs its own permission. */
function sceneCard(status: StageStatus | null, note: string | null = null): CommandReply {
  const scenes = sceneNames(status);
  if (scenes.length === 0) return notice("warn", "OBS 還沒有回報場景。");
  const blocks: CardBlock[] = [
    { type: "text", text: note ?? `現在的場景：${status?.scene ?? "—"}` },
    {
      type: "select",
      select: {
        id: componentId(SCENE_ROUTE),
        placeholder: "切換場景…",
        options: scenes.slice(0, 25).map((s) => ({
          label: s,
          value: s,
          default: s === status?.scene,
        })),
      },
    },
  ];
  return cardReply(blocks, { title: "切換場景", session: { initiatorOnly: false } });
}

/** Registers the stream commands. Undo with `unregisterStreamCommands`. */
export function registerStreamCommands(
  registry: CommandRegistry,
  link: StageLink,
  actuators: ActuatorRegistry,
): void {
  /** Runs a capability for the invoker, overriding her judgment (the gate still applies). */
  const act = (inv: Invocation, capability: string, args: JsonObject) =>
    actuators.invoke({
      principal: Principals.command(inv.invoker, inv.context),
      capability,
      args,
      why: `/${inv.path.join(" ")}`,
      turn: null,
    });

  const stream = async (inv: Invocation, action: StreamAction): Promise<CommandReply> => {
    // OBS streams to the listener Go Live opens, so OBS alone has nowhere to go. Where the voice
    // module is on, the whole broadcast starts and stops as one task; this is OBS only elsewhere.
    const broadcast = action === "start" ? "stream.start" : "stream.stop";
    const whole = actuators.get(broadcast) !== undefined && inv.context.scope !== null;
    if (!whole && !link.isConnected()) return offline();
    const outcome = await (whole ? act(inv, broadcast, {}) : act(inv, "stage.stream", { action }));
    if (outcome.status === "denied") {
      return notice("warn", deniedText(outcome.decision.stage), outcome.decision.reason);
    }
    if (outcome.status === "failed") {
      log.warn({ err: outcome.error, action }, "stream command failed");
      return notice(
        "error",
        action === "start" ? "無法開始直播。" : "無法停止直播。",
        outcome.error,
      );
    }
    if (whole) return notice("success", action === "start" ? "已開始直播。" : "已停止直播。");
    const status = link.status() ?? defaultStageStatus();
    const data = outcome.result.data;
    const streaming = isJsonObject(data) && data.streaming === true;
    if (streaming === (action === "start")) {
      return notice("success", action === "start" ? "已開始直播。" : "已停止直播。");
    }
    return notice("warn", "已送出指令，但 OBS 尚未回報狀態變更。", describeStatus(status));
  };

  const setScene = async (inv: Invocation, raw: string): Promise<CommandReply> => {
    if (!link.isConnected()) return offline();
    const name = raw.trim();
    if (name === "") return notice("warn", "請指定場景名稱。");
    const outcome = await act(inv, "stage.scene", { name });
    if (outcome.status === "denied") {
      return notice(
        "warn",
        outcome.decision.stage === "args"
          ? `沒有「${name}」這個場景。`
          : deniedText(outcome.decision.stage),
        outcome.decision.reason,
      );
    }
    if (outcome.status === "failed") {
      log.warn({ err: outcome.error, name }, "scene switch failed");
      return notice("error", `無法切換到場景「${name}」。`, outcome.error);
    }
    return notice("success", `已切換到場景「${name}」。`);
  };

  const currentStatus = async (): Promise<StageStatus> => {
    try {
      return await link.refreshStatus();
    } catch (error) {
      log.warn({ err: errorMessage(error) }, "status request failed");
      return link.status() ?? defaultStageStatus();
    }
  };

  registry.register(
    commandSpec("stream start", "讓直播機的 OBS 開始直播", { permission: "stream.start" }),
    (inv) => stream(inv, "start"),
  );
  registry.register(
    commandSpec("stream stop", "讓直播機的 OBS 停止直播", { permission: "stream.stop" }),
    (inv) => stream(inv, "stop"),
  );

  registry.register(
    commandSpec("stream scene", "切換 OBS 場景（不帶名稱 = 列出場景）", {
      args: [argSpec("name", "場景名稱", ArgKind.string, { required: false })],
      permission: "stream.scene",
    }),
    async (inv) => {
      const name = inv.str("name");
      if (name !== null) return setScene(inv, name);
      return link.isConnected() ? sceneCard(await currentStatus()) : offline();
    },
    {
      components: [
        {
          route: SCENE_ROUTE,
          handle: async (inv) => {
            const reply = await setScene(inv, inv.values[0] ?? "");
            if (reply.tone !== "success") return ComponentResult.reply(reply);
            return ComponentResult.update(sceneCard(link.status(), reply.text));
          },
        },
      ],
    },
  );

  registry.register(
    commandSpec("stream status", "查看直播機與 OBS 的狀態", {
      permission: "stream.status",
    }),
    async () => {
      if (!link.isConnected()) return offline();
      return statusCard(await currentStatus());
    },
  );
}

export function unregisterStreamCommands(registry: CommandRegistry): void {
  for (const path of PATHS) registry.unregister(path);
}
