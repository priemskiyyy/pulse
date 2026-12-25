import type { ObserveAction } from "src/laws/types/Action";
import type { Failure } from "src/laws/types/Failure";
import type { Past } from "src/laws/types/Past";
import type { LifecycleEvents } from "src/types/LifecycleEvents";
import type { LifecycleState } from "src/types/LifecycleState";

const UNKNOWN: LifecycleState = { phase: "unknown", interaction: "unknown" };

export const NOTHING_SAID: Past = {
  state: UNKNOWN,
  sequence: 0,
  lastTime: null,
  leftAt: null,
};

const readTime = (clock: ObserveAction["clock"]) =>
  typeof clock === "number" && Number.isFinite(clock) ? clock : null;

const readTransition = (
  from: LifecycleState,
  to: LifecycleState,
): keyof LifecycleEvents | null => {
  if (from.phase === "foreground" && to.phase === "background") {
    return "background";
  }

  if (from.phase === "background" && to.phase === "foreground") {
    return "foreground";
  }

  return null;
};

/** What one more observation makes of the past, by the table and the list in docs/states-and-transitions.md. */
export const foldObservation = (
  past: Past,
  { phase, interaction, clock }: ObserveAction,
) => {
  const from = past.state;
  const isValid = phase !== "background" || interaction === "unavailable";
  const to = isValid ? { phase, interaction } : UNKNOWN;

  const isChange =
    from.phase !== to.phase || from.interaction !== to.interaction;

  const transition = readTransition(from, to);
  const time = readTime(clock);
  const lastTime = past.lastTime ?? Number.NEGATIVE_INFINITY;
  const hasTime = time !== null && time >= lastTime;
  // Each sample counts, also the one of a repeat: a bad one ends what is known about the absence.
  const leftAt = hasTime ? past.leftAt : null;
  const failures: Failure[] = [];

  if (time === null) {
    failures.push({ origin: "clock", reason: "INVALID_CLOCK" });
  }

  if (!isValid) {
    failures.push({ origin: "observation", reason: "INVALID_OBSERVATION" });
  }

  if (time !== null && !hasTime) {
    failures.push({ origin: "clock", reason: "INVALID_CLOCK" });
  }

  const getLeftAt = () => {
    if (!isChange) {
      return leftAt;
    }

    return transition === "background" && hasTime ? time : null;
  };

  return {
    past: {
      state: to,
      sequence: past.sequence + (isChange ? 1 : 0),
      lastTime: time ?? past.lastTime,
      leftAt: getLeftAt(),
    },
    from,
    isChange,
    transition,
    observedAt: time,
    observedAway:
      transition === "foreground" && time !== null && leftAt !== null
        ? time - leftAt
        : null,
    failures,
  };
};
