import type { Action } from "src/laws/types/Action";
import type { History } from "src/laws/types/History";

/** Two state listeners, so that one of them can always be the later one, and one for each transition. */
export const LISTENERS: Action[] = [
  { kind: "join", group: "state" },
  { kind: "join", group: "state" },
  { kind: "join", group: "background" },
  { kind: "join", group: "foreground" },
];

/** An ordinary life with the four listeners and a start, and whatever is given on top of it. */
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
