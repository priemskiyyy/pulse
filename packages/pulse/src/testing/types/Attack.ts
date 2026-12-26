import type { AttackTools } from "src/testing/types/AttackTools";

/**
 * What is attacked: `create` builds the app, and `check` has to hold at the end
 * of every story.
 *
 * @example
 * ```ts
 * const plan: Attack<Socket> = {
 *   create: ({ pulse }) => createSocket(pulse),
 *   check: ({ app, pulse }) =>
 *     expect(app.isOpen).toBe(pulse.state.get().phase === "foreground"),
 * };
 * ```
 */
export type Attack<App> = {
  create: (tools: AttackTools) => App | Promise<App>;
  /** Throws, or answers false, when something is wrong. By then every request has its answer. */
  check: (tools: AttackTools & { app: App }) => unknown;
  /** How much may happen in one story, 4 by default. One more takes about eight times as long. */
  steps?: number;
  /** How many milliseconds go by when time does, 60,000 by default. Take the threshold of your app. */
  wait?: number;
  /** Lets the app finish what it has begun. By default that is a long chain of promises, and no timer. */
  settle?: () => unknown;
};
