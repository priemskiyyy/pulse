import type { LifecycleState } from "src/types/LifecycleState";

/** All that has to be remembered of what the source said so far. */
export type Past = {
  state: LifecycleState;
  sequence: number;
  lastTime: number | null;
  /** The time of a departure that was seen, for as long as it can be trusted. */
  leftAt: number | null;
};
