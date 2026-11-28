/**
 * Payload Spill Pure Transition Algebra — exempt-tool guard, text extraction,
 * deterministic spill-path derivation, and pointer-card replacement.
 *
 * @invariants
 * - Pure logic: zero I/O, zero clocks, zero inline regexes (A1, A2, A6).
 * - Exempt tools (`read`, `memory_get`) never spill, preventing spill-read infinite loops.
 *
 * @dft
 * - Tested via slices/payload-spill/tests/logic.spec.ts.
 */

import {
  evaluatePayloadSpill,
  formatSpillPointerCard,
} from "../../../../../shared/payload-spill-logic.js";
import {
  DEFAULT_SPILL_EXEMPT_TOOLS,
  type PayloadSpillSliceConfig,
  type PayloadSpillSliceState,
} from "./state.js";

export interface SpillPlan {
  readonly shouldSpill: boolean;
  readonly sessionDir?: string;
  readonly spillPath?: string;
  readonly rawText?: string;
  readonly cardMessage?: unknown;
  readonly totalBytes: number;
}

export function extractToolMessageText(message: unknown): string | null {
  if (!message || typeof message !== "object") return null;
  const content = (message as Record<string, unknown>).content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    const parts = content
      .filter((c) => c && typeof c === "object" && typeof (c as { text?: unknown }).text === "string")
      .map((c) => (c as { text: string }).text);
    return parts.length > 0 ? parts.join("\n") : null;
  }
  return null;
}

export function replaceToolMessageWithCard(message: unknown, card: string): unknown {
  if (!message || typeof message !== "object") return message;
  const msg = message as Record<string, unknown>;
  if (Array.isArray(msg.content)) {
    return { ...msg, content: [{ type: "text", text: card }] };
  }
  if (typeof msg.content === "string") {
    return { ...msg, content: card };
  }
  return message;
}

/**
 * Pure spill planner: decides whether a toolResult should spill to disk and
 * computes its deterministic path + 25-head/10-tail pointer card message.
 */
export function planPayloadSpill(
  state: PayloadSpillSliceState,
  config: PayloadSpillSliceConfig,
  params: { sessionId: string; toolName: string; message: unknown },
): SpillPlan {
  if (config.enabled === false) {
    return { shouldSpill: false, totalBytes: 0 };
  }
  const exempt = config.exemptTools ?? DEFAULT_SPILL_EXEMPT_TOOLS;
  if (exempt.includes(params.toolName)) {
    return { shouldSpill: false, totalBytes: 0 };
  }

  const rawText = extractToolMessageText(params.message);
  if (rawText === null) {
    return { shouldSpill: false, totalBytes: 0 };
  }

  const decision = evaluatePayloadSpill(rawText, params.toolName, {
    maxInlineBytes: config.maxInlineBytes,
    headLines: config.headLines,
    tailLines: config.tailLines,
  });

  if (!decision.shouldSpill) {
    return { shouldSpill: false, totalBytes: decision.totalBytes };
  }

  const baseDir = config.baseDir ?? "/tmp/openclaw-spill";
  const nextSeq = state.spillCounter + 1;
  const sessionDir = `${baseDir}/${params.sessionId}`;
  const spillPath = `${sessionDir}/${params.toolName || "tool"}-${nextSeq}.${decision.inferredExtension}`;
  const card = formatSpillPointerCard({
    spillPath,
    totalBytes: decision.totalBytes,
    preview: decision.preview,
    toolName: params.toolName,
  });

  return {
    shouldSpill: true,
    sessionDir,
    spillPath,
    rawText,
    cardMessage: replaceToolMessageWithCard(params.message, card),
    totalBytes: decision.totalBytes,
  };
}
