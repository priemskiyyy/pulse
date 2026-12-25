import type { LifecycleState } from "src/types/LifecycleState";
import type { PulseDiagnostic } from "src/types/PulseDiagnostic";
import type { PulseErrorOrigin } from "src/types/PulseErrorOrigin";

/** One callback that Pulse made, or one answer that it gave, in the order it happened. */
export type Told =
  | { who: "state"; registration: number; reads: LifecycleState }
  | {
      who: "background";
      registration: number;
      reads: LifecycleState;
      sequence: number;
      from: LifecycleState;
      to: LifecycleState;
      observedAt: number | null;
    }
  | {
      who: "foreground";
      registration: number;
      reads: LifecycleState;
      sequence: number;
      from: LifecycleState;
      to: LifecycleState;
      observedAt: number | null;
      observedAway: number | null;
    }
  | {
      who: "error";
      reads: LifecycleState;
      origin: PulseErrorOrigin;
      reason: string;
      sequence: number;
    }
  | { who: "diagnostic"; reads: LifecycleState; diagnostic: PulseDiagnostic }
  /** What a callback still reads after it did something itself. */
  | { who: "after"; reads: LifecycleState }
  | { who: "refused"; what: "start" | "join"; reason: string };
