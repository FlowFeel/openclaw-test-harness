/**
 * Payload Spill Slice Adapter — binds tool_result_persist to pragmatically
 * offload large (>4KB) tool cruft to disk without gating execution.
 *
 * @invariants
 * - Thin adapter: delegates planning to logic.ts, I/O to io.ts, state to state.ts (A1, A5, A6).
 * - Fail-open: disk write failures log a warning and pass the original message through.
 *
 * @dft
 * - Tested via slices/payload-spill/tests/logic.spec.ts and bloat-mitigation.spec.ts.
 */

import type { PluginApi } from "../../../../../shared/types.js";
import { NodeFsSpillIO, writeSpillArtifact } from "./io.js";
import {
  createPayloadSpillSliceState,
  recordSpilledArtifact,
  type PayloadSpillSliceConfig,
} from "./state.js";
import { planPayloadSpill } from "./logic.js";

export interface PayloadSpillSliceHandle {
  onToolResultPersist: (params: {
    sessionId: string;
    toolName: string;
    message: unknown;
  }) => { message: unknown; spilled: boolean; spillPath?: string };
}

export function bindPayloadSpillSlice(
  api: PluginApi,
  config: PayloadSpillSliceConfig = {},
): PayloadSpillSliceHandle {
  const io = config.io ?? new NodeFsSpillIO();
  let state = createPayloadSpillSliceState();

  return {
    onToolResultPersist(params) {
      const plan = planPayloadSpill(state, config, params);
      if (!plan.shouldSpill || !plan.sessionDir || !plan.spillPath || plan.rawText === undefined) {
        return { message: params.message, spilled: false };
      }

      const writeRes = writeSpillArtifact(io, plan.sessionDir, plan.spillPath, plan.rawText);
      if (!writeRes.ok) {
        api.logger?.warn?.(
          `[oc-lane-supervisor] payload spill write failed (fail-open): ${writeRes.error}`,
        );
        return { message: params.message, spilled: false };
      }

      state = recordSpilledArtifact(state, plan.spillPath);
      return { message: plan.cardMessage, spilled: true, spillPath: plan.spillPath };
    },
  };
}
