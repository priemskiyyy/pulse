---
name: test-lifecycle
description: "Use when testing app code that follows the lifecycle with @priemskiyyy/pulse/testing: attacking it with every short story of a lifecycle, scripting foreground and background changes, testing how long the user was away, testing a late first state or an adapter error, and checking that the code unsubscribes and never starts or disposes the Pulse. Not for proving a custom adapter (write-adapter)."
metadata:
  purpose: "Teach tests that drive a real Pulse over the scriptable mock adapter and a manual clock: no faked document visibility, no sleeping, no fake timers, one Pulse per test, an attack for code that has to keep in step with the lifecycle, and assertions on what the code under test subscribed to and cleaned up."
  type: core
  library: "@priemskiyyy/pulse"
  library_version: "0.1.1"
sources:
  - src/testing/attack.ts
  - src/testing/createMockAdapter.ts
  - src/testing/createTestClock.ts
  - src/testing/types/Attack.ts
  - src/testing/types/AttackTools.ts
  - src/testing/types/MockLifecycleAdapter.ts
  - src/testing/types/TestClock.ts
  - priemskiyyy/pulse:docs/testing.md
requires:
  - pulse-runtime
---

# Testing lifecycle code

This skill builds on pulse-runtime; read it first for snapshots, transitions and ownership. `@priemskiyyy/pulse/testing` gives a scriptable mock adapter and a manual clock for a real `Pulse`. It imports no test runner and registers no test; the examples use Vitest.

## Rules

- Create the mock adapter, the clock and the Pulse inside each test, and dispose the Pulse at the end (see Setup).
- Pass the Pulse into the code under test instead of importing a module-level one (see Test a service through the source it accepts).
- Start from a known baseline and script transitions with `emit`; the baseline is never an event (see Setup).
- Move away times with `createTestClock`, never with sleeps or fake timers (see Move the clock).
- Pass `onError` and assert what it receives, instead of relying on the console (see Test errors through onError).
- Attack code that has to keep in step with the lifecycle, after its first ordinary test (see Attack the app with every short story).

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

- Create the mock, the clock and the Pulse inside each test.
- `start()` reports the mock's `initial` snapshot as the baseline, which is never an event. It is unknown on both axes by default.
- Start in foreground before scripting a departure.

## Core Patterns

### Test a service through the source it accepts

Use this when application code follows the lifecycle and needs a test.

```ts
// src/pauseOnBackground.ts
import type { LifecycleSource } from "@priemskiyyy/pulse";

export const pauseOnBackground = (source: LifecycleSource, pause: () => void) =>
  source.state.subscribe(() => {
    const isInBackground = source.state.get().phase === "background";

    if (!isInBackground) {
      return;
    }

    pause();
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

- Code that takes a `LifecycleSource` or a `Pulse` as an argument is tested with its own Pulse; code that imports a module-level singleton is not.
- The last assertion proves the service stopped only its own subscription and left the observation running.
- To prove a service never starts the Pulse, hand it an unstarted one and assert `mock.stats().observationsStarted` stays `0`.

### Attack the app with every short story

Use this for code that keeps something in step with the lifecycle, such as a socket, a poller or a refresh on return. It finds the stories that nobody thinks of: an app that is created before Pulse starts, a host that loses track, a clock that is set back, and answers that come late, come swapped or fail.

```ts
// src/keepInboxFresh.ts
import type { Pulse } from "@priemskiyyy/pulse";

export const keepInboxFresh = (
  pulse: Pick<Pulse, "on">,
  load: () => Promise<string[]>,
  show: (messages: string[]) => void,
) => {
  let isLoading = false;

  return pulse.on("foreground", () => {
    if (isLoading) {
      return;
    }

    isLoading = true;
    load()
      .then(show)
      .catch((error: unknown) => console.warn("The old messages stay", error))
      .finally(() => {
        isLoading = false;
      });
  });
};
```

```ts
import { attack } from "@priemskiyyy/pulse/testing";
import { expect, test, vi } from "vitest";

import { keepInboxFresh } from "src/keepInboxFresh";

