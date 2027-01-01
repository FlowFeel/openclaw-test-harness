/**
 * Pure logic for Epistemic Compaction Projection (CompactionProvider V2).
 *
 * Under the Open-World Assumption (OWA) and Category-Theoretic Morphic Knowledge
 * Architecture, session compaction is not destructive garbage collection; it is
 * a dual-surface projection:
 *   pi: T -> <S_prompt, E_epistellary>
 *
 * 1. Operational Prompt Surface: Lean Markdown summary (< 10K tokens) for
 *    the immediate successor turn.
 * 2. Epistemic Projection Surface: Immutable, structured, typed domain invariants
 *    (Verbatim User Lattice, Technical Geometry, and Categorical Morphic Lineage).
 *
 * @invariants
 * - Pure: Zero I/O, zero Node.js built-ins.
 * - Deterministic: Same messages + options -> byte-identical manifest output.
 * - Lossless on verbatim user directives and constraints (strips only runtime flushes).
 * - Conforms to Axiom 1 (pure-io-separation), Axiom 2 (determinism),
 *   Axiom 4 (dft-docs), and Axiom 6 (check-result).
 */

import {
  FLUSH_RUNTIME_EVENT_REGEX,
  FLUSH_RUNTIME_PREFIX_REGEX,
  FLUSH_TURN_PREFIX_REGEX,
  FLUSH_HEARTBEAT_REGEX,
  GIT_SHA_HEX_REGEX,
} from "../../shared/regex-library.js";
import { compactLiterate } from "./literate-compaction-logic.js";

export interface EpistemicUserTurn {
  turnIndex: number;
  messageId?: string;
  senderId: string;
  senderName: string;
  timestampUtc: string;
  verbatimText: string;
  inferredDirectives: string[];
}

export interface EpistemicGitCommit {
  sha: string;
  message: string;
  branch?: string;
}

export interface EpistemicCodeSpec {
  namespace: string;
  symbol: string;
  sourcePath: string;
  form?: string;
}

export interface EpistemicTestAttestation {
  command: string;
  passed: number;
  failed: number;
  exitCode: number;
}

export interface EpistemicTechnicalGeometry {
  modifiedFiles: string[];
  readFiles: string[];
  gitCommits: EpistemicGitCommit[];
  codeSpecsExtracted: EpistemicCodeSpec[];
  testAttestations: EpistemicTestAttestation[];
}

export interface EpistemicMorphicLineage {
  buildsOn: string[];
  convergesWith: string[];
  departsFrom: string[];
  respondsTo: string[];
  downstream: string[];
}

export interface EpistemicProjectionManifest {
  schemaVersion: "2.0.0";
  sessionId: string;
  lane: string;
  compactionCount: number;
  projectedAtMs: number;
  promptSummary: string;
  verbatimUserLattice: EpistemicUserTurn[];
  technicalGeometry: EpistemicTechnicalGeometry;
  morphicLineage: EpistemicMorphicLineage;
}

export interface ProjectEpistemicOptions {
  sessionId?: string;
  lane?: string;
  compactionCount?: number;
  projectedAtMs?: number;
  customInstructions?: string;
  previousSummary?: string;
  flushTurnPatterns?: Array<Readonly<RegExp>>;
}

const DEFAULT_FLUSH_PATTERNS: readonly (Readonly<RegExp>)[] = [
  FLUSH_RUNTIME_EVENT_REGEX,
  FLUSH_RUNTIME_PREFIX_REGEX,
  FLUSH_TURN_PREFIX_REGEX,
  FLUSH_HEARTBEAT_REGEX,
];

interface RawMessage {
  role?: string;
  content?: unknown;
  id?: string;
  message_id?: string;
  messageId?: string;
  sender_id?: string;
  senderId?: string;
  author_id?: string;
  authorId?: string;
  sender_name?: string;
  senderName?: string;
  author_name?: string;
  authorName?: string;
  timestamp?: string | number;
  timestamp_utc?: string;
  timestampUtc?: string;
  tool_calls?: Array<{
    id?: string;
    type?: string;
    function?: { name?: string; arguments?: string };
  }>;
  name?: string;
  [key: string]: unknown;
}

function extractTextContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part) {
          return String((part as { text: unknown }).text ?? "");
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  if (content && typeof content === "object") {
    try {
      return JSON.stringify(content);
    } catch {
      return "";
    }
  }
  return "";
}

/**
 * Heuristically extracts actionable directives from verbatim user text.
 */
function extractDirectives(text: string): string[] {
  const directives: string[] = [];
  const lines = text.split("\n").map((l) => l.trim()).filter(Boolean);

  for (const line of lines) {
    if (line.startsWith("- [ ]") || line.startsWith("* [ ]")) {
      directives.push(line.replace(/^[-*]\s*\[\s*\]\s*/, ""));
    } else if (/^(?:please\s+)?(implement|fix|refactor|deploy|verify|test|ship|merge|review|investigate|audit|build)\b/i.test(line)) {
      directives.push(line);
    }
  }

  return directives;
}

/**
 * Scans tool calls and results to extract activated technical geometry.
 */
function extractTechnicalGeometry(messages: RawMessage[]): EpistemicTechnicalGeometry {
  const modifiedFiles = new Set<string>();
  const readFiles = new Set<string>();
  const gitCommits: EpistemicGitCommit[] = [];
  const codeSpecsExtracted: EpistemicCodeSpec[] = [];
  const testAttestations: EpistemicTestAttestation[] = [];

  const seenCommitShas = new Set<string>();

  for (const msg of messages) {
    if (!msg || typeof msg !== "object") continue;

    // Check assistant tool calls
    if (Array.isArray(msg.tool_calls)) {
      for (const tc of msg.tool_calls) {
        const name = tc.function?.name ?? tc.type ?? "";
        const argsStr = tc.function?.arguments ?? "";
        let argsObj: Record<string, unknown> = {};
        try {
          if (argsStr) argsObj = JSON.parse(argsStr);
        } catch {
          // Non-JSON arguments or partial stream
        }

        const path = typeof argsObj.path === "string" ? argsObj.path : undefined;
        if (path) {
          if (name === "read" || name === "memory_get") {
            readFiles.add(path);
          } else if (name === "write" || name === "edit" || name === "apply_patch") {
            modifiedFiles.add(path);
          }
        }

        // Exec / shell command inspection
        const command = typeof argsObj.command === "string" ? argsObj.command : undefined;
        if (command) {
          // Detect git commit commands
          if (command.includes("git commit")) {
            const m = command.match(/-m\s+["']([^"']+)["']/);
            const msgText = m ? m[1] : command;
            gitCommits.push({ sha: "pending", message: msgText });
          }
        }
      }
    }

    // Check tool output texts and assistant responses for specs, commits, tests
    const text = extractTextContent(msg.content);

    // 1. Clojure spec.alpha / Schema / TypeScript type definitions
    // Pattern: (s/def ::symbol ...) or (s/def :namespace/symbol ...)
    const specRegex = /\(s\/def\s+([:a-zA-Z0-9.\-_/]+)\s+([^)]+\))/g;
    let specMatch: RegExpExecArray | null;
    while ((specMatch = specRegex.exec(text)) !== null) {
      const fullSym = specMatch[1];
      const form = specMatch[0];
      let namespace = "clojure.core";
      let symbol = fullSym;

      if (fullSym.includes("/")) {
        const parts = fullSym.replace(/^:+/, "").split("/");
        namespace = parts[0];
        symbol = parts[1];
      } else if (fullSym.startsWith("::")) {
        namespace = "current-ns";
        symbol = fullSym.slice(2);
      }

      codeSpecsExtracted.push({
        namespace,
        symbol,
        sourcePath: "in-transcript",
        form,
      });
    }

    // 2. Git commit hashes in output
    const commitRegex = /\[(?:main|[a-zA-Z0-9_\-./]+)\s+([0-9a-f]{7,40})\]\s+([^\n]+)/g;
    let commitMatch: RegExpExecArray | null;
    while ((commitMatch = commitRegex.exec(text)) !== null) {
      const sha = commitMatch[1];
      const commitMsg = commitMatch[2];
      if (!seenCommitShas.has(sha)) {
        seenCommitShas.add(sha);
        gitCommits.push({ sha, message: commitMsg.trim() });
      }
    }

    // Direct git commit output: e.g. "e11d9bb docs: update spec"
    const onelineRegex = /\b([0-9a-f]{7,40})\b\s+([^\n]+)/g;
    if (text.includes("git log") || text.includes("commit")) {
      let onelineMatch: RegExpExecArray | null;
      while ((onelineMatch = onelineRegex.exec(text)) !== null) {
        const sha = onelineMatch[1];
        const commitMsg = onelineMatch[2];
        if (GIT_SHA_HEX_REGEX.test(sha) && !seenCommitShas.has(sha)) {
          seenCommitShas.add(sha);
          gitCommits.push({ sha, message: commitMsg.trim() });
        }
      }
    }

    // 3. Test attestations (e.g. Babashka, pytest, vitest, npm test)
    // Babashka runner: "Passed: 105, Failed: 0" or "Ran X tests containing Y assertions. 0 failures, 0 errors."
    const clojureTestMatch = text.match(/Ran\s+(\d+)\s+tests.*?(?:(\d+)\s+failures?,\s*(\d+)\s+errors?)/i);
    if (clojureTestMatch) {
      const ran = parseInt(clojureTestMatch[1], 10) || 0;
      const failures = parseInt(clojureTestMatch[2], 10) || 0;
      const errors = parseInt(clojureTestMatch[3], 10) || 0;
      testAttestations.push({
        command: "clojure.test / babashka",
        passed: Math.max(0, ran - (failures + errors)),
        failed: failures + errors,
        exitCode: failures + errors === 0 ? 0 : 1,
      });
    }

    // Vitest / Jest: "Tests: X passed, Y failed, Z total"
    const vitestMatch = text.match(/Tests\s+(\d+)\s+passed(?:,\s*(\d+)\s+failed)?/i);
    if (vitestMatch) {
      const passed = parseInt(vitestMatch[1], 10) || 0;
      const failed = parseInt(vitestMatch[2] || "0", 10) || 0;
      testAttestations.push({
        command: "vitest / npm test",
        passed,
        failed,
        exitCode: failed === 0 ? 0 : 1,
      });
    }

    // Pytest: "X passed, Y failed in Zs"
    const pytestMatch = text.match(/(\d+)\s+passed(?:,\s*(\d+)\s+failed)?\s+in\s+[\d.]+s/i);
    if (pytestMatch) {
      const passed = parseInt(pytestMatch[1], 10) || 0;
      const failed = parseInt(pytestMatch[2] || "0", 10) || 0;
      testAttestations.push({
        command: "pytest",
        passed,
        failed,
        exitCode: failed === 0 ? 0 : 1,
      });
    }
  }

  return {
    modifiedFiles: Array.from(modifiedFiles).sort(),
    readFiles: Array.from(readFiles).sort(),
    gitCommits,
    codeSpecsExtracted,
    testAttestations,
  };
}

