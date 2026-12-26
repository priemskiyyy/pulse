import type { LifecycleState } from "src/types/LifecycleState";

/** How a story begins: what the host says first, and whether the app is there before Pulse starts. */
export type AttackBeginning = {
  state: LifecycleState;
  isAppFirst: boolean;
};
