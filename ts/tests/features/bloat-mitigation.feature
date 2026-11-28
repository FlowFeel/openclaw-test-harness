Feature: Empirical Bloat Mitigation & Forensic Telemetry Safeguards
  As an OpenClaw session supervisor
  I want dynamic stdout spill buffers, in-lane sleep fast-rejection, escalating poll drain, ephemeral advisories, and a hard 25-action turn ceiling
  So that transcripts avoid multi-megabyte bloat, runaway sleep chains, and redundant warning spam

  Scenario: Tool result exceeding 4KB spills to disk with 25-head / 10-tail preview card
    Given a tool execution returning 8KB of output
    When tool_result_persist processes the output
    Then the full output is written to "/tmp/openclaw-spill/<session>/<tool>-<id>.log"
    And the in-lane tool result message is truncated to the first 25 and last 10 lines
    And an explicit spill pointer card is attached

  Scenario: In-lane sleep command is fast-rejected in interactive lanes
    Given an interactive topic session
    When an agent calls "exec" with command "sleep 10 && curl http://localhost:8080"
    Then before_tool_call rejects the execution with "in_lane_sleep_forbidden"
    And suggests dispatching via task_dispatch, durable_spawn, or process yieldMs

  Scenario: Consecutive zero-delta polls incur escalating compounded energy drain
    Given a session with standard turn energy of 1000E
    When the agent issues 3 consecutive zero-delta poll calls
    Then each consecutive poll doubles the penalty drain (100E * 2^n)
    And the turn energy exhausts rapidly within 3 polls

  Scenario: Ephemeral advisories are visible in prompt envelope but omitted from persistent transcript
    Given an active agent turn with low energy or high density
    When the prompt envelope is assembled for the LLM
    Then the energy and density advisory banner is present in the prompt
    And when the tool result is persisted to the session transcript
    Then the warning banner is stripped from the persistent message body

  Scenario: Turn action ceiling enforces hard soft landing at 25 actions
    Given an agent turn that has reached 25 tool actions
    When the agent attempts a 26th tool call
    Then before_tool_call blocks the tool execution with "action_ceiling_reached"
    And instructs the agent to synthesize current findings and delegate remaining work