/**
 * Extracts morphic relation arrows connecting the turns to the categorical graph.
 */
function extractMorphicLineage(messages: RawMessage[], customInstructions?: string): EpistemicMorphicLineage {
  const buildsOn = new Set<string>();
  const convergesWith = new Set<string>();
  const departsFrom = new Set<string>();
  const respondsTo = new Set<string>();
  const downstream = new Set<string>();

  const allText = [
    customInstructions ?? "",
    ...messages.map((m) => extractTextContent(m.content)),
  ].join("\n");

  const parseArrows = (label: string, targetSet: Set<string>) => {
    const regex = new RegExp(`(?:${label}|${label.toLowerCase()}):?\\s*([^\\n]+)`, "gi");
    let match: RegExpExecArray | null;
    while ((match = regex.exec(allText)) !== null) {
      const items = match[1].split(/[,;]/).map((s) => s.trim()).filter(Boolean);
      for (const item of items) {
        targetSet.add(item);
      }
    }
  };

  parseArrows("Builds on", buildsOn);
  parseArrows("Converges with", convergesWith);
  parseArrows("Departs from", departsFrom);
  parseArrows("Responds to", respondsTo);
  parseArrows("Downstream", downstream);

  return {
    buildsOn: Array.from(buildsOn).sort(),
    convergesWith: Array.from(convergesWith).sort(),
    departsFrom: Array.from(departsFrom).sort(),
    respondsTo: Array.from(respondsTo).sort(),
    downstream: Array.from(downstream).sort(),
  };
}

