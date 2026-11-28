Feature: Empirical Bloat Mitigation & Laissez-Faire OWA Pragmatic Offloading
  As an OpenClaw lane supervisor
  I want pragmatic 4KB tool-cruft spill offloading, positive async sleep incentives, bounded consecutive poll drain, ephemeral advisory notices, and non-blocking high-density offload bridges
  So that transcripts stay compact and agents are steered by positive incentives without hard blocks or deadlocks

  Scenario: Tool result exceeding 4KB spills to disk with 25-head / 10-tail preview card
    Given an oc-lane-supervisor engine with injectable SpillIO
    When tool_result_persist processes an 8KB exec tool output
    Then the full output is written to "/tmp/openclaw-spill/<session>/exec-1.log"
    And the in-lane tool result is replaced with a 25-head / 10-tail preview and pointer card
    And read tool results remain exempt to prevent spill-read loops

  Scenario: In-lane sleep command is steered via positive offload incentives without hard blocking
    Given an interactive topic session
    When an agent calls "exec" with command "sleep 10 && curl http://localhost:8080"
    Then before_tool_call does not block the execution
    And tool_result_persist applies sleep friction and emits a positive task_dispatch offload invitation

  Scenario: Consecutive zero-delta polls incur bounded compounded energy drain and reset on productive work
    Given a session with standard turn energy of 1000E
    When the agent issues 3 consecutive zero-delta poll calls
    Then each consecutive poll doubles the penalty drain (100E, 200E, 400E)
    And a subsequent productive action resets the consecutive poll streak

  Scenario: Ephemeral advisories are visible in transient tool results and stripped cleanly before transcript persistence
    Given an active agent turn with a decorated toolResult containing an ephemeral energy bridge
    When before_message_write persists the message
    Then the ephemeral energy and density advisory banner is stripped
    And legitimate tool output text is preserved intact

  Scenario: High turn density at 25+ actions emits positive offload invitation without hard blocking
    Given an agent turn that has reached 25 tool actions
    When the agent attempts a 26th tool call
    Then before_tool_call does not block execution (Strict OWA Non-Gating)
    And tool_result_persist emits a positive synthesis and sessions_spawn offload invitation