test("the inbox is never loaded twice at once", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});

  await attack({
    create: ({ pulse, answer }) => {
      const server = { open: 0, mostAtOnce: 0 };

      const load = async () => {
        server.open += 1;
        server.mostAtOnce = Math.max(server.mostAtOnce, server.open);

        try {
          await answer();

          return ["a message"];
        } finally {
          server.open -= 1;
        }
      };

      keepInboxFresh(pulse, load, () => {});

      return server;
    },
    check: ({ app }) => expect(app.mostAtOnce).toBeLessThan(2),
  });
});
```

- `create` builds the app anew for each story, from `{ pulse, adapter, clock, answer }`. `check` runs at the end of each story and throws, or answers false, when something is wrong. Say there what always has to be true, not what one story does.
- A fake request waits for `answer()`. The attack decides when it ends, in which order and whether it fails. At the end every request has its answer.
- It fails with the shortest story that breaks the app, in numbered lines. Make that story an ordinary test when you fix it.
- `steps` is 4 by default, about 20,000 stories in a second. Take 2 for code that renders. Pass `settle: () => act(async () => {})` for React, and set `wait` to the threshold of the app.
- An app that makes a Pulse of its own takes `adapter` and `clock.now`, and needs an `onError`.
- A failed request that nobody catches shows up as an unhandled rejection of the test runner, once for each story. Read the first one: its message is the story.
- It cannot find what `check` does not say or what needs a longer story, and it proves nothing about a real device.

### Script the source

Use this when a test needs a duplicate snapshot, an error or a late baseline from the host.

```ts
import { Pulse } from "@priemskiyyy/pulse";
import { createMockAdapter } from "@priemskiyyy/pulse/testing";
import { expect, test, vi } from "vitest";

test("a duplicate snapshot commits nothing", () => {
  const mock = createMockAdapter({
    initial: { phase: "foreground", interaction: "available" },
  });
  const pulse = new Pulse({ adapter: mock.adapter });
  const listener = vi.fn();

  pulse.start();
  pulse.state.subscribe(listener);
  mock.emit({ phase: "foreground", interaction: "available" });

  expect(listener).not.toHaveBeenCalled();

  pulse.dispose();
});
```

- `emit` before `start()` changes the snapshot that `start()` will report as its baseline.
- [Mock adapter](references/mock-adapter.md) lists every member, and what each of them does from inside a callback.

### Test a baseline that arrives late

Use this when the host answers its first state after `start()`.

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

Use this when a test covers an adapter error or a listener that throws.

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

- Pass `onError` in tests: without it, Pulse writes reported errors to `console.error` and the test still passes.
- A listener that throws is reported with the origin `state-listener` or `transition-listener`.

### Move the clock

Use this when a test checks `observedAway` or a clock failure.

```ts
import { Pulse } from "@priemskiyyy/pulse";
import { createMockAdapter, createTestClock } from "@priemskiyyy/pulse/testing";
import { expect, test } from "vitest";

test("a clock that moves back pairs no away time", () => {
  const mock = createMockAdapter({
    initial: { phase: "foreground", interaction: "available" },
  });
  const clock = createTestClock(10_000);
  const errors: unknown[] = [];
  const pulse = new Pulse({
    adapter: mock.adapter,
    now: clock.now,
    onError: (error) => errors.push(error),
  });
  const away: Array<number | null> = [];

  pulse.on("foreground", (event) => away.push(event.observedAway));
  pulse.start();
  mock.emit({ phase: "background", interaction: "unavailable" });
  clock.set(4_000);
  mock.emit({ phase: "foreground", interaction: "available" });

  expect(away).toEqual([null]);
  expect(errors).toEqual([expect.objectContaining({ code: "INVALID_CLOCK" })]);

  pulse.dispose();
});
```

- `createTestClock(initial = 0)` answers `{ now, advance, set }` and creates no timer.
- `advance(ms)` moves forward only. `set(epochMs)` can move backwards to test a rollback, which Pulse reports as `INVALID_CLOCK` and answers with `observedAway: null`.
- Both throw a `RangeError` for a non-finite number and leave the clock unchanged.
- To test a throwing or NaN clock, pass your own `now` to `Pulse`.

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

Correct:

```ts
import { Pulse } from "@priemskiyyy/pulse";
import { createMockAdapter } from "@priemskiyyy/pulse/testing";
import { expect, test, vi } from "vitest";

