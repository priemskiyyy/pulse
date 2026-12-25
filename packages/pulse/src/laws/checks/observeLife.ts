import { runHistory } from "src/laws/runHistory";
import type { History } from "src/laws/types/History";

/** Runs one history in the real Pulse, and hands everything it told to the check. */
export const observeLife = (
  history: History,
  observe: (checkpoint: string, value: unknown) => void,
) => {
  const { told, state, probed, observed, released } = runHistory(history);

  for (const entry of told) {
    observe("told", entry);
  }

  observe("state", state);
  observe("adapter", { probed, observed, released });
};
