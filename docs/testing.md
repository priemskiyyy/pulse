---
description: "Test code that uses Pulse with a scriptable mock adapter and a manual clock, attack it with every short story of a lifecycle, and test an adapter with the runner-independent conformance suite."
---

# Testing

```ts
import { Pulse } from "@priemskiyyy/pulse";
import { createMockAdapter, createTestClock } from "@priemskiyyy/pulse/testing";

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

// away is [4_500]
pulse.dispose();
```

`@priemskiyyy/pulse/testing` imports no test runner and registers no test.

## Attack your app

A test that you write checks the story that you thought of. `attack` tells your app every short one: it starts in the background, Pulse starts later than the app, the host loses track, the clock is set back, an answer comes late, comes in the wrong order or fails.

```ts
import { attack } from "@priemskiyyy/pulse/testing";
import { expect, test } from "vitest";

test("the socket is open in the foreground, and only there", async () => {
  await attack({
    create: ({ pulse }) => {
      const socket = { isOpen: false };

      pulse.on("foreground", () => {
        socket.isOpen = true;
      });
      pulse.on("background", () => {
        socket.isOpen = false;
      });

      return socket;
    },
    check: ({ app, pulse }) =>
      expect(app.isOpen).toBe(pulse.state.get().phase === "foreground"),
  });
});
```

This socket looks right, and fails with the shortest story that breaks it. An app that is open already gets no event:

```text
expected false to be true // Object.is equality

  1. Pulse starts, and the host says foreground, available
  2. your app is created
```

`create` builds the app and is called anew for each story. `check` runs at the end of each and says what always has to be true. A listener of your app that throws fails the story too, although Pulse goes on. When nothing breaks, it answers `{ stories }`, about 20,000 of them in a second.

A request of your app is a fake that waits for `answer()`. The attack decides when it ends, in which order, and whether it fails, and at the end every request has its answer:

<!-- snippet: fragment -->

```ts
await attack({
  wait: STALE_AFTER,
  create: ({ pulse, clock, answer }) =>
    createInbox({
      pulse,
      now: clock.now,
      load: async () => {
        await answer();

        return ["a message"];
      },
    }),
  check: ({ app }) => expect(app.isLoading).toBe(false),
});
```

| Option   | Meaning                                                                                                                     |
| -------- | --------------------------------------------------------------------------------------------------------------------------- |
| `create` | Builds the app from `{ pulse, adapter, clock, answer }`, and may take its time                                              |
| `check`  | Throws when something is wrong. It gets the same tools and `app`                                                            |
| `steps`  | How much may happen in one story, 4 by default. One more takes about eight times as long; 2 is enough for a screen          |
| `wait`   | How many milliseconds go by when time does, 60,000 by default. Take the threshold of your app                               |
| `settle` | Lets the app finish what it has begun. Without it, promises go on and timers do not. For React, `() => act(async () => {})` |

- A failed request that nobody catches is reported by your test runner as an unhandled rejection, once for each story. The first one is the shortest, and its message is the story.
- An app that makes a Pulse of its own takes `adapter` and `clock.now`. Give that Pulse an `onError`, or it writes to the console each time the clock is set back.
- It cannot find what needs a longer story, or what `check` does not say. It proves nothing about a real device.

## The mock adapter

`createMockAdapter({ initial?, deferInitial? })` answers `{ adapter, emit, error, resolveInitial, stats, unsafe }`. Each `observe` reports the current source snapshot, unknown by default, unless `deferInitial` holds it for `resolveInitial()`, which never overwrites a newer `emit`. `emit` forwards duplicates on purpose. A call from inside a callback comes after what is still being told, so every observation hears the same order, as from a real host. `stats()` counts observations started, closed and active. `unsafe.emitAfterCleanup` and `unsafe.errorAfterCleanup` call the latest observation after its cleanup, for hostile tests.

## The clock

`createTestClock(initial = 0)` answers `{ now, advance, set }`. It creates no timer. `advance` moves forward only; `set` can move backwards to test a rollback. Both refuse a non-finite number with a `RangeError`. To test a throwing or NaN clock, pass your own `now`.

## Adapter conformance

`testLifecycleAdapter(createHarness)` runs its checks against a fresh harness each and calls each harness's `disposeHost()` even after a failure. It answers `{ passed }`, or throws one error naming every failed check. See [custom adapters](custom-adapters.md).