/**
 * Pure function: projects messages into an EpistemicProjectionManifest.
 */
export function extractEpistemicManifest(
  messages: unknown[],
  options?: ProjectEpistemicOptions
): EpistemicProjectionManifest {
  const rawList = Array.isArray(messages) ? (messages as RawMessage[]) : [];
  const flushPatterns = options?.flushTurnPatterns ?? DEFAULT_FLUSH_PATTERNS;

  const verbatimUserLattice: EpistemicUserTurn[] = [];
  const seenUserPrompts = new Set<string>();

  let userTurnCount = 0;

  for (let i = 0; i < rawList.length; i++) {
    const msg = rawList[i];
    if (!msg || typeof msg !== "object") continue;

    const role = (msg.role ?? "user").toLowerCase();
    if (role !== "user") continue;

    const text = extractTextContent(msg.content);
    const isFlush = flushPatterns.some((p) => p.test(text));
    if (isFlush) continue;

    const normalized = text.trim();
    if (seenUserPrompts.has(normalized) && normalized.length > 0) continue;
    if (normalized.length > 0) seenUserPrompts.add(normalized);

    userTurnCount++;

    const senderId =
      msg.senderId ?? msg.sender_id ?? msg.authorId ?? msg.author_id ?? "unknown";
    const senderName =
      msg.senderName ?? msg.sender_name ?? msg.authorName ?? msg.author_name ?? "User";
    const messageId = msg.messageId ?? msg.message_id ?? msg.id;
    const timestampUtc =
      msg.timestampUtc ??
      msg.timestamp_utc ??
      (typeof msg.timestamp === "string"
        ? msg.timestamp
        : typeof msg.timestamp === "number"
          ? String(msg.timestamp)
          : "");

    verbatimUserLattice.push({
      turnIndex: userTurnCount,
      messageId,
      senderId: String(senderId),
      senderName: String(senderName),
      timestampUtc,
      verbatimText: normalized,
      inferredDirectives: extractDirectives(normalized),
    });
  }

  const technicalGeometry = extractTechnicalGeometry(rawList);
  const morphicLineage = extractMorphicLineage(rawList, options?.customInstructions);

  // Derive lean operational prompt context
  const literateResult = compactLiterate(messages, {
    customInstructions: options?.customInstructions,
    previousSummary: options?.previousSummary,
  });

  // Augment operational summary with Epistemic Projection index block
  const projectionBanner = [
    `\n\n## Epistemic Projection Coordinates`,
    `- **Verbatim User Directives Preserved:** ${verbatimUserLattice.length} turn(s)`,
    `- **Modified Artifacts:** ${technicalGeometry.modifiedFiles.length > 0 ? technicalGeometry.modifiedFiles.join(", ") : "none"}`,
    `- **Specifications Extracted:** ${technicalGeometry.codeSpecsExtracted.length} symbol(s)`,
    `- **Verified Tests:** ${technicalGeometry.testAttestations.length} suite(s)`,
  ].join("\n");

  const promptSummary = `${literateResult.summary}${projectionBanner}`.trim();

  return {
    schemaVersion: "2.0.0",
    sessionId: options?.sessionId ?? "unknown",
    lane: options?.lane ?? "main",
    compactionCount: options?.compactionCount ?? 1,
    projectedAtMs: options?.projectedAtMs ?? 0,
    promptSummary,
    verbatimUserLattice,
    technicalGeometry,
    morphicLineage,
  };
}
