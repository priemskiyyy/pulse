import type { MockLifecycleAdapter } from "src/testing/types/MockLifecycleAdapter";
import type { TestClock } from "src/testing/types/TestClock";
import type { LifecycleState } from "src/types/LifecycleState";

/** Everything that a step can touch. */
export type AttackWorld = {
  mock: MockLifecycleAdapter;
  clock: TestClock;
  /** What the host has said last. */
  said: LifecycleState;
  /** The requests of the app that have no answer yet, the oldest first. */
  waiting: { arrive: () => void; fail: () => void }[];
};
