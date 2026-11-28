/**
 * Pure Actionable Bridge Logic — threshold evaluation, cadence throttling,
 * positive offload invitations, and non-destructive ephemeral toolResult decoration.
 *
 * @invariants
 * - Pure deterministic logic: zero I/O, zero clocks, zero inline regexes (A1, A2, A6).
 * - Never blocks execution (strict OWA laissez-faire philosophy).
 * - Appended ephemeral blocks carry `ephemeral: true` and are cleanly stripped before
 *   persistent transcript writes via centralized `ephemeralNoticeRegex()`.
 *
 * @dft
 * - Tested directly via ts/tests/efficiency/actionable-bridge.spec.ts.
 */

import { actionsSince, exceedsActionDensity } from "./action-counter-logic.js";
import type { TurnEnergyState } from "./efficiency-energy-logic.js";
import { ephemeralNoticeRegex } from "./regex-library.js";

export interface ActionableBridgeConfig {
  readonly lowEnergyThreshold: number;
  readonly highDensityActions: number;
  readonly elevatedDensityActions: number;
  readonly throttleIntervalActions: number;
}

export const DEFAULT_ACTIONABLE_BRIDGE_CONFIG: ActionableBridgeConfig = {
  lowEnergyThreshold: 200,
  highDensityActions: 12,
  elevatedDensityActions: 25,
  throttleIntervalActions: 5,
};

export interface BridgeThrottleState {
  readonly lastEmittedAtAction: number | null;
}

export function createBridgeThrottleState(): BridgeThrottleState {
  return { lastEmittedAtAction: null };
}

export type BridgeEvaluationReason =
  | "elevated_density"
  | "low_energy"
  | "high_density"
  | "throttled"
  | "below_threshold";

export interface BridgeEvaluationResult {
  readonly shouldEmit: boolean;
  readonly reason: BridgeEvaluationReason;
  readonly nextThrottle: BridgeThrottleState;
}

/**
 * Pure CheckResult policy deciding whether to emit a positive offload bridge
 * on the current tool result without blocking or nagging.
 */
export function evaluateBridgeTrigger(
  energy: TurnEnergyState,
  throttle: BridgeThrottleState,
  config: ActionableBridgeConfig = DEFAULT_ACTIONABLE_BRIDGE_CONFIG,
): BridgeEvaluationResult {
  const isElevatedDensity = exceedsActionDensity(energy.counters, config.elevatedDensityActions);
  const isLowEnergy = energy.remainingEnergy <= config.lowEnergyThreshold;
  const isHighDensity = exceedsActionDensity(energy.counters, config.highDensityActions);

  if (!isElevatedDensity && !isLowEnergy && !isHighDensity) {
    return {
      shouldEmit: false,
      reason: "below_threshold",
      nextThrottle: throttle,
    };
  }

  const elapsed = actionsSince(energy.counters, throttle.lastEmittedAtAction);
  const crossedIntoElevated =
    isElevatedDensity &&
    (throttle.lastEmittedAtAction === null ||
      throttle.lastEmittedAtAction < config.elevatedDensityActions);
  if (!crossedIntoElevated && elapsed !== null && elapsed < config.throttleIntervalActions) {
    return {
      shouldEmit: false,
      reason: "throttled",
      nextThrottle: throttle,
    };
  }

  const reason: BridgeEvaluationReason = isElevatedDensity
    ? "elevated_density"
    : isLowEnergy
      ? "low_energy"
      : "high_density";

  return {
    shouldEmit: true,
    reason,
    nextThrottle: { lastEmittedAtAction: energy.counters.totalActions },
  };
}

/**
 * Pure formatter for the positive offload/batching bridge notice.
 */
export function renderActionableBridge(
  energy: TurnEnergyState,
  header: string,
  reason?: BridgeEvaluationReason | "in_lane_sleep",
): string {
  if (reason === "in_lane_sleep") {
    return (
      `\n\n${header}\n` +
      `⚡ Async offload opportunity: in-lane sleep drains extra turn energy. ` +
      `For a +250E rebate and responsive lane, prefer:\n` +
      `  → task_dispatch(kind="exec", ...) or durable_spawn(...) for background waits\n` +
      `  → Or process(yieldMs=...) to yield cleanly while waiting`
    );
  }

  if (reason === "elevated_density") {
    return (
      `\n\n${header}\n` +
      `⚡ Turn density high (${energy.counters.totalActions} actions). ` +
      `Great moment to synthesize current findings for the user and offload remaining work for a +250E rebate:\n` +
      `  → sessions_spawn(task="...", runtime="subagent") followed by sessions_yield()\n` +
      `  → Or batch remaining checks via exec_pipeline(steps=[...])`
    );
  }

  return (
    `\n\n${header}\n` +
    `⚡ Turn density high (${energy.counters.totalActions} actions). ` +
    `To avoid hitting lane timeout (600s), offload remaining inspection:\n` +
    `  → sessions_spawn(task="...", runtime="subagent") followed by sessions_yield()\n` +
    `  → Or batch atomic steps via exec_pipeline(steps=[...])`
  );
}

/**
 * Strips ephemeral energy/bridge notice blocks before writing to persistent transcript.
 * Uses structured `ephemeral: true` tagging first, plus bounded centralized regex fallback
 * so legitimate tool output is never truncated.
 */
export function stripEphemeralNoticesFromMessage(message: unknown): unknown {
  if (!message || typeof message !== "object") return message;
  const msg = message as Record<string, unknown>;
  const stripText = (text: string): string =>
    text.replace(ephemeralNoticeRegex(), "").trimEnd();

  if (Array.isArray(msg.content)) {
    const cleanedContent: unknown[] = [];
    for (const item of msg.content) {
      if (item && typeof item === "object") {
        const block = item as Record<string, unknown>;
        if (block.ephemeral === true) continue;
        if (typeof block.text === "string") {
          const cleanedText = stripText(block.text);
          if (cleanedText.length > 0) {
            cleanedContent.push({ ...block, text: cleanedText });
          }
          continue;
        }
      }
      cleanedContent.push(item);
    }
    return { ...msg, content: cleanedContent };
  }

  if (typeof msg.content === "string") {
    return { ...msg, content: stripText(msg.content) };
  }

  return message;
}

/**
 * Non-destructively appends a formatted ephemeral notice to a toolResult message
 * (supporting both string content and structured content block arrays).
 */
export function appendNoticeToToolMessage(message: unknown, notice: string): unknown {
  if (!notice || !message || typeof message !== "object") {
    return message;
  }
  const msg = message as Record<string, unknown>;
  if (Array.isArray(msg.content)) {
    return {
      ...msg,
      content: [...msg.content, { type: "text", text: notice, ephemeral: true }],
    };
  }
  if (typeof msg.content === "string") {
    return {
      ...msg,
      content: msg.content + notice,
    };
  }
  return message;
}
