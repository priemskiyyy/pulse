import type { Action } from "src/laws/types/Action";

/** One life of a Pulse, as plain data: what is done from outside, and what is done from inside its own calls. */
export type History = {
  /** Done inside `adapter.available()`, before it answers. */
  probe: { actions: Action[]; answer: boolean | "throws" };
  /** Done inside `adapter.observe()`, before it answers its cleanup. */
  setup: { actions: Action[]; answer: "cleanup" | "throws" };
  steps: Action[];
  /** Done inside the callback that is the `at`-th one Pulse calls, counted from zero. */
  reactions: { at: number; action: Action }[];
};
