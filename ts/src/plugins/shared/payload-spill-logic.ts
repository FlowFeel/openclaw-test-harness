/**
 * Payload Spill Logic — pure detection and 25-head / 10-tail preview formatting
 * for pragmatic offloading of large tool results without gating.
 *
 * @behavior
 * - Pure logic: zero direct I/O, zero network calls, zero Date.now() (A1, A2).
 * - Detects tool results whose serialized UTF-8 representation exceeds maxInlineBytes (default 4096).
 * - Builds a 25-head / 10-tail line preview (or maxPreviewLines when explicitly specified).
 * - Generates a concise, actionable offload pointer card so agents can slice/read effortlessly.
 *
 * @dft
 * - Tested via slices/payload-spill/tests/logic.spec.ts and bloat-mitigation.spec.ts.
 * @see team/specs/incentive-durable-offload-and-auto-spill-architecture.md
 */

export interface SpillDecision {
  shouldSpill: boolean;
  totalBytes: number;
  preview: string;
  inferredExtension: string;
}

export interface SpillOptions {
  maxInlineBytes?: number;
  maxPreviewLines?: number;
  headLines?: number;
  tailLines?: number;
}

export const DEFAULT_MAX_INLINE_BYTES = 4096;
export const DEFAULT_HEAD_LINES = 25;
export const DEFAULT_TAIL_LINES = 10;

/**
 * Infer file extension from tool result payload or toolName.
 */
export function inferSpillExtension(toolName?: string, rawText?: string): string {
  const trimmed = rawText?.trim() ?? "";
  if (toolName === "ast_parse" || trimmed.startsWith("{:") || trimmed.startsWith("(")) {
    return "edn";
  }
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      JSON.parse(trimmed);
      return "json";
    } catch (err) {
      void err;
    }
  }
  if (toolName === "exec" || toolName === "exec_pipeline" || toolName === "process") {
    return "log";
  }
  return "txt";
}

function buildHeadTailPreview(
  rawContent: string,
  headLines: number,
  tailLines: number,
  maxPreviewLines?: number,
): string {
  const lines = rawContent.split("\n");
  if (maxPreviewLines !== undefined) {
    return lines.slice(0, maxPreviewLines).join("\n").slice(0, 1000);
  }
  if (lines.length <= headLines + tailLines) {
    return lines.join("\n").slice(0, 2000);
  }
  const omitted = lines.length - headLines - tailLines;
  const head = lines.slice(0, headLines).join("\n");
  const tail = lines.slice(-tailLines).join("\n");
  return `${head}\n... [${omitted} lines omitted] ...\n${tail}`;
}

/**
 * Pure evaluation of whether a message or content should spill to disk.
 */
export function evaluatePayloadSpill(
  rawContent: string,
  toolName?: string,
  options?: SpillOptions,
): SpillDecision {
  const maxBytes = options?.maxInlineBytes ?? DEFAULT_MAX_INLINE_BYTES;
  const totalBytes = Buffer.byteLength(rawContent, "utf8");

  if (totalBytes <= maxBytes) {
    return {
      shouldSpill: false,
      totalBytes,
      preview: rawContent,
      inferredExtension: "txt",
    };
  }

  const headLines = options?.headLines ?? DEFAULT_HEAD_LINES;
  const tailLines = options?.tailLines ?? DEFAULT_TAIL_LINES;
  const preview = buildHeadTailPreview(rawContent, headLines, tailLines, options?.maxPreviewLines);
  const ext = inferSpillExtension(toolName, rawContent);

  return {
    shouldSpill: true,
    totalBytes,
    preview,
    inferredExtension: ext,
  };
}

/**
 * Pure function to format the in-transcript offload pointer card.
 */
export function formatSpillPointerCard(params: {
  spillPath: string;
  totalBytes: number;
  preview: string;
  toolName?: string;
}): string {
  const kb = (params.totalBytes / 1024).toFixed(1);
  return [
    `📦 [Large payload offloaded: ${params.totalBytes} bytes (~${kb} KB) spilled to disk]`,
    `File: ${params.spillPath}`,
    `Preview:`,
    params.preview,
    `... [remainder offloaded to disk]`,
    `👉 Hint: Query slices via read(path="${params.spillPath}", offset=1, limit=30) or process via sidecar.`,
  ].join("\n");
}
