/**
 * Tier 3 BDD Spec: Empirical Bloat Mitigation & Laissez-Faire OWA Pragmatic Offloading
 *
 * @dft Traceable 1:1 Gherkin scenarios verified via InMemoryPluginApi and InMemorySpillIO.
 *      Zero hard blocks — strict OWA laissez-faire steering and pragmatic cruft offloading.
 */

import { describe, it, expect } from "vitest";
import {
  initTurnEnergy,
  applyEnergyAction,
} from "../../src/plugins/shared/efficiency-energy-logic.js";
import pluginDef from "../../src/plugins/v2/oc-lane-supervisor/src/index.js";
import { InMemorySpillIO } from "../../src/plugins/v2/oc-lane-supervisor/src/slices/payload-spill/io.js";
import { InMemoryPluginApi } from "../doubles/in-memory-plugin-api.js";

describe("Feature: Empirical Bloat Mitigation & Laissez-Faire OWA Pragmatic Offloading", () => {
  it("Scenario: Tool result exceeding 4KB spills to disk with 25-head / 10-tail preview card", async () => {
    const api = new InMemoryPluginApi();
    const spillIO = new InMemorySpillIO();
    pluginDef.register(api, {
      enablePayloadSpill: true,
      spillIO,
      spillMaxInlineBytes: 4096,
      sessionsReader: () => ({}),
      sessionsWriter: () => {},
    });

    const ctx = { sessionId: "sess-spill-1", channelId: "telegram" };
    await api.dispatchHook("before_agent_run", { prompt: "Run build", channelId: "telegram" }, ctx);

    const lines = Array.from({ length: 60 }, (_, i) => `Line ${i + 1}: ${"x".repeat(80)}`);
    const largeContent = lines.join("\n");

    const [res] = await api.dispatchHook(
      "tool_result_persist",
      {
        toolName: "exec",
        message: { role: "toolResult", toolName: "exec", content: [{ type: "text", text: largeContent }] },
      },
      ctx,
    );

    const expectedPath = "/tmp/openclaw-spill/sess-spill-1/exec-1.log";
    expect(spillIO.files.get(expectedPath)).toBe(largeContent);

    const cardText =
      (res as { message?: { content?: Array<{ text: string }> } })?.message?.content?.[0]?.text ?? "";
    expect(cardText).toContain("📦 [Large payload offloaded:");
    expect(cardText).toContain(expectedPath);
    expect(cardText).toContain("Line 1:");
    expect(cardText).toContain("Line 25:");
    expect(cardText).toContain("Line 51:");
    expect(cardText).toContain("Line 60:");

    // Exempt `read` tool never re-spills large file slices
    const [readRes] = await api.dispatchHook(
      "tool_result_persist",
      {
        toolName: "read",
        message: { role: "toolResult", toolName: "read", content: [{ type: "text", text: largeContent }] },
      },
      ctx,
    );
    expect(spillIO.files.size).toBe(1);
    const readText =
      (readRes as { message?: { content?: Array<{ text: string }> } })?.message?.content?.[0]?.text ?? "";
    expect(readText).not.toContain("📦 [Large payload offloaded:");
  });

  it("Scenario: In-lane sleep command is steered via positive offload incentives without hard blocking", async () => {
    const api = new InMemoryPluginApi();
    pluginDef.register(api, {
      sessionsReader: () => ({}),
      sessionsWriter: () => {},
    });

    const ctx = {
      sessionId: "sess-sleep-owa",
      channelId: "telegram",
      chatId: "-1003842172831",
      topicId: "83272",
    };
    await api.dispatchHook("before_agent_run", { prompt: "Wait and check", channelId: "telegram" }, ctx);

    // Strict OWA: before_tool_call MUST NOT block sleep commands
    const [gate] = await api.dispatchHook(
      "before_tool_call",
      { toolName: "exec", params: { command: "sleep 10 && curl http://localhost:8080" } },
      ctx,
    );
    expect((gate as { block?: boolean } | undefined)?.block).not.toBe(true);

    // tool_result_persist emits a positive async offload invitation (+250E rebate guidance)
    const [persisted] = await api.dispatchHook(
      "tool_result_persist",
      {
        toolName: "exec",
        message: { role: "toolResult", toolName: "exec", content: [{ type: "text", text: "200 OK" }] },
      },
      ctx,
    );
    const text =
      (persisted as { message?: { content?: Array<{ text: string }> } })?.message?.content
        ?.map((c) => c.text)
        .join("\n") ?? "";
    expect(text).toContain("Async offload opportunity");
    expect(text).toContain("task_dispatch");
    expect(text).toContain("+250E rebate");
  });

  it("Scenario: Consecutive zero-delta polls incur bounded compounded energy drain and reset on productive work", () => {
    let state = initTurnEnergy("standard"); // 1000E

    // 1st consecutive zero-delta poll: 1x (100E) -> 900E
    state = applyEnergyAction(state, { toolName: "process", durationMs: 0, isZeroDelta: true });
    expect(state.remainingEnergy).toBe(900);
    expect(state.counters.zeroDeltaPollStreak).toBe(1);

    // 2nd consecutive zero-delta poll: 2x (200E) -> 700E
    state = applyEnergyAction(state, { toolName: "process", durationMs: 0, isZeroDelta: true });
    expect(state.remainingEnergy).toBe(700);
    expect(state.counters.zeroDeltaPollStreak).toBe(2);

    // 3rd consecutive zero-delta poll: 4x (400E) -> 300E
    state = applyEnergyAction(state, { toolName: "process", durationMs: 0, isZeroDelta: true });
    expect(state.remainingEnergy).toBe(300);
    expect(state.counters.zeroDeltaPollStreak).toBe(3);

    // Productive action resets consecutive streak back to 0 (next zero-delta poll is 1x = 100E)
    state = applyEnergyAction(state, { toolName: "read", durationMs: 0, isTargetedRead: true });
    expect(state.counters.zeroDeltaPollStreak).toBe(0);
    const beforeResetPoll = state.remainingEnergy;
    state = applyEnergyAction(state, { toolName: "process", durationMs: 0, isZeroDelta: true });
    expect(beforeResetPoll - state.remainingEnergy).toBe(100);
    expect(state.counters.zeroDeltaPollStreak).toBe(1);
  });

  it("Scenario: Ephemeral advisories are visible in transient tool results and stripped cleanly before transcript persistence", async () => {
    const api = new InMemoryPluginApi();
    pluginDef.register(api, {
      sessionsReader: () => ({}),
      sessionsWriter: () => {},
    });

    const msgWithNotice = {
      role: "toolResult",
      toolName: "exec",
      content: [
        { type: "text", text: "stdout data mentioning ⚡ Turn density high in logs" },
        {
          type: "text",
          text: "\n\n[⚡ Energy: 100/1000 (10%) | Tier: STANDARD]\n⚡ Turn density high (15 actions). To avoid hitting lane timeout (600s), offload remaining inspection:\n  → sessions_spawn(task=\"...\", runtime=\"subagent\") followed by sessions_yield()",
          ephemeral: true,
        },
      ],
    };

    const [writeRes] = await api.dispatchHook(
      "before_message_write",
      { message: msgWithNotice, sessionKey: "test-sess" },
      { sessionId: "test-sess" },
    );

    const cleaned = (writeRes as { message?: { content?: Array<{ text: string }> } })?.message;
    const text = cleaned?.content?.map((c) => c.text).join("\n") ?? "";
    // Legitimate tool output is preserved verbatim (never truncated by greedy regex!)
    expect(text).toContain("stdout data mentioning ⚡ Turn density high in logs");
    expect(text).not.toContain("[⚡ Energy:");
    expect(text).not.toContain("sessions_spawn");
  });

  it("Scenario: High turn density at 25+ actions emits positive offload invitation without hard blocking", async () => {
    const api = new InMemoryPluginApi();
    pluginDef.register(api, {
      sessionsReader: () => ({}),
      sessionsWriter: () => {},
    });

    const ctx = { sessionId: "sess-density-25", channelId: "telegram" };
    await api.dispatchHook("before_agent_run", { prompt: "Deep audit", channelId: "telegram" }, ctx);

    let lastText = "";
    for (let i = 1; i <= 25; i++) {
      const [persisted] = await api.dispatchHook(
        "tool_result_persist",
        {
          toolName: "read",
          message: { role: "toolResult", toolName: "read", content: [{ type: "text", text: `r${i}` }] },
        },
        ctx,
      );
      lastText =
        (persisted as { message?: { content?: Array<{ text: string }> } })?.message?.content
          ?.map((c) => c.text)
          .join("\n") ?? "";
    }

    // 26th tool call MUST NOT be blocked (Strict OWA Non-Gating)
    const [gate] = await api.dispatchHook(
      "before_tool_call",
      { toolName: "read", params: { path: "next.ts" } },
      ctx,
    );
    expect((gate as { block?: boolean } | undefined)?.block).not.toBe(true);

    // Delegation tool is likewise never blocked
    const [spawnGate] = await api.dispatchHook(
      "before_tool_call",
      { toolName: "sessions_spawn", params: { task: "subtask" } },
      ctx,
    );
    expect((spawnGate as { block?: boolean } | undefined)?.block).not.toBe(true);

    // Positive synthesis & delegation invitation was emitted
    expect(lastText).toContain("sessions_spawn");
    expect(lastText).toContain("+250E rebate");
  });
});
