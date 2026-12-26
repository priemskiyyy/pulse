import { createMockAdapter } from "src/testing/createMockAdapter";
import type { MockLifecycleAdapter } from "src/testing/types/MockLifecycleAdapter";
import type { LifecycleObserver } from "src/types/LifecycleObserver";
import type { LifecycleState } from "src/types/LifecycleState";
import { expect, test, vi } from "vitest";

const FOREGROUND: LifecycleState = {
  phase: "foreground",
  interaction: "available",
};

const BACKGROUND: LifecycleState = {
  phase: "background",
  interaction: "unavailable",
};

const createObserver = () => {
  const next = vi.fn<(state: LifecycleState) => void>();
  const error = vi.fn<(error: unknown) => void>();
  const observer: LifecycleObserver = { next, error };

  return { observer, next, error };
};

test("each observation reports the unknown baseline by default, duplicates included", () => {
  const mock = createMockAdapter();
  const { observer, next } = createObserver();

  mock.adapter.observe(observer);
  mock.emit({ phase: "unknown", interaction: "unknown" });

  expect(next.mock.calls).toEqual([
    [{ phase: "unknown", interaction: "unknown" }],
    [{ phase: "unknown", interaction: "unknown" }],
  ]);
});

test("observations have independent cleanups and counts, and cleanup is idempotent", () => {
  const mock = createMockAdapter({ initial: FOREGROUND });
  const first = createObserver();
  const second = createObserver();
  const stopFirst = mock.adapter.observe(first.observer);

  mock.adapter.observe(second.observer);
  stopFirst();
  expect(mock.stats().observationsClosed).toBe(1);
  stopFirst();
  mock.emit(BACKGROUND);

  expect(first.next.mock.calls).toEqual([[FOREGROUND]]);
  expect(second.next.mock.calls).toEqual([[FOREGROUND], [BACKGROUND]]);
  expect(mock.stats()).toEqual({
    observationsStarted: 2,
    observationsClosed: 1,
    activeObservations: 1,
  });
  expect(Object.isFrozen(mock.stats())).toBe(true);
});

test("a deferred baseline waits for resolveInitial and never overwrites a newer emit", () => {
  const mock = createMockAdapter({ initial: FOREGROUND, deferInitial: true });
  const early = createObserver();
  const late = createObserver();

  mock.adapter.observe(early.observer);
  expect(early.next).not.toHaveBeenCalled();
  mock.emit(BACKGROUND);
  mock.adapter.observe(late.observer);
  mock.resolveInitial();
  mock.resolveInitial();

  expect(early.next.mock.calls).toEqual([[BACKGROUND]]);
  expect(late.next.mock.calls).toEqual([[BACKGROUND]]);
});

test("a reentrant resolveInitial during an emit cannot publish a stale baseline", () => {
  const mock = createMockAdapter({ initial: FOREGROUND, deferInitial: true });
  const second = createObserver();

  mock.adapter.observe({ next: () => mock.resolveInitial(), error: () => {} });
  mock.adapter.observe(second.observer);
  mock.emit(BACKGROUND);

  expect(second.next.mock.calls).toEqual([[BACKGROUND]]);
});

/** Observes, and does `act` once, from inside the callback that hears `cue`. */
const reenter = (
  { adapter }: MockLifecycleAdapter,
  cue: LifecycleState,
  act: () => void,
) => {
  let hasActed = false;

  adapter.observe({
    next: (state) => {
      if (hasActed || state !== cue) {
        return;
      }

      hasActed = true;
      act();
    },
    error: () => {},
  });
};

test("an emit from inside a callback comes after the one before it, for every observation", () => {
  const mock = createMockAdapter({ initial: FOREGROUND });
  const second = createObserver();
  let heardInside = 0;

  reenter(mock, BACKGROUND, () => {
    mock.emit(FOREGROUND);
    heardInside = second.next.mock.calls.length;
  });
  mock.adapter.observe(second.observer);
  mock.emit(BACKGROUND);

  expect(second.next.mock.calls).toEqual([
    [FOREGROUND],
    [BACKGROUND],
    [FOREGROUND],
  ]);
  expect(heardInside).toBe(3);
});

test("an error from inside a callback comes after the state before it", () => {
  const mock = createMockAdapter({ initial: FOREGROUND });
  const heard: string[] = [];

  reenter(mock, BACKGROUND, () => mock.error("lost"));
  mock.adapter.observe({
    next: ({ phase }) => heard.push(phase),
    error: () => heard.push("lost"),
  });
  mock.emit(BACKGROUND);

  expect(heard).toEqual(["foreground", "background", "lost"]);
});

test("an emit from inside a late baseline comes after that baseline, for every observation", () => {
  const mock = createMockAdapter({ initial: FOREGROUND, deferInitial: true });
  const second = createObserver();

  reenter(mock, FOREGROUND, () => mock.emit(BACKGROUND));
  mock.adapter.observe(second.observer);
  mock.resolveInitial();

  expect(second.next.mock.calls).toEqual([[FOREGROUND], [BACKGROUND]]);
});

test("an observer that throws leaves nothing behind for the next emit", () => {
  const mock = createMockAdapter({ initial: FOREGROUND });
  const second = createObserver();

  reenter(mock, BACKGROUND, () => {
    throw new Error("broken");
  });
  mock.adapter.observe(second.observer);

  expect(() => mock.emit(BACKGROUND)).toThrow("broken");
  mock.emit(FOREGROUND);

  expect(second.next.mock.calls).toEqual([[FOREGROUND], [FOREGROUND]]);
});

test("errors reach every open observation and change nothing", () => {
  const mock = createMockAdapter();
  const { observer, error, next } = createObserver();
  const failure = new Error("source failed");

  mock.adapter.observe(observer);
  mock.error(failure);

  expect(error.mock.calls).toEqual([[failure]]);
  expect(next).toHaveBeenCalledTimes(1);
});

test("a closed observation hears nothing, except through the unsafe controls", () => {
  const mock = createMockAdapter();
  const { observer, next, error } = createObserver();
  const failure = new Error("late");

  expect(() => mock.unsafe.emitAfterCleanup(FOREGROUND)).toThrow(
    "The mock adapter has not been observed yet.",
  );

  mock.adapter.observe(observer)();
  mock.emit(FOREGROUND);
  mock.error(failure);
  expect(next).toHaveBeenCalledTimes(1);
  expect(error).not.toHaveBeenCalled();

  mock.unsafe.emitAfterCleanup(BACKGROUND);
  mock.unsafe.errorAfterCleanup(failure);
  expect(next).toHaveBeenLastCalledWith(BACKGROUND);
  expect(error.mock.calls).toEqual([[failure]]);
});

test.each<[string, (mock: MockLifecycleAdapter) => void]>([
  ["emit()", ({ emit }) => emit(BACKGROUND)],
  ["error()", ({ error }) => error(new Error("source failed"))],
  ["resolveInitial()", ({ resolveInitial }) => resolveInitial()],
])(
  "an observation that another one closes during %s hears nothing",
  (_name, happen) => {
    const mock = createMockAdapter({ deferInitial: true });
    const second = createObserver();

    let close = () => {};

    mock.adapter.observe({ next: () => close(), error: () => close() });
    close = mock.adapter.observe(second.observer);
    happen(mock);

    expect(mock.stats().observationsClosed).toBe(1);
    expect(second.next).not.toHaveBeenCalled();
    expect(second.error).not.toHaveBeenCalled();
  },
);
