import type { Action, ObserveAction } from "src/laws/types/Action";
import type { History } from "src/laws/types/History";

export const say = (
  phase: ObserveAction["phase"],
  {
    interaction = "unavailable",
    clock = 0,
  }: Partial<Pick<ObserveAction, "interaction" | "clock">> = {},
): ObserveAction => ({ kind: "observe", phase, interaction, clock });

/** Two state listeners, so that one of them can always be the later one, and one for each transition. */
export const LISTENERS: Action[] = [
  { kind: "join", group: "state" },
  { kind: "join", group: "state" },
  { kind: "join", group: "background" },
  { kind: "join", group: "foreground" },
];

/** With these four listeners, callback 0 is `started`. Then follow 1 and 2 (state) and 3 (commit), 4 and 5 (state), 6 (background) and 7 (commit), 8 and 9 (state), 10 (foreground) and 11 (commit), and 12 (error). */
export const STORY: Action[] = [
  say("foreground"),
  say("background"),
  say("foreground"),
  { kind: "report" },
];

/** A callback of each kind in that story. */
export const MOMENTS = [
  { at: 1, who: "state" },
  { at: 6, who: "background" },
  { at: 10, who: "foreground" },
  { at: 12, who: "error" },
  { at: 3, who: "diagnostic" },
];

export const createLife = ({
  steps = [],
  ...rest
}: Partial<History>): History => ({
  probe: { actions: [], answer: true },
  setup: { actions: [], answer: "cleanup" },
  reactions: [],
  ...rest,
  steps: [...LISTENERS, { kind: "start" }, ...steps],
});
