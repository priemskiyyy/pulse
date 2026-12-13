---
name: test-lifecycle
description: "Use when testing application code that reacts to Pulse lifecycle state or transitions (@priemskiyyy/pulse/testing): createMockAdapter with initial, deferInitial, emit, error, resolveInitial and stats, createTestClock with advance and set for observedAway, asserting snapshots and events without timers, fake timers or real visibility changes, checking that code unsubscribes and never starts or disposes the Pulse, and the unsafe late-callback helpers. Not for proving a custom adapter (write-adapter)."
metadata:
  purpose: "Teach tests that drive a real Pulse over the scriptable mock adapter and a manual clock: no faked document visibility, no sleeping, no fake timers, one Pulse per test, and assertions on what the code under test subscribed to and cleaned up."
  type: core
  library: "@priemskiyyy/pulse"
  library_version: "0.1.0"
sources:
  - src/testing/createMockAdapter.ts
  - src/testing/createTestClock.ts
  - src/testing/types/MockLifecycleAdapter.ts
  - src/testing/types/TestClock.ts
  - priemskiyyy/pulse:docs/testing.md
requires:
  - pulse-runtime
---

# Testing lifecycle code

This skill builds on pulse-runtime; read it first for snapshots, transitions and ownership. `@priemskiyyy/pulse/testing` gives a scriptable mock adapter and a manual clock for a real `Pulse`. It imports no test runner and registers no test; the examples use Vitest.

## Setup

```ts
import { Pulse } from "@priemskiyyy/pulse";
import { createMockAdapter, createTestClock } from "@priemskiyyy/pulse/testing";
import { expect, test } from "vitest";

test("reports the time away", () => {
  const mock = createMockAdapter({
    initial: { phase: "foreground", interaction: "available" },
  });
  const clock = createTestClock(1_000);
  const pulse = new Pulse({ adapter: mock.adapter, now: clock.now });
  const away: Array<number | null> = [];

  pulse.on("foreground", (event) => away.push(event.observedAway));
  pulse.start();

  clock.advance(1_000);
  mock.emit({ phase: "background", interaction: "unavailable" });
  clock.advance(4_500);
  mock.emit({ phase: "foreground", interaction: "available" });

  expect(away).toEqual([4_500]);

  pulse.dispose();
  expect(mock.stats().activeObservations).toBe(0);
});
```

Create the mock, the clock and the Pulse inside each test. `start()` reports the mock's `initial` snapshot (unknown on both axes by default) as the baseline, which is never an event; start in foreground before scripting a departure.

## Core Patterns

### Test a service through the source it accepts

```ts
// src/pauseOnBackground.ts
import type { LifecycleSource } from "@priemskiyyy/pulse";

export const pauseOnBackground = (source: LifecycleSource, pause: () => void) =>
  source.state.subscribe(() => {
    if (source.state.get().phase === "background") {
      pause();
    }
  });
```

```ts
import { Pulse } from "@priemskiyyy/pulse";
import { createMockAdapter } from "@priemskiyyy/pulse/testing";
import { expect, test, vi } from "vitest";

import { pauseOnBackground } from "src/pauseOnBackground";

test("pauses on background and stops listening when stopped", () => {
  const mock = createMockAdapter({
    initial: { phase: "foreground", interaction: "available" },
  });
  const pulse = new Pulse({ adapter: mock.adapter });
  const pause = vi.fn();

  pulse.start();

  const stop = pauseOnBackground(pulse, pause);

  mock.emit({ phase: "background", interaction: "unavailable" });
  expect(pause).toHaveBeenCalledTimes(1);

  stop();
  mock.emit({ phase: "foreground", interaction: "available" });
  mock.emit({ phase: "background", interaction: "unavailable" });
  expect(pause).toHaveBeenCalledTimes(1);
  expect(mock.stats().activeObservations).toBe(1);

  pulse.dispose();
});
```

Code that takes a `LifecycleSource` or a `Pulse` as an argument is tested with its own Pulse; code that imports a module-level singleton is not. The last assertion proves the service stopped only its own subscription and left the observation running. To prove a service never starts the Pulse, hand it an unstarted one and assert `mock.stats().observationsStarted` stays `0`.

### Script the source

| Member                                                | What it does                                                                           |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `adapter`                                             | The `LifecycleAdapter` to pass to `new Pulse`                                          |
| `emit(state)`                                         | Sets the source snapshot and reports it to every open observation, duplicates included |
| `error(error)`                                        | Reports an error to every open observation; the state does not change                  |
| `resolveInitial()`                                    | With `deferInitial: true`, reports each held baseline that no later `emit` replaced    |
| `stats()`                                             | `{ observationsStarted, observationsClosed, activeObservations }`, a frozen copy       |
| `unsafe.emitAfterCleanup`, `unsafe.errorAfterCleanup` | Call the latest observation after its cleanup, for hostile tests                       |

`emit` before `start()` changes the snapshot that `start()` will report as its baseline. A duplicate `emit` reaches Pulse, which commits nothing: no notification, no new sequence.

