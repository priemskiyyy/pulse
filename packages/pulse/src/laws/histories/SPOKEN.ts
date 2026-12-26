import type { ObserveAction } from "src/laws/types/Action";

/** What the source says from inside a clock that speaks. */
export const SPOKEN: ObserveAction = {
  kind: "observe",
  phase: "foreground",
  interaction: "available",
  clock: 1,
};
