/**
 * Unit & Integration tests for Epistemic Compaction Projection (CompactionProvider V2).
 *
 * Verifies:
 * 1. Extraction of verbatim user intent lattice without paraphrasing.
 * 2. Clojure spec / AST form detection and extraction.
 * 3. Git commit SHA and message extraction.
 * 4. Test attestation matrices (passed/failed/exitCode).
 * 5. Morphic lineage arrow extraction.
 * 6. Dual-surface projection & persistence (JSON + EDN).
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  extractEpistemicManifest,
  type EpistemicProjectionManifest,
} from "../../../src/plugins/oc-compaction-helper/src/epistemic-projection-logic.js";
import {
  persistEpistemicProjection,
  manifestToEdn,
} from "../../../src/plugins/oc-compaction-helper/src/epistemic-projection-io.js";

describe("Epistemic Compaction Projection (Pure Logic)", () => {
  it("preserves unique user directives verbatim in the lattice", () => {
    const messages = [
      {
        role: "user",
        senderId: "8031635700",
        senderName: "Ed Phil",
        messageId: "107211",
        timestampUtc: "2026-12-30T20:23:26Z",
        content: "Implement Fong-Ginsburg derivation machine and ensure bb tests pass.",
      },
      {
        role: "assistant",
        content: "Working on the Fong-Ginsburg minimal derivation algebra.",
      },
      {
        role: "user",
        senderId: "8031635700",
        senderName: "Ed Phil",
        messageId: "107215",
        timestampUtc: "2026-12-30T20:25:10Z",
        content: "Please verify SPEC-006 compliance against test suite.",
      },
    ];

    const manifest = extractEpistemicManifest(messages, {
      sessionId: "test-session-123",
      lane: "telegram:group:-1003842172831:topic:106983",
      compactionCount: 1,
    });

    expect(manifest.schemaVersion).toBe("2.0.0");
    expect(manifest.verbatimUserLattice).toHaveLength(2);

    const first = manifest.verbatimUserLattice[0];
    expect(first.senderId).toBe("8031635700");
    expect(first.senderName).toBe("Ed Phil");
    expect(first.messageId).toBe("107211");
    expect(first.verbatimText).toBe(
      "Implement Fong-Ginsburg derivation machine and ensure bb tests pass."
    );
    expect(first.inferredDirectives).toContain(
      "Implement Fong-Ginsburg derivation machine and ensure bb tests pass."
    );

    const second = manifest.verbatimUserLattice[1];
    expect(second.verbatimText).toBe(
      "Please verify SPEC-006 compliance against test suite."
    );
  });

  it("extracts Clojure spec.alpha definitions and git commit coordinates", () => {
    const messages = [
      {
        role: "user",
        content: "Define the minimalist machine state spec in Clojure.",
      },
      {
        role: "assistant",
        content:
          "Here is the formal specification:\n" +
          "(s/def ::state (s/keys :req-un [::workspace ::storage ::output]))\n" +
          "Committed to branch in [feat/fong-ginsburg e11d9bb04e] feat(mg): add minimal machine state",
      },
    ];

    const manifest = extractEpistemicManifest(messages);

    expect(manifest.technicalGeometry.codeSpecsExtracted).toHaveLength(1);
    const spec = manifest.technicalGeometry.codeSpecsExtracted[0];
    expect(spec.symbol).toBe("state");
    expect(spec.form).toContain("(s/def ::state");

    expect(manifest.technicalGeometry.gitCommits).toHaveLength(1);
    const commit = manifest.technicalGeometry.gitCommits[0];
    expect(commit.sha).toBe("e11d9bb04e");
    expect(commit.message).toBe("feat(mg): add minimal machine state");
  });

  it("extracts test attestation metrics from Babashka / clojure.test output", () => {
    const messages = [
      {
        role: "assistant",
        content:
          "Executing test runner:\n" +
          "Testing phosphene.grammatica.mg.core-test\n" +
          "Ran 105 tests containing 240 assertions. 0 failures, 0 errors.",
      },
    ];

    const manifest = extractEpistemicManifest(messages);

    expect(manifest.technicalGeometry.testAttestations).toHaveLength(1);
    const attestation = manifest.technicalGeometry.testAttestations[0];
    expect(attestation.command).toContain("clojure.test");
    expect(attestation.passed).toBe(105);
    expect(attestation.failed).toBe(0);
    expect(attestation.exitCode).toBe(0);
  });

  it("extracts morphic relation arrows from context", () => {
    const messages = [
      {
        role: "assistant",
        content:
          "Summary of morphic graph links:\n" +
          "Builds on: SPEC-005-mg-regular-derivation-trees, Salvati-2015\n" +
          "Converges with: Fong-Ginsburg-2019-SMC\n" +
          "Departs from: Classical-Stabler-1997\n" +
          "Responds to: PR-391\n" +
          "Downstream: PR-392-bilattice-category",
      },
    ];

    const manifest = extractEpistemicManifest(messages);

    expect(manifest.morphicLineage.buildsOn).toContain(
      "SPEC-005-mg-regular-derivation-trees"
    );
    expect(manifest.morphicLineage.buildsOn).toContain("Salvati-2015");
    expect(manifest.morphicLineage.convergesWith).toContain(
      "Fong-Ginsburg-2019-SMC"
    );
    expect(manifest.morphicLineage.departsFrom).toContain(
      "Classical-Stabler-1997"
    );
    expect(manifest.morphicLineage.respondsTo).toContain("PR-391");
    expect(manifest.morphicLineage.downstream).toContain(
      "PR-392-bilattice-category"
    );
  });
});

describe("Epistemic Compaction Persistence (IO)", () => {
  let tmpWorkspace: string;

  beforeEach(() => {
    tmpWorkspace = mkdtempSync(join(tmpdir(), "oc-epistemic-test-"));
  });

  afterEach(() => {
    rmSync(tmpWorkspace, { recursive: true, force: true });
  });

  it("persists dual-surface manifest to topic state dir in JSON and EDN", () => {
    const manifest: EpistemicProjectionManifest = {
      schemaVersion: "2.0.0",
      sessionId: "session-topic-106983",
      lane: "telegram:group:-1003842172831:topic:106983",
      compactionCount: 2,
      projectedAtMs: 1767211200000,
      promptSummary: "# Lean Prompt Suffix\nReady for next turn.",
      verbatimUserLattice: [
        {
          turnIndex: 1,
          messageId: "msg-1",
          senderId: "8031635700",
          senderName: "Ed Phil",
          timestampUtc: "2026-12-31T20:00:00Z",
          verbatimText: "Maintain Relativized Minimality constraint in parser.",
          inferredDirectives: ["Maintain Relativized Minimality constraint in parser."],
        },
      ],
      technicalGeometry: {
        modifiedFiles: ["work/topic-106983/src/parser.clj"],
        readFiles: ["work/topic-106983/deps.edn"],
        gitCommits: [{ sha: "927f6973f", message: "docs: update topology" }],
        codeSpecsExtracted: [
          {
            namespace: "phosphene.grammatica.mg.core",
            symbol: "relativized-minimality",
            sourcePath: "work/topic-106983/src/parser.clj",
            form: "(s/def ::relativized-minimality boolean?)",
          },
        ],
        testAttestations: [
          { command: "bb test", passed: 42, failed: 0, exitCode: 0 },
        ],
      },
      morphicLineage: {
        buildsOn: ["SPEC-002"],
        convergesWith: [],
        departsFrom: [],
        respondsTo: ["Issue-42"],
        downstream: ["PR-393"],
      },
    };

    const res = persistEpistemicProjection(manifest, {
      workspaceRoot: tmpWorkspace,
      topicId: 106983,
    });

    expect(res.success).toBe(true);
    expect(res.jsonPath).toBeDefined();
    expect(res.ednPath).toBeDefined();
    expect(res.activeGeometryPath).toBeDefined();

    // Verify written files exist
    expect(existsSync(res.jsonPath!)).toBe(true);
    expect(existsSync(res.ednPath!)).toBe(true);
    expect(existsSync(res.activeGeometryPath!)).toBe(true);

    // Verify EDN content structure
    const edn = readFileSync(res.ednPath!, "utf8");
    expect(edn).toContain(':schema-version "2.0.0"');
    expect(edn).toContain(':user-lattice');
    expect(edn).toContain("Maintain Relativized Minimality constraint in parser.");
    expect(edn).toContain("phosphene.grammatica.mg.core");

    // Verify active geometry pointer
    const pointer = readFileSync(res.activeGeometryPath!, "utf8");
    expect(pointer).toContain(":active-generation 2");
    expect(pointer).toContain(":tests-attested-count 1");
  });
});
