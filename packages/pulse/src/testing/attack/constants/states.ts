import type { LifecycleState } from "src/types/LifecycleState";
import { UNKNOWN_LIFECYCLE_STATE } from "src/utils/constants/states";

export const FOREGROUND: LifecycleState = Object.freeze({
  phase: "foreground",
  interaction: "available",
});

export const BACKGROUND: LifecycleState = Object.freeze({
  phase: "background",
  interaction: "unavailable",
});

/** Every state that a host can be in, the usual ones first. */
export const STATES: LifecycleState[] = [
  FOREGROUND,
  BACKGROUND,
  Object.freeze({ phase: "foreground", interaction: "unavailable" }),
  UNKNOWN_LIFECYCLE_STATE,
  Object.freeze({ phase: "foreground", interaction: "unknown" }),
  Object.freeze({ phase: "unknown", interaction: "available" }),
  Object.freeze({ phase: "unknown", interaction: "unavailable" }),
];
