import type { Told } from "src/laws/types/Told";
import type { LifecycleState } from "src/types/LifecycleState";

/** Everything that can be seen of one history from outside. */
export type Life = {
  told: Told[];
  /** What `state.get()` answers when all is over. */
  state: LifecycleState;
  /** How often the adapter was probed, observed and let go. */
  probed: number;
  observed: number;
  released: number;
};