### Test a baseline that arrives late

```ts
import { Pulse, UNKNOWN_LIFECYCLE_STATE } from "@priemskiyyy/pulse";
import { createMockAdapter } from "@priemskiyyy/pulse/testing";
import { expect, test } from "vitest";

test("renders unknown until the host answers", () => {
  const mock = createMockAdapter({
    initial: { phase: "background", interaction: "unavailable" },
    deferInitial: true,
  });
  const pulse = new Pulse({ adapter: mock.adapter });

  pulse.start();
  expect(pulse.state.get()).toBe(UNKNOWN_LIFECYCLE_STATE);

  mock.resolveInitial();
  expect(pulse.state.get().phase).toBe("background");

  pulse.dispose();
});
```

### Test errors through `onError`

```ts
import { Pulse } from "@priemskiyyy/pulse";
import type { PulseErrorOrigin } from "@priemskiyyy/pulse";
import { createMockAdapter } from "@priemskiyyy/pulse/testing";
import { expect, test } from "vitest";

test("an adapter error is reported and changes no state", () => {
  const mock = createMockAdapter({
    initial: { phase: "foreground", interaction: "available" },
  });
  const origins: PulseErrorOrigin[] = [];
  const pulse = new Pulse({
    adapter: mock.adapter,
    onError: (_error, context) => origins.push(context.origin),
  });

  pulse.start();
  mock.error(new Error("The host lost its signal."));

  expect(origins).toEqual(["adapter"]);
  expect(pulse.state.get().phase).toBe("foreground");

  pulse.dispose();
});
```

Pass `onError` in tests: without it, Pulse writes reported errors to `console.error` and the test still passes. A listener that throws is reported with the origin `state-listener` or `transition-listener`.

### Move the clock

`createTestClock(initial = 0)` answers `{ now, advance, set }` and creates no timer. `advance(ms)` moves forward only; `set(epochMs)` can move backwards to test a rollback, which Pulse reports as `INVALID_CLOCK` and answers with `observedAway: null`. Both throw a `RangeError` for a non-finite number and leave the clock unchanged. To test a throwing or NaN clock, pass your own `now` to `Pulse`.

## Common Mistakes

### HIGH: Faking document visibility to test application code

Wrong:

```ts
import { expect, test, vi } from "vitest";

import { pauseOnBackground } from "src/pauseOnBackground";
import { pulse } from "src/lifecycle";

test("pauses on background", () => {
  const pause = vi.fn();

  pulse.start();
  pauseOnBackground(pulse, pause);
  Object.defineProperty(document, "visibilityState", { value: "hidden" });
  document.dispatchEvent(new Event("visibilitychange"));

  expect(pause).toHaveBeenCalled();
});
```

This tests the browser adapter through jsdom, shares the module-level Pulse across tests, and leaves it started. Drive a per-test Pulse with `createMockAdapter` instead, as above; the adapters have their own tests. Source: docs/testing.md.

### HIGH: Sleeping or using fake timers for the away time

Pulse schedules nothing: `observedAway` is the difference between two clock samples taken when each observation arrived. `vi.useFakeTimers()` or a real wait does not move it unless the clock reads that time; pass `now: clock.now` and move the clock with `advance`. Source: src/testing/createTestClock.ts.

### HIGH: Expecting the baseline to be an event

Wrong:

```ts
import { Pulse } from "@priemskiyyy/pulse";
import { createMockAdapter } from "@priemskiyyy/pulse/testing";
import { expect, test } from "vitest";

test("hears background", () => {
  const mock = createMockAdapter({
    initial: { phase: "background", interaction: "unavailable" },
  });
  const pulse = new Pulse({ adapter: mock.adapter });
  const events: string[] = [];

  pulse.on("background", (event) => events.push(event.type));
  pulse.start();

  expect(events).toEqual(["background"]);
});
```

The first known state is a baseline, so this test fails: `events` is empty. Start in foreground, then `emit` background. Source: docs/states-and-transitions.md#what-counts-as-a-transition.

### MEDIUM: One Pulse shared across tests

A Pulse cannot restart after `dispose()`, and a started one carries its snapshot and listeners into the next test. Create the mock and the Pulse in each test, or in a factory the test calls, and dispose at the end. Source: docs/getting-started.md#ownership.

### MEDIUM: Using the `unsafe` helpers in ordinary tests

`unsafe.emitAfterCleanup` and `unsafe.errorAfterCleanup` call an observation after its cleanup on purpose, to prove that Pulse ignores late callbacks. They model a broken adapter; script the source with `emit` and `error`. Source: src/testing/types/MockLifecycleAdapter.ts.

## Completion

- Each test creates its own mock adapter, clock and Pulse, and disposes the Pulse.
- Transitions are scripted from a known baseline with `emit`; away times come from `advance`.
- Tests assert cleanup through `mock.stats()` or by emitting after the code under test stopped.
- No test dispatches `visibilitychange`, stubs `AppState` or waits on a timer to exercise application code.
