import type { InteractionState } from "src/types/InteractionState";
import type { LifecycleEvents } from "src/types/LifecycleEvents";
import type { LifecyclePhase } from "src/types/LifecyclePhase";

/** What the source says, with what the clock does when it is asked at that moment. One that speaks makes the source say something more before it answers. */
export type ObserveAction = {
  kind: "observe";
  phase: LifecyclePhase;
  interaction: InteractionState;
  clock: number | "throws" | "disposes" | "speaks";
};

/** One thing that a user, or the author of an adapter, can do at any moment. */
export type Action =
  | ObserveAction
  | { kind: "report" }
  | { kind: "join"; group: "state" | keyof LifecycleEvents }
  | { kind: "leave"; registration: number }
  | { kind: "throw" }
  | { kind: "start" }
  | { kind: "dispose" };
