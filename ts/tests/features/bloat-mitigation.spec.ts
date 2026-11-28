/**
 * Tier 3 BDD Spec: Empirical Bloat Mitigation & Forensic Telemetry Safeguards
 *
 * @dft Verified against oc-lane-supervisor, oc-session-guard, payload-spill-logic, and economic-policy-logic.
 * @see meta/team/specs/plugins-v2-efficiency-and-energy-spec.md §6
 */

import { describe, it, expect } from "vitest";
import { evaluatePayloadSpill, formatSpillPointerCard } from "../../src/plugins/shared/payload-spill-logic.js";
import { initTurnEnergy, applyEnergyAction } from "../../src/plugins/shared/efficiency-energy-logic.js";
import pluginDef from "../../src/plugins/v2/oc-lane-supervisor/src/index.js";
import { InMemoryPluginApi } from "../doubles/in-memory-plugin-api.js";

describe("Feature: Empirical Bloat Mitigation & Forensic Telemetry Safeguards", () => {
  describe("Scenario: Tool result exceeding 4KB spills to disk with 25-head / 10-tail preview card", () => {
    it("evaluates payload spill for tool outputs >4KB and formats 25-head/10-tail preview", () => {
      const lines = Array.from({ length: 60 }, (_, i) => `Line ${i + 1}: ${"x".repeat(80)}`);
      const largeContent = lines.join("\n");
      const decision = evaluatePayloadSpill(largeContent, "exec", { maxInlineBytes: 4096 });

      expect(decision.shouldSpill).toBe(true);
      expect(decision.totalBytes).toBeGreaterThan(4096);
      expect(decision.inferredExtension).toBe("log");

      const card = formatSpillPointerCard({
        spillPath: "/tmp/openclaw-spill/sess-1/exec-abc.log",
        totalBytes: decision.totalBytes,
        preview: decision.preview,
        toolName: "exec",
      });

      expect(card).toContain("📦 [Large payload offloaded:");
      expect(card).toContain("/tmp/openclaw-spill/sess-1/exec-abc.log");
      expect(card).toContain("Preview:");
      expect(card).toContain("read(path=\"/tmp/openclaw-spill/sess-1/exec-abc.log\"");
    });
  });

  describe("Scenario: In-lane sleep command is fast-rejected in interactive lanes", () => {
    it("fast-rejects sleep commands in before_tool_call with in_lane_sleep_forbidden", async () => {
      const api = new InMemoryPluginApi();
      pluginDef.register(api, {});

      const ctx = {
        sessionId: "sess-interactive",
        channelId: "telegram",
        chatId: "-1003842172831",
        topicId: "83272",
      };

      const [res] = await api.dispatchHook(
        "before_tool_call",
        {
          toolName: "exec",
          params: { command: "sleep 10 && curl http://localhost:8080" },
        },
        ctx,
      );

      const decision = res as { block?: boolean; blockReason?: string };
      expect(decision.block).toBe(true);
      expect(decision.blockReason).toContain("in_lane_sleep_forbidden");
      expect(decision.blockReason).toContain("task_dispatch");
    });
  });

  describe("Scenario: Consecutive zero-delta polls incur escalating compounded energy drain", () => {
    it("compounds penalty drain exponentially (100E * 2^n) on consecutive zero-delta polls", () => {
      let state = initTurnEnergy("standard"); // 1000E

      // 1st zero delta poll: n=0 -> 100E drain -> 900E
      state = applyEnergyAction(state, {
        toolName: "process",
        durationMs: 0,
        isZeroDelta: true,
      });
      const remaining1 = state.remainingEnergy;
      expect(remaining1).toBe(900);

      // 2nd consecutive zero delta poll: n=1 -> 100E * 2 = 200E drain -> 700E
      state = applyEnergyAction(state, {
        toolName: "process",
        durationMs: 0,
        isZeroDelta: true,
      });
      const remaining2 = state.remainingEnergy;
      expect(remaining1 - remaining2).toBe(200);
      expect(remaining2).toBe(700);

      // 3rd consecutive zero delta poll: n=2 -> 100E * 4 = 400E drain -> 300E
      state = applyEnergyAction(state, {
        toolName: "process",
        durationMs: 0,
        isZeroDelta: true,
      });
      const remaining3 = state.remainingEnergy;
      expect(remaining2 - remaining3).toBe(400);
      expect(state.remainingEnergy).toBe(300);
    });
  });

  describe("Scenario: Turn action ceiling enforces hard soft landing at 25 actions", () => {
    it("blocks tool calls at the 25-action ceiling with action_ceiling_reached", async () => {
      const api = new InMemoryPluginApi();
      pluginDef.register(api, {});

      const ctx = { sessionId: "sess-action-ceiling" };
      await api.dispatchHook("before_agent_run", { prompt: "Run long pipeline" }, ctx);

      // Execute 25 tool results
      for (let i = 1; i <= 25; i++) {
        await api.dispatchHook(
          "tool_result_persist",
          {
            toolName: "read",
            message: { role: "toolResult", toolName: "read", content: [{ type: "text", text: `result ${i}` }] },
          },
          ctx,
        );
      }

      // 26th tool call must be blocked
      const [res] = await api.dispatchHook(
        "before_tool_call",
        {
          toolName: "read",
          params: { path: "test.txt" },
        },
        ctx,
      );

      const decision = res as { block?: boolean; blockReason?: string };
      expect(decision.block).toBe(true);
      expect(decision.blockReason).toContain("action_ceiling_reached");
      expect(decision.blockReason).toContain("Maximum turn action limit (25) reached");
    });
  });

  describe("Scenario: Ephemeral advisories are visible in prompt envelope but stripped from persistent transcript", () => {
    it("strips ephemeral warning banners in before_message_write while allowing them in transient memory", async () => {
      const api = new InMemoryPluginApi();
      pluginDef.register(api, {});

      const msgWithNotice = {
        role: "toolResult",
        toolName: "exec",
        content: [
          { type: "text", text: "stdout data" },
          {
            type: "text",
            text: "\n\n[⚡ Energy: 100/1000 (10%) | Tier: STANDARD]\n⚡ Turn density high (15 actions). To avoid hitting lane timeout (600s), offload heavy inspection:\n  → durable_spawn...",
          },
        ],
      };

      const [writeRes] = await api.dispatchHook(
        "before_message_write",
        {
          message: msgWithNotice,
          sessionKey: "test-sess",
        },
        { sessionId: "test-sess" },
      );

      const cleaned = (writeRes as { message?: { content?: Array<{ type: string; text: string }> } })?.message;
      const text = cleaned?.content?.map((c) => c.text).join("\n") ?? "";
      expect(text).toContain("stdout data");
      expect(text).not.toContain("Turn density high");
      expect(text).not.toContain("[⚡ Energy:");
    });
  });
});
