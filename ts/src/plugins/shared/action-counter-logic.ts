/**
 * Pure Turn Action Counter Algebra — immutable per-turn action counts,
 * streaks, and density/cadence queries.
 *
 * @invariants
 * - Pure deterministic value algebra: zero I/O, zero clocks, zero regexes (A1, A2, A6).
 * - Single authoritative owner of totalActions, delegationActions, pipelineActions,
 *   serialExecStreak, zeroDeltaPolls (cumulative), and zeroDeltaPollStreak (consecutive).
 *
 * @dft
 * - Tested directly via ts/tests/efficiency/action-counter.spec.ts.
 */

export type ActionEconomicKind =
  | "delegation"
  | "pipeline"
  | "in_lane_sleep"
  | "serial_exec"
  | "zero_delta_poll"
  | "duplicate_args"
  | "poll"
  | "targeted_read"
  | "cached_read"
  | "standard";

export interface TurnActionCounters {
  readonly totalActions: number;
  readonly delegationActions: number;
  readonly pipelineActions: number;
  readonly serialExecStreak: number;
  readonly zeroDeltaPolls: number;
  readonly zeroDeltaPollStreak: number;
}

export function createTurnActionCounters(): TurnActionCounters {
  return {
    totalActions: 0,
    delegationActions: 0,
    pipelineActions: 0,
    serialExecStreak: 0,
    zeroDeltaPolls: 0,
    zeroDeltaPollStreak: 0,
  };
}

/**
 * Pure transition recording a classified tool action into per-turn counters.
 * - Delegation and pipeline actions reset `serialExecStreak` to 0.
 * - Any non-zero-delta action resets `zeroDeltaPollStreak` to 0.
 */
export function recordTurnAction(
  counters: TurnActionCounters,
  kind: ActionEconomicKind,
): TurnActionCounters {
  const nextTotal = counters.totalActions + 1;

  if (kind === "zero_delta_poll") {
    return {
      ...counters,
      totalActions: nextTotal,
      zeroDeltaPolls: counters.zeroDeltaPolls + 1,
      zeroDeltaPollStreak: counters.zeroDeltaPollStreak + 1,
    };
  }

  if (kind === "delegation") {
    return {
      ...counters,
      totalActions: nextTotal,
      delegationActions: counters.delegationActions + 1,
      serialExecStreak: 0,
      zeroDeltaPollStreak: 0,
    };
  }

  if (kind === "pipeline") {
    return {
      ...counters,
      totalActions: nextTotal,
      pipelineActions: counters.pipelineActions + 1,
      serialExecStreak: 0,
      zeroDeltaPollStreak: 0,
    };
  }

  if (kind === "serial_exec" || kind === "in_lane_sleep") {
    return {
      ...counters,
      totalActions: nextTotal,
      serialExecStreak: counters.serialExecStreak + 1,
      zeroDeltaPollStreak: 0,
    };
  }

  return {
    ...counters,
    totalActions: nextTotal,
    zeroDeltaPollStreak: 0,
  };
}

/** Number of unbatched serial exec calls beyond the configured threshold. */
export function serialExecOverflow(
  counters: TurnActionCounters,
  threshold: number,
): number {
  return Math.max(0, counters.serialExecStreak - threshold);
}

/**
 * Bounded exponential multiplier for consecutive zero-delta polls:
 * 1st -> 1x, 2nd -> 2x, 3rd -> 4x, capped at `maxMultiplier` (default 8x).
 * Resets to 1x as soon as a productive non-zero-delta action occurs.
 */
export function zeroDeltaStreakMultiplier(
  counters: TurnActionCounters,
  maxMultiplier = 8,
): number {
  const streak = Math.max(1, counters.zeroDeltaPollStreak);
  return Math.min(maxMultiplier, Math.pow(2, streak - 1));
}

/** True when total turn actions meet or exceed the high-density threshold. */
export function exceedsActionDensity(
  counters: TurnActionCounters,
  maxActions: number,
): boolean {
  return counters.totalActions >= maxActions;
}

/** Actions elapsed since a prior action count, or null if never emitted. */
export function actionsSince(
  counters: TurnActionCounters,
  priorTotalActions: number | null,
): number | null {
  if (priorTotalActions === null) return null;
  return counters.totalActions - priorTotalActions;
}
