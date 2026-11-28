/**
 * Unified Lane Supervisor — Declarative Vertical Slice Composer (Plugins v2).
 *
 * @invariants
 * - Zero closure-trapped mutable state: each capability owns its own isolated state slice.
 * - Cross-slice coordination occurs strictly via typed value contracts (e.g., isZeroDeltaPoll).
 * - Zero unreachable files (idle-guard-logic wired), zero no-op hooks (subagent semaphore wired).
 *
 * @dft
 * - Full 4-tier test pyramid: slice unit tests, Protocol-double integration + manifest tests,
 *   traceable BDD Gherkin features, and containerized E2E boot gate.
 */

import {
  definePluginEntry,
  type PluginApi,
  type HookEvent,
  type HookContext,
} from "../../../shared/types.js";
import type { SessionTier } from "../../../shared/efficiency-energy-logic.js";
import { appendNoticeToToolMessage } from "../../../shared/actionable-bridge-logic.js";
import type { TruncationOptions } from "./tool-result-hygiene-logic.js";
import type { SpillIO } from "./slices/payload-spill/io.js";
import { bindPayloadSpillSlice } from "./slices/payload-spill/slice.js";
import { DEFAULT_LANE_CAP_MS, DEFAULT_WARN_RATIO } from "./forecaster-logic.js";
import type { SessionsReader, SessionsWriter } from "./sessions-io.js";
import type { HistoryReader } from "./forecaster-io.js";
import { bindTurnEnergySlice } from "./slices/turn-energy/slice.js";
import { bindPollHygieneSlice } from "./slices/poll-hygiene/slice.js";
import { bindToolHygieneSlice } from "./slices/tool-hygiene/slice.js";
import { bindTopicAdmissionSlice } from "./slices/topic-admission/slice.js";
import { bindLaneForecasterSlice } from "./slices/lane-forecaster/slice.js";
import { bindTopicRecoverySlice } from "./slices/topic-recovery/slice.js";
import { bindTopicProvisioningSlice } from "./slices/topic-provisioning/slice.js";
import type { TopicProvisioningIO } from "./slices/topic-provisioning/io.js";

export interface LaneSupervisorConfig extends TruncationOptions {
  sessionsPath?: string;
  maxAgeHours?: number;
  bloatFields?: string[];
  suppressIdleHeartbeats?: boolean;
  enablePollDeduplication?: boolean;
  rollupTransientSteps?: boolean;
  rollupMinBurstSize?: number;
  rollupTransientTools?: string[];
  rollupTailChars?: number;
  turnPollBudgetMs?: number;
  enableTurnPollBudget?: boolean;
  maxConsecutiveIdenticalErrors?: number;
  enableErrorCircuitBreaker?: boolean;
  enableEnergyBudget?: boolean;
  enableEnergyEnvelopeHeaders?: boolean;
  initialSessionTier?: SessionTier;
  laneCapMs?: number;
  warningThresholdRatio?: number;
  mainPoolMax?: number;
  subPoolMax?: number;
  maxIdleDays?: number;
  maxMessages?: number;
  sessionsReader?: SessionsReader;
  sessionsWriter?: SessionsWriter;
  historyReader?: HistoryReader;
  topicProvisioningIO?: TopicProvisioningIO;
  enableTopicProvisioning?: boolean;
  workspaceRoot?: string;
  enablePayloadSpill?: boolean;
  spillBaseDir?: string;
  spillMaxInlineBytes?: number;
  spillHeadLines?: number;
  spillTailLines?: number;
  spillExemptTools?: string[];
  spillIO?: SpillIO;
  clock?: () => number;
}

const DEFAULT_BLOAT_FIELDS = [
  "compactionCheckpoints",
  "systemPromptReport",
  "skillsSnapshot",
  "contextBudgetStatus",
  "usageFamilySessionIds",
  "lastHeartbeatText",
];

function resolveSessionId(event?: HookEvent, ctx?: HookContext): string {
  return String(ctx?.sessionId ?? ctx?.sessionKey ?? event?.sessionId ?? event?.sessionKey ?? "default");
}

