/**
 * Tier 1 Unit Spec: oc-lane-supervisor / payload-spill slice.
 *
 * @dft Pure unit tests — verifies 4KB spill trigger, 25-head/10-tail preview,
 *      read/memory_get anti-loop exemption, and fail-open SpillIO handling.
 */

import { describe, it, expect } from "vitest";
import { createPayloadSpillSliceState } from "../state.js";
import { planPayloadSpill } from "../logic.js";
import { InMemorySpillIO, writeSpillArtifact } from "../io.js";

describe("oc-lane-supervisor / slices/payload-spill (Tier 1 Unit)", () => {
  it("plans a 25-head / 10-tail spill card for outputs exceeding 4KB", () => {
    const state = createPayloadSpillSliceState();
    const lines = Array.from({ length: 60 }, (_, i) => `Line ${i + 1}: ${"x".repeat(80)}`);
    const raw = lines.join("\n");
    const msg = { role: "toolResult", toolName: "exec", content: [{ type: "text", text: raw }] };

    const plan = planPayloadSpill(state, { enabled: true, maxInlineBytes: 4096 }, {
      sessionId: "sess-1",
      toolName: "exec",
      message: msg,
    });

    expect(plan.shouldSpill).toBe(true);
    expect(plan.spillPath).toBe("/tmp/openclaw-spill/sess-1/exec-1.log");
    const cardText = (plan.cardMessage as { content: Array<{ text: string }> }).content[0].text;
    expect(cardText).toContain("Line 1:");
    expect(cardText).toContain("Line 25:");
    expect(cardText).toContain("25 lines omitted");
    expect(cardText).toContain("Line 51:");
    expect(cardText).toContain("Line 60:");
    expect(cardText).toContain('read(path="/tmp/openclaw-spill/sess-1/exec-1.log"');
  });

  it("exempts read and memory_get tools to prevent spill-read infinite loops", () => {
    const state = createPayloadSpillSliceState();
    const big = "x".repeat(8000);
    const msg = { role: "toolResult", toolName: "read", content: [{ type: "text", text: big }] };

    const readPlan = planPayloadSpill(state, { enabled: true }, {
      sessionId: "sess-1",
      toolName: "read",
      message: msg,
    });
    expect(readPlan.shouldSpill).toBe(false);

    const memPlan = planPayloadSpill(state, { enabled: true }, {
      sessionId: "sess-1",
      toolName: "memory_get",
      message: msg,
    });
    expect(memPlan.shouldSpill).toBe(false);
  });

  it("writes spill artifacts via InMemorySpillIO and fails open on I/O errors", () => {
    const io = new InMemorySpillIO();
    const ok = writeSpillArtifact(io, "/tmp/spill/s1", "/tmp/spill/s1/exec-1.log", "payload");
    expect(ok.ok).toBe(true);
    expect(io.files.get("/tmp/spill/s1/exec-1.log")).toBe("payload");

    const brokenIo = new InMemorySpillIO();
    brokenIo.writeFileSync = () => {
      throw new Error("ENOSPC");
    };
    const fail = writeSpillArtifact(brokenIo, "/tmp/spill/s1", "/tmp/spill/s1/exec-2.log", "payload");
    expect(fail.ok).toBe(false);
    expect(fail.error).toContain("ENOSPC");
  });
});
