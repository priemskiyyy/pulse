import type { AdapterConformanceHarness } from "src/testing/types/AdapterConformanceHarness";
import type { LifecycleAdapter } from "src/types/LifecycleAdapter";
import type { LifecycleObserver } from "src/types/LifecycleObserver";
import type { LifecycleState } from "src/types/LifecycleState";

export const FOREGROUND: LifecycleState = {
  phase: "foreground",
  interaction: "available",
};

export const BACKGROUND: LifecycleState = {
  phase: "background",
  interaction: "unavailable",
};

export type Host = {
  listeners: Set<(state: LifecycleState) => void>;
  read: () => LifecycleState;
  set: (next: LifecycleState) => void;
};

/** A tiny host whose listeners the harness can count, for adapters under test. */
export const createHost = (): Host => {
  let state = FOREGROUND;
  const listeners: Host["listeners"] = new Set();

  return {
    listeners,
    read: () => state,
    set: (next) => {
      state = next;

      for (const listener of [...listeners]) {
        listener(next);
      }
    },
  };
};

export const createHostHarness = (
  createAdapter: (host: Host) => LifecycleAdapter,
  disposeHost: (host: Host) => void = () => {},
): AdapterConformanceHarness => {
  const host = createHost();

  return {
    adapter: createAdapter(host),
    foreground: () => host.set(FOREGROUND),
    background: () => host.set(BACKGROUND),
    // One macrotask, so every promise that the adapter waits for has settled.
    settle: () =>
      new Promise((resolve) => {
        setTimeout(resolve, 0);
      }),
    subscriptionCount: () => host.listeners.size,
    disposeHost: () => disposeHost(host),
  };
};

type Tell = (observer: LifecycleObserver, state: LifecycleState) => void;

/** An adapter that keeps the contract, as long as `tell` hands on what the host says. */
export const createHostAdapter = (
  host: Host,
  tell: Tell = (observer, state) => observer.next(state),
): LifecycleAdapter => ({
  name: "host",
  available: () => true,
  observe: (observer) => {
    let isClosed = false;

    const listener = (state: LifecycleState) => {
      if (!isClosed) {
        tell(observer, state);
      }
    };

    host.listeners.add(listener);
    observer.next(host.read());

    return () => {
      isClosed = true;
      host.listeners.delete(listener);
    };
  },
});
