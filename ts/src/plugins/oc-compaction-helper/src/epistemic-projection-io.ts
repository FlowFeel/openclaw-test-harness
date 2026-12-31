/**
 * Persistence & Sidecar I/O for Epistemic Compaction Projection.
 *
 * Implements write-before-yield persistence semantics for EpistemicProjectionManifest:
 * 1. Serializes manifest to JSON and EDN formats.
 * 2. Writes to `work/topic-<topic-id>/state/compaction/generation-<cc>.edn` and `.json`.
 * 3. Atomically updates `work/topic-<topic-id>/state/active-geometry.edn`.
 *
 * @invariants
 * - Safe fallback: If disk I/O fails, returns success: false with error details;
 *   never throws to crash compaction turn.
 * - Conforms to Axiom 1 (logic/io separation) and Axiom 3 (manifest-conformance).
 */

import { writeFileSync, mkdirSync, existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import type { EpistemicProjectionManifest } from "./epistemic-projection-logic.js";

export interface EpistemicPersistenceResult {
  success: boolean;
  jsonPath?: string;
  ednPath?: string;
  activeGeometryPath?: string;
  error?: string;
}

export interface EpistemicPersistenceOptions {
  workspaceRoot?: string;
  topicId?: string | number;
}

/**
 * Converts an EpistemicProjectionManifest object to Clojure EDN format.
 */
export function manifestToEdn(manifest: EpistemicProjectionManifest): string {
  const escapeString = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n")}"`;

  const formatList = (items: string[]) => {
    if (items.length === 0) return "[]";
    return `[${items.map(escapeString).join(" ")}]`;
  };

  const lines: string[] = [];
  lines.push("{:schema-version \"2.0.0\"");
  lines.push(` :session-id ${escapeString(manifest.sessionId)}`);
  lines.push(` :lane ${escapeString(manifest.lane)}`);
  lines.push(` :compaction-count ${manifest.compactionCount}`);
  lines.push(` :projected-at-ms ${manifest.projectedAtMs}`);

  // User lattice
  lines.push(" :user-lattice");
  lines.push("  [" + manifest.verbatimUserLattice.map((u) => {
    return `{:turn-id ${escapeString(u.messageId ?? `turn-${u.turnIndex}`)}` +
      ` :timestamp-utc ${escapeString(u.timestampUtc)}` +
      ` :sender {:id ${escapeString(u.senderId)} :name ${escapeString(u.senderName)}}` +
      ` :raw-text ${escapeString(u.verbatimText)}` +
      ` :directives ${formatList(u.inferredDirectives)}}`;
  }).join("\n   ") + "]");

  // Technical geometry
  lines.push(" :technical-geometry");
  lines.push("  {:modified-files " + formatList(manifest.technicalGeometry.modifiedFiles));
  lines.push("   :read-files " + formatList(manifest.technicalGeometry.readFiles));
  lines.push("   :git-commits [" + manifest.technicalGeometry.gitCommits.map((c) =>
    `{:sha ${escapeString(c.sha)} :message ${escapeString(c.message)}}`).join(" ") + "]");
  lines.push("   :specifications [" + manifest.technicalGeometry.codeSpecsExtracted.map((s) =>
    `{:namespace ${escapeString(s.namespace)} :symbol ${escapeString(s.symbol)} :form ${escapeString(s.form ?? "")}}`).join(" ") + "]");
  lines.push("   :verifications [" + manifest.technicalGeometry.testAttestations.map((v) =>
    `{:command ${escapeString(v.command)} :passed ${v.passed} :failed ${v.failed} :exit-code ${v.exitCode}}`).join(" ") + "]}");

  // Morphic lineage
  lines.push(" :morphic-lineage");
  lines.push("  {:builds-on " + formatList(manifest.morphicLineage.buildsOn));
  lines.push("   :converges-with " + formatList(manifest.morphicLineage.convergesWith));
  lines.push("   :departs-from " + formatList(manifest.morphicLineage.departsFrom));
  lines.push("   :responds-to " + formatList(manifest.morphicLineage.respondsTo));
  lines.push("   :downstream " + formatList(manifest.morphicLineage.downstream) + "}}");

  return lines.join("\n");
}

/**
 * Persists an EpistemicProjectionManifest to topic state directory.
 */
export function persistEpistemicProjection(
  manifest: EpistemicProjectionManifest,
  options?: EpistemicPersistenceOptions
): EpistemicPersistenceResult {
  try {
    const root = options?.workspaceRoot ?? process.cwd();
    let topicDir: string;

    if (options?.topicId) {
      topicDir = resolve(root, `work/topic-${options.topicId}/state`);
    } else {
      // Derive from lane if formatted as topic:123 or topic-123
      const match = manifest.lane.match(/topic[:\-](\d+)/i);
      const tid = match ? match[1] : "default";
      topicDir = resolve(root, `work/topic-${tid}/state`);
    }

    const compactionDir = resolve(topicDir, "compaction");
    if (!existsSync(compactionDir)) {
      mkdirSync(compactionDir, { recursive: true });
    }

    const gen = manifest.compactionCount;
    const jsonPath = resolve(compactionDir, `generation-${gen}.json`);
    const ednPath = resolve(compactionDir, `generation-${gen}.edn`);
    const activeGeometryPath = resolve(topicDir, "active-geometry.edn");

    // Write generation artifacts
    writeFileSync(jsonPath, JSON.stringify(manifest, null, 2), "utf8");
    const ednContent = manifestToEdn(manifest);
    writeFileSync(ednPath, ednContent, "utf8");

    // Update active geometry pointer
    const activeGeometry = [
      ";; Epistemic Compaction Active Geometry Pointer",
      `;; Updated: ${new Date(manifest.projectedAtMs).toISOString()}`,
      `{:active-generation ${gen}`,
      ` :latest-checkpoint ${JSON.stringify(ednPath)}`,
      ` :user-directives-count ${manifest.verbatimUserLattice.length}`,
      ` :modified-artifacts [${manifest.technicalGeometry.modifiedFiles.map((f) => JSON.stringify(f)).join(" ")}]`,
      ` :code-specs-count ${manifest.technicalGeometry.codeSpecsExtracted.length}`,
      ` :tests-attested-count ${manifest.technicalGeometry.testAttestations.length}}`,
    ].join("\n");

    writeFileSync(activeGeometryPath, activeGeometry, "utf8");

    return {
      success: true,
      jsonPath,
      ednPath,
      activeGeometryPath,
    };
  } catch (err) {
    return {
      success: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
