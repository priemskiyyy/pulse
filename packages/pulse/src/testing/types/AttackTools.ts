import type { TestClock } from "src/testing/types/TestClock";
import type { LifecycleAdapter } from "src/types/LifecycleAdapter";
import type { Pulse } from "src/utils/Pulse";

/**
 * What an attacked app is built with. Everything is new in each story.
 *
 * @example
 * ```ts
 * const create = ({ pulse, answer }: AttackTools) =>
 *   createInbox({ pulse, load: () => answer().then(() => ["a message"]) });
 * ```
 */
export type AttackTools = {
  /** Starts before the app in some stories, and after it in others. */
  pulse: Pulse;
  /** The adapter that `pulse` observes, for an app that makes a Pulse of its own. */
  adapter: LifecycleAdapter;
  /** The clock of `pulse`. It goes on, and it is also set back. */
  clock: TestClock;
  /** The slow part of a fake request. The attack decides when it ends, in which order, and whether it fails. */
  answer: () => Promise<void>;
};