export default definePluginEntry({
  id: "oc-lane-supervisor",
  name: "OC Lane Supervisor",
  description:
    "Unified Lane Supervisor (Plugins v2) — consolidates turn energy budgeting, habit economics, soft-landing gating, topic admission control, zero-delta frame collapsing, transient tool rollups, and topic registry recovery.",
  register(api: PluginApi, config?: Record<string, unknown>) {
    const cfg = (config as LaneSupervisorConfig) ?? {};
    const clock = cfg.clock ?? (() => Date.now());

    const energy = bindTurnEnergySlice(
      {
        enabled: cfg.enableEnergyBudget ?? true,
        enableHeaders: cfg.enableEnergyEnvelopeHeaders ?? false,
        initialSessionTier: cfg.initialSessionTier ?? "standard",
        suppressIdleHeartbeats: cfg.suppressIdleHeartbeats ?? true,
      },
      clock,
    );

    const poll = bindPollHygieneSlice(
      {
        enablePollDeduplication: cfg.enablePollDeduplication ?? true,
        enableTurnPollBudget: cfg.enableTurnPollBudget ?? true,
        turnPollBudgetMs: cfg.turnPollBudgetMs ?? 90_000,
      },
      clock,
    );

    const toolHygiene = bindToolHygieneSlice({
      truncation: {
        headChars: cfg.headChars,
        tailChars: cfg.tailChars,
        maxToolResultChars: cfg.maxToolResultChars,
        exemptTools: cfg.exemptTools,
      },
      circuitBreaker: {
        maxConsecutiveIdenticalErrors: cfg.maxConsecutiveIdenticalErrors,
        enableErrorCircuitBreaker: cfg.enableErrorCircuitBreaker,
      },
      rollupEnabled: cfg.rollupTransientSteps ?? true,
      rollup: {
        transientTools: cfg.rollupTransientTools,
        minBurstSize: cfg.rollupMinBurstSize ?? 4,
        tailChars: cfg.rollupTailChars,
      },
    });

    const payloadSpill = bindPayloadSpillSlice(api, {
      enabled: cfg.enablePayloadSpill ?? true,
      baseDir: cfg.spillBaseDir,
      maxInlineBytes: cfg.spillMaxInlineBytes,
      headLines: cfg.spillHeadLines,
      tailLines: cfg.spillTailLines,
      exemptTools: cfg.spillExemptTools,
      io: cfg.spillIO,
    });

    const admission = bindTopicAdmissionSlice(api, {
      mainPoolMax: cfg.mainPoolMax ?? 4,
      subPoolMax: cfg.subPoolMax ?? 6,
    });

    const forecaster = bindLaneForecasterSlice(
      api,
      {
        laneCapMs: cfg.laneCapMs ?? DEFAULT_LANE_CAP_MS,
        warningThresholdRatio: cfg.warningThresholdRatio ?? DEFAULT_WARN_RATIO,
      },
      { historyReader: cfg.historyReader, clock },
    );

    const recovery = bindTopicRecoverySlice(api, {
      sessionsPath: cfg.sessionsPath,
      bloatFields: cfg.bloatFields ?? DEFAULT_BLOAT_FIELDS,
      maxAgeHours: cfg.maxAgeHours ?? 15,
      maxIdleDays: cfg.maxIdleDays ?? 14,
      maxMessages: cfg.maxMessages ?? 2000,
      sessionsReader: cfg.sessionsReader,
      sessionsWriter: cfg.sessionsWriter,
      clock,
      getHealthCard: (sid) => energy.getHealthCard(sid),
    });

    const provisioning = bindTopicProvisioningSlice(api, {
      enabled: cfg.enableTopicProvisioning ?? true,
      workspaceRoot: cfg.workspaceRoot,
      io: cfg.topicProvisioningIO,
      clock,
    });

    api.on("before_dispatch", async (event: HookEvent) => forecaster.onBeforeDispatch(event));
    api.on("session_start", async (event: HookEvent, ctx?: HookContext) => {
      try {
        provisioning.onSessionStart(event, ctx);
      } catch (err) {
        api.logger?.warn?.(`[oc-lane-supervisor] topic provisioning on session_start failed: ${String(err)}`);
      }
    });
    api.on("before_agent_run", async (event: HookEvent, ctx?: HookContext) => {
      try {
        provisioning.onBeforeAgentRun(event, ctx);
      } catch (err) {
        api.logger?.warn?.(`[oc-lane-supervisor] topic provisioning failed: ${String(err)}`);
      }
      return energy.onBeforeAgentRun(event, ctx);
    });
    api.on("before_prompt_build", async (event: HookEvent, ctx?: HookContext) => {
      const sessionId = resolveSessionId(event, ctx);
      const orientation = provisioning.consumeOrientationInjection(sessionId);
      if (orientation) {
        return { prependContext: orientation };
      }
      return undefined;
    });

    api.on("before_tool_call", (event: HookEvent, ctx?: HookContext) => {
      const toolName = String(event.toolName ?? "");
      const breakerGate = toolHygiene.onBeforeToolCall(toolName, event.params);
      if (breakerGate?.block) return breakerGate;
      return energy.onBeforeToolCall(toolName, event.params, ctx);
    });

    api.on("tool_result_persist", (event: HookEvent, ctx?: HookContext) => {
      const sessionId = resolveSessionId(event, ctx);
      const toolName = String(event.toolName ?? "");
      const pollRes = poll.onToolResultPersist({ sessionId, toolName, message: event.message });
      const spillRes = payloadSpill.onToolResultPersist({
        sessionId,
        toolName,
        message: pollRes.message,
      });
      const hygieneRes = toolHygiene.onToolResultPersist({
        sessionId,
        toolName,
        message: spillRes.message,
        skipTruncation: spillRes.spilled,
      });
      const payloadBytes = JSON.stringify(hygieneRes.message ?? "").length;
      const drainRes = energy.onToolResultPersist({
        sessionId,
        toolName,
        isZeroDeltaPoll: pollRes.isZeroDeltaPoll,
        payloadBytes,
      });
      const decoratedMessage = drainRes.notice
        ? appendNoticeToToolMessage(hygieneRes.message, drainRes.notice)
        : hygieneRes.message;
      return { ...event, message: decoratedMessage };
    });

    api.on("before_message_write", (event: HookEvent) => {
      const pollDecision = poll.onBeforeMessageWrite(event);
      if (pollDecision && typeof pollDecision === "object" && (pollDecision as { block?: boolean }).block) {
        return pollDecision;
      }
      return energy.onBeforeMessageWrite((pollDecision ?? event) as HookEvent);
    });
    api.on("agent_end", async (event: HookEvent, ctx?: HookContext) => {
      const sessionId = resolveSessionId(event, ctx);
      toolHygiene.onAgentEnd(sessionId);
      energy.onAgentEnd(event, ctx);
    });
    api.on("after_compaction", async () => recovery.onAfterCompaction());
    api.on("session_end", async () => recovery.onSessionEnd());
    api.on("subagent_spawning", async (event: HookEvent) => admission.onSubagentSpawning(event));
    api.on("subagent_ended", async (event: HookEvent) => admission.onSubagentEnded(event));
  },
});