import { pauseOnBackground } from "src/pauseOnBackground";

test("pauses on background", () => {
  const mock = createMockAdapter({
    initial: { phase: "foreground", interaction: "available" },
  });
  const pulse = new Pulse({ adapter: mock.adapter });
  const pause = vi.fn();

  pulse.start();
  pauseOnBackground(pulse, pause);
  mock.emit({ phase: "background", interaction: "unavailable" });

  expect(pause).toHaveBeenCalledTimes(1);

  pulse.dispose();
});
```

The wrong test exercises the browser adapter through jsdom, shares the module-level Pulse across tests, and leaves it started. Drive a per-test Pulse with `createMockAdapter` instead; the adapters have their own tests. Source: docs/testing.md.

### HIGH: Sleeping or using fake timers for the away time

Wrong:

```ts
import { Pulse } from "@priemskiyyy/pulse";
import { createMockAdapter } from "@priemskiyyy/pulse/testing";
import { expect, test } from "vitest";

test("reports the time away", async () => {
  const mock = createMockAdapter({
    initial: { phase: "foreground", interaction: "available" },
  });
  const pulse = new Pulse({ adapter: mock.adapter });
  const away: Array<number | null> = [];

  pulse.on("foreground", (event) => away.push(event.observedAway));
  pulse.start();
  mock.emit({ phase: "background", interaction: "unavailable" });
  await new Promise((resolve) => setTimeout(resolve, 4_500));
  mock.emit({ phase: "foreground", interaction: "available" });

  expect(away).toEqual([4_500]);
});
```

Correct:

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
  mock.emit({ phase: "background", interaction: "unavailable" });
  clock.advance(4_500);
  mock.emit({ phase: "foreground", interaction: "available" });

  expect(away).toEqual([4_500]);
});
```

Pulse schedules nothing: `observedAway` is the difference between two clock samples taken when each observation arrived. `vi.useFakeTimers()` or a real wait does not move it unless the clock reads that time, so the wrong test is slow and its away time is rarely exact. Pass `now: clock.now` and move the clock with `advance`. Source: src/testing/createTestClock.ts.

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

Correct:

```ts
import { Pulse } from "@priemskiyyy/pulse";
import { createMockAdapter } from "@priemskiyyy/pulse/testing";
import { expect, test } from "vitest";

test("hears background", () => {
  const mock = createMockAdapter({
    initial: { phase: "foreground", interaction: "available" },
  });
  const pulse = new Pulse({ adapter: mock.adapter });
  const events: string[] = [];

  pulse.on("background", (event) => events.push(event.type));
  pulse.start();
  mock.emit({ phase: "background", interaction: "unavailable" });

  expect(events).toEqual(["background"]);

  pulse.dispose();
});
```

The first known state is a baseline, so the wrong test fails: `events` is empty. Start in foreground, then `emit` background. Source: docs/states-and-transitions.md#what-counts-as-a-transition.

### MEDIUM: One Pulse shared across tests

A Pulse cannot restart after `dispose()`, and a started one carries its snapshot and listeners into the next test. Create the mock and the Pulse in each test, or in a factory the test calls, and dispose at the end. Source: docs/getting-started.md#ownership.

### MEDIUM: Using the `unsafe` helpers in ordinary tests

`unsafe.emitAfterCleanup` and `unsafe.errorAfterCleanup` call an observation after its cleanup on purpose, to prove that Pulse ignores late callbacks. They model a broken adapter; script the source with `emit` and `error`. Source: src/testing/types/MockLifecycleAdapter.ts.

## Completion

- Code that keeps something in step with the lifecycle is attacked, and `check` says the rule. If the attack passes at once, break the code on purpose and see it fail.
- Each test creates its own mock adapter, clock and Pulse, and disposes the Pulse. If a test imports `src/lifecycle`, pass a per-test Pulse into the code under test instead.
- Transitions are scripted from a known baseline with `emit`, and away times come from `advance`. If an expected event never arrives, check that the test started in foreground before the departure.
- Tests assert cleanup through `mock.stats()` or by emitting after the code under test stopped. If neither appears, add the `activeObservations` assertion.
- A search of the tests finds no `visibilitychange`, no `AppState` stub and no timer wait used to exercise application code. Replace each with `emit` or `advance`.
