/**
 * Payload Spill State Slice — isolated configuration and per-session spill sequence counter.
 *
 * @invariants
 * - Pure data contract: exemptTools prevents infinite spill-read loops (A1, A6).
 *
 * @dft
 * - Tested via slices/payload-spill/tests/logic.spec.ts.
 */

import type { SpillIO } from "./io.js";

export const DEFAULT_SPILL_EXEMPT_TOOLS: readonly string[] = ["read", "memory_get"];

export interface PayloadSpillSliceConfig {
  enabled?: boolean;
  baseDir?: string;
  maxInlineBytes?: number;
  headLines?: number;
  tailLines?: number;
  exemptTools?: readonly string[];
  io?: SpillIO;
}

export interface PayloadSpillSliceState {
  readonly spillCounter: number;
  readonly spilledPaths: readonly string[];
}

export function createPayloadSpillSliceState(): PayloadSpillSliceState {
  return {
    spillCounter: 0,
    spilledPaths: [],
  };
}

export function recordSpilledArtifact(
  state: PayloadSpillSliceState,
  spillPath: string,
): PayloadSpillSliceState {
  return {
    spillCounter: state.spillCounter + 1,
    spilledPaths: [...state.spilledPaths, spillPath],
  };
}
