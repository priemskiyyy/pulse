import type { MockAdapterStats } from "src/testing/types/MockAdapterStats";
import type { LifecycleAdapter } from "src/types/LifecycleAdapter";
import type { LifecycleState } from "src/types/LifecycleState";

/**
 * A scriptable lifecycle source and the adapter over it. `emit` and `error`
 * reach every open observation, duplicates included; `unsafe` reaches a
 * closed one on purpose, for hostile tests.
 *
 * @example
 * ```ts
 * const mock: MockLifecycleAdapter = createMockAdapter();
 *
 * mock.emit({ phase: "background", interaction: "unavailable" });
 * ```
 */
export type MockLifecycleAdapter = {
  adapter: LifecycleAdapter;
  /** Sets the source snapshot and reports it to every open observation. From inside a callback, it comes after what is still being reported. */
  emit: (state: LifecycleState) => void;
  /** Reports an error to every open observation, without changing the snapshot. */
  error: (error: unknown) => void;
  /** Reports each deferred baseline that no later `emit` has superseded. */
  resolveInitial: () => void;
  stats: () => MockAdapterStats;
  /** Calls the latest observation's callbacks whether or not it was cleaned up, to test that the core drops late calls. */
  unsafe: {
    emitAfterCleanup: (state: LifecycleState) => void;
    errorAfterCleanup: (error: unknown) => void;
  };
};
