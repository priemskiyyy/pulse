import type { LifecycleEvents } from "src/types/LifecycleEvents";
import type { LifecycleState } from "src/types/LifecycleState";

/** Which of the two Pulses that share a host. */
export type Who = "first" | "second";

export type Transition = keyof LifecycleEvents;

/** The callbacks of a Pulse from which something can be done. */
export type Moment = Transition | "state" | "diagnostic";

/** What an application does to one of them. A new Pulse takes the place of an ended one. */
export type Move = { op: "start" | "dispose" | "renew"; who: Who };

/** An event of the host. */
export type HostEvent<TEvent> = { op: "host"; event: TEvent };

/** Something that is done once, from inside the next callback of its kind. */
export type Ambush<TInside> = {
  op: "arm";
  who: Who;
  at: Moment;
  then: TInside;
};

/** What one of the two says while nothing is happening. */
export type Seat = LifecycleState & {
  who: Who;
  life: "new" | "running" | "over";
  /** Which Pulse in this place it is, and when it started to observe. */
  round: number;
  startedAt: number;
  lastEvent: Transition | null;
  /** What it said when it ended, and null before that. */
  lastState: LifecycleState | null;
};
