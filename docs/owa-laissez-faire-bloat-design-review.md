# Design Review & Coaching Notes: Laissez-Faire OWA & Empirical Bloat Mitigation (PR #82)

> **Context:** Review of the initial PR #82 (`feat(bloat): empirical bloat mitigation, in-lane sleep gating, and ephemeral notices`) and the principles behind its refactor into a Phosphene DFT Axiomatic, Laissez-Faire Open-World Assumption (OWA) design.
> **Core Principle:** *Errors in CI are empirical indications of deeper design issues — and hard blocks in `before_tool_call` are a symptom of closed-world gating priors that run counter to Phosphene's laissez-faire, incentive-driven architecture.*

---

## 1. Where the Initial Design Missed the Mark

### 1.1 Hard Blocks & Caps Violate Laissez-Faire OWA (and Create Deadlocks)
The initial implementation introduced two `before_tool_call` hard blocks:
1. Blocking `exec` commands containing `sleep N` (`in_lane_sleep_forbidden`).
2. Blocking *all* tool calls once a turn reached 25 actions (`evaluateEnergyGate`), while simultaneously instructing the agent to call `sessions_spawn` or `task_dispatch` to offload work.

**Why this fails:**
- **Philosophical mismatch:** Agent priors strongly bias toward defensive gating, caps, and prohibition. Under Phosphene's OWA and laissez-faire philosophy, the runtime should **never** forbid legitimate agency with hard blocks. Instead, it should make the **better path easier and more rewarding** through pragmatic offloading (e.g., payload spilling), positive economic incentives/rebates (`+250E` for delegation, `+50P` for pipeline batching), and actionable navigation bridges.
- **Self-inflicted deadlock:** Blocking all tools at action 25 blocked the very offload tools (`sessions_spawn`, `task_dispatch`) the notice told the agent to use, trapping the turn in a dead end.
- **False positives on regex gating:** Matching `/\bsleep\s+\d+/i` against raw command strings blocks benign commands like `grep "sleep 10" logs.txt` or `echo "sleep 5"`.

### 1.2 Phantom Implementation (Unwired `payload-spill-logic`)
A shared `payload-spill-logic.ts` module was written and unit-tested in isolation, and BDD Scenario #1 claimed oversized tool outputs were spilled to `/tmp/oc-spill/` — yet **`oc-lane-supervisor` never imported or wired `payload-spill-logic` into `tool_result_persist`**.
- **Lesson:** Pure logic that is not wired into a real vertical slice (`state.ts`, `io.ts`, `logic.ts`, `slice.ts`) and exercised through the plugin's actual hook surface (`api.on("tool_result_persist", ...)`) is dead code. Pragmatic offloading of tool cruft is *how* we eliminate the need for gating — it must be first-class, fail-open, loop-safe (exempting `read` / `memory_get`), and coordinated with downstream truncation (`skipTruncation`).

### 1.3 Greedy String-Surgery Regexes & Foundry Violations
- Inline regexes were placed directly in `logic.ts` and `actionable-bridge-logic.ts`, violating Foundry's `no-inline-regex` axiom.
- Worse, the inline stripping regex in `actionable-bridge-logic.ts` (`|⚡ Turn density high[\s\S]*`) was unbounded and greedy — if a tool output legitimately contained that phrase, `stripEphemeralBridgeNotice` would silently truncate all remaining legitimate tool output.
- **Lesson:** All regexes belong in `shared/regex-library.ts`, must be bounded and non-greedy, and ephemeral UI/bridge artifacts should be **structurally tagged** (`ephemeral: true` on appended `content[]` blocks) rather than carved out of raw text with greedy wildcards.

### 1.4 Unbounded Cumulative Counter Treated as a Consecutive Streak
The initial `zero_delta_poll` drain multiplied by cumulative `counters.zeroDeltaPolls` across the entire turn with no reset and no cap. An agent that polled twice, did 15 productive actions, and polled once later was penalized as if it were stuck in a spin loop.
- **Lesson:** A streak is a **consecutive** invariant (`zeroDeltaPollStreak`), must reset to `0` on any productive non-zero-delta action, and must be **bounded** (e.g. `maxMultiplier = 8`) so the ledger algebra stays well-behaved.

### 1.5 BDD Traceability & Test Honesty
`bloat-mitigation.spec.ts` failed `traceability.spec.ts` on all 5 scenarios because it used `describe("Scenario: ...")` + `it("...")` instead of exact 1:1 `it("Scenario: ...")` titles matching `bloat-mitigation.feature`, and tested mocked/standalone helpers rather than the real `oc-lane-supervisor` plugin hooks.
- **Lesson:** CI checks (`validate:foundry`, `traceability.spec.ts`, `oc-hook-contract-gate.spec.ts`) are structural design sensors, not bureaucratic hurdles. Treat every CI failure as a signal to re-examine the architecture.

---

## 2. How to Approach Future Design & PRs

Before writing code for any runtime supervision or efficiency feature, check your design against these six Phosphene DFT / OWA invariants:

1. **Positive Predications & Incentives Over Gating:**
   - Never add `block: true` to `before_tool_call` to curb bloat, density, or suboptimal patterns.
   - Ask: *"What friction or cruft is making the agent struggle, and how can we offload that cruft pragmatically or reward the better workflow?"*
   - Pair any friction signal (e.g., `-75E` on in-lane `sleep`, bounded streak drain on consecutive zero-delta polls) with a **concrete, positive offload path** (`task_dispatch`, `durable_spawn`, `process(yieldMs=...)`) and a **positive economic rebate** (`+250E`).
2. **Vertical Slice Ownership & Fail-Open I/O:**
   - Every runtime capability (like `payload-spill`) gets its own dedicated slice (`state.ts`, `io.ts`, `logic.ts`, `slice.ts`, `tests/logic.spec.ts`), leaving `src/index.ts` purely declarative.
   - Inject I/O behind an interface (`SpillIO` with `NodeFsSpillIO` / `InMemorySpillIO`), fail open on I/O errors, and guard against self-triggering loops (e.g., exempting `read` / `memory_get`).
3. **Coordinate Cross-Slice Hook Ordering:**
   - Think through the exact hook pipeline order. For `tool_result_persist`: `payloadSpill` → `toolHygiene` (with `skipTruncation` when already spilled) → `turnEnergy` (so offloaded payloads don't incur inline bloat drain).
4. **Structured Metadata Over Destructive Regex Parsing:**
   - Tag ephemeral runtime notices structurally (`ephemeral: true` on appended content blocks) and keep any fallback regex in `shared/regex-library.ts` strictly bounded and non-greedy.
5. **Sound Ledger Algebra:**
   - Distinguish cumulative totals (`zeroDeltaPolls`) from consecutive streaks (`zeroDeltaPollStreak`), reset streaks on productive progress, and bound multipliers.
6. **Run the Full Local Gate Before Opening a PR:**
   - Always verify `npm run typecheck`, `npm run validate:foundry`, `npm run build:plugins`, and `npx vitest run --config vitest.config.ci.ts` locally — and verify BDD tests exercise real plugin wiring with exact 1:1 `it("Scenario: ...")` traceability.
