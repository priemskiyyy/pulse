---
name: pulse-runtime
description: "Use when creating, starting or tearing down the one Pulse an app owns with @priemskiyyy/pulse, reading whether the app is in foreground or background, reacting when it leaves or returns, measuring how long the user was away, or reporting lifecycle errors and diagnostics. Not for choosing an adapter (browser-adapter, react-native-adapter), making services pause or refresh (lifecycle-integrations), or reading the lifecycle in components (react-lifecycle, vue-lifecycle, solid-lifecycle, svelte-lifecycle)."
metadata:
  purpose: "Teach the lifecycle of the one Pulse an application owns: constructing observes nothing, the application starts it once and disposes it only at a real teardown, and every reader follows the frozen snapshot and the two transitions through subscriptions instead of copying a value or waiting for a replay."
  type: core
  library: "@priemskiyyy/pulse"
  library_version: "0.1.1"
sources:
  - src/utils/Pulse.ts
  - src/utils/PulseError.ts
  - src/types/PulseOptions.ts
  - src/types/ObservableValue.ts
  - src/types/ForegroundEvent.ts
  - src/types/PulseDiagnostic.ts
  - priemskiyyy/pulse:docs/getting-started.md
  - priemskiyyy/pulse:docs/states-and-transitions.md
requires: []
---

# The Pulse runtime

One `Pulse` owns one observation of one host, such as a page or a React Native app, through one adapter. Its state is two fields, `phase` and `interaction`, published as frozen snapshots. Its events are `foreground` and `background`. It reports what the host observed and never decides what the application may run. The application creates, starts and disposes it; components and services only read and subscribe.

## Rules

- Create one Pulse per host at module scope, and call `start()` once from the entry module (see Setup).
- Read the current state with `pulse.state.get()` when you decide, never from a copy (see Read the snapshot, then follow it).
- Follow every change with `pulse.state.subscribe()`, and call the reaction once yourself first, because it never calls back at once (see Read the snapshot, then follow it).
- React to leaving or returning with `pulse.on()`; the first known state is never an event (see Listen to the two transitions).
- Treat `unknown` as missing evidence, never as background (see Common Mistakes: Treating unknown as background or as false).
- Dispose only at an explicit teardown, never on background, pagehide, blur or unmount (see Dispose only at an explicit teardown).

## Setup

```ts
// src/lifecycle.ts
import { Pulse } from "@priemskiyyy/pulse";
import { browser } from "@priemskiyyy/pulse/browser";

export const pulse = new Pulse({ adapter: browser() });
```

```ts
// src/main.ts
import { pulse } from "src/lifecycle";

pulse.start();
```

Create the instance once, at module scope or in the entry module, and call `start()` once from client bootstrap code.

- Constructing observes nothing: the adapter is not called and the clock is not read.
- `start()` probes `adapter.available()`. When it answers false, Pulse observes nothing and the state stays unknown. This happens with the browser adapter on a server and with the React Native adapter on the web.
- A repeated `start()` does nothing.
- The adapter choice lives in browser-adapter and react-native-adapter.

| Option         | Default         | Meaning                                                                |
| -------------- | --------------- | ---------------------------------------------------------------------- |
| `adapter`      | Required        | `browser()`, `reactNative({ appState, platform })` or a custom adapter |
| `now`          | `Date.now`      | Epoch milliseconds, sampled once per observation                       |
| `onError`      | `console.error` | Called with the error and its context for every reported error         |
| `onDiagnostic` | None            | Called with each diagnostic record (see Report errors and diagnostics) |

Every option is read once, at construction.

## Core Patterns

### Read the snapshot, then follow it

Use this when code shows or acts on the current lifecycle state.

```ts
import { pulse } from "src/lifecycle";

const label = document.createElement("output");

const render = () => {
  const { phase, interaction } = pulse.state.get();

  label.textContent = `${phase} / ${interaction}`;
};

render();

const stop = pulse.state.subscribe(render);
```

- `state.get()` answers the current snapshot without touching the host. It is the same frozen object until the next commit.
- `state.subscribe(listener)` calls the listener with no arguments after each commit and answers its unsubscribe. It never calls back at once, so call the reaction first when the current value matters, and read `get()` again inside the listener.
- Both methods work detached: `const { get } = pulse.state`.
- The first snapshot of every Pulse is `UNKNOWN_LIFECYCLE_STATE`.

Seven snapshots are valid:

| `phase`      | Possible `interaction`                  |
| ------------ | --------------------------------------- |
| `foreground` | `available`, `unavailable` or `unknown` |
| `background` | `unavailable` only                      |
| `unknown`    | `available`, `unavailable` or `unknown` |

### Listen to the two transitions

Use this when code reacts to the moment the app leaves or returns.

```ts
import { pulse } from "src/lifecycle";

const stopForeground = pulse.on("foreground", (event) => {
  if (event.observedAway === null) {
    return;
  }

  console.info(`Back after about ${event.observedAway} ms`);
});

const stopBackground = pulse.on("background", (event) => {
  console.info("Left at", event.observedAt);
});
```

Only an observed, adjacent change between known phases is a transition:

| Previous phase | Next phase | Event        |
| -------------- | ---------- | ------------ |
| unknown        | foreground | None         |
| unknown        | background | None         |
| foreground     | background | `background` |
| background     | foreground | `foreground` |
| foreground     | foreground | None         |
| any known      | unknown    | None         |

- Discovering the first state is a baseline, so startup is never a return. An unknown phase breaks continuity: `foreground`, `unknown`, `foreground` is no event.
- A change of interaction alone commits a new snapshot and notifies `state.subscribe`, never `on`.
- Events never replay, and a listener added during a commit starts with the next one.
- Each call to `on` or `subscribe` is its own registration, even for the same function.

Each event carries these fields:

| Field          | Meaning                                                                                      |
| -------------- | -------------------------------------------------------------------------------------------- |
| `sequence`     | The commit sequence of the new state                                                         |
| `from`, `to`   | The snapshots before and after the transition                                                |
| `observedAt`   | Epoch milliseconds when the observation arrived, or `null` when the clock failed             |
| `observedAway` | Foreground events only: milliseconds between an observed departure and this entry, or `null` |

`observedAway` is an estimate from the clock, never a stopwatch, and zero is a valid duration. It is `null` in three cases:

- The background phase was a baseline.
- An unknown phase came between.
- The clock threw, answered a non-finite number or moved backwards.

Read [delivery order](references/delivery-order.md) when a listener throws, sends an observation, or depends on another listener having run.

### Report errors and diagnostics

Use this when errors and lifecycle records should reach your logging instead of the console.

```ts
import { Pulse } from "@priemskiyyy/pulse";
import { browser } from "@priemskiyyy/pulse/browser";

export const pulse = new Pulse({
  adapter: browser(),
  onError: (error, { origin, adapter, sequence }) => {
    console.warn(
      `Pulse ${origin} error from ${adapter.name} at ${sequence}`,
      error,
    );
  },
  onDiagnostic: (diagnostic) => {
    if (diagnostic.type === "unavailable") {
      console.info(
        `${diagnostic.adapter.name} is unavailable; the state stays unknown`,
      );
    }
  },
});
```

- `onError` receives every error a running Pulse reports, with a frozen context. Without it, Pulse writes to `console.error`.
- Reporting an error never changes the state on its own. The exception is an invalid observation (background with an interaction other than `unavailable`): Pulse publishes unknown and reports `INVALID_OBSERVATION`.
- `onDiagnostic` receives records synchronously. None is built without it, and Pulse keeps no history. This one logs only `unavailable` and lets the other records pass.

| Error `origin`        | What failed                                                      |
| --------------------- | ---------------------------------------------------------------- |
| `adapter`             | The adapter reported an error through its observer               |
| `observation`         | The adapter sent an invalid snapshot                             |
| `clock`               | The clock threw, answered a non-finite number or moved backwards |
| `state-listener`      | A listener passed to `state.subscribe()` threw                   |
| `transition-listener` | A listener passed to `on()` threw                                |
| `diagnostic`          | The `onDiagnostic` callback threw                                |
| `cleanup`             | The adapter's cleanup threw                                      |

| Diagnostic `type` | When                                                                   |
| ----------------- | ---------------------------------------------------------------------- |
| `started`         | The adapter began observing                                            |
| `unavailable`     | The adapter answered unavailable, so the state stays unknown           |
| `commit`          | A new snapshot was committed; it carries `from`, `to` and `transition` |
| `duplicate`       | An observation repeated the current snapshot, so nothing was committed |

| `PulseError` code       | When                                                                                   |
| ----------------------- | -------------------------------------------------------------------------------------- |
| `START_FAILED`          | Thrown by `start()` when the adapter's `available()` or `observe()` threw; see `cause` |
| `FAILED_INSTANCE`       | Thrown by `start()`, `state.subscribe()` or `on()` after a failed start                |
| `DISPOSED`              | Thrown by `start()`, `state.subscribe()` or `on()` after `dispose()`                   |
| `INVALID_OBSERVATION`   | Reported to `onError`: an adapter sent background with interaction not `unavailable`   |
| `INVALID_CLOCK`         | Reported to `onError`: `now` threw, answered a non-finite number or moved backwards    |
| `INVALID_CONFIGURATION` | Thrown by a binding's `usePulse()` or sourceless `useLifecycle()` without a provider   |

### Handle a failed start with a new instance

Use this when the adapter can throw while starting and the app should keep running.

```ts
import { Pulse, PulseError } from "@priemskiyyy/pulse";
import { browser } from "@priemskiyyy/pulse/browser";

export const startLifecycle = () => {
  const pulse = new Pulse({ adapter: browser() });

  try {
    pulse.start();
  } catch (error) {
    if (error instanceof PulseError && error.code === "START_FAILED") {
      console.warn("Lifecycle observation failed to start", error.cause);

      return null;
    }

    throw error;
  }

  return pulse;
};
```

- A failed start is final for that instance, and it clears its listeners.
- After it, every call that starts or subscribes throws `FAILED_INSTANCE`.
- To retry, create a new Pulse and register again.
- A new instance's `start()` throws only `START_FAILED`, so anything else is a bug and is rethrown.

### Dispose only at an explicit teardown

Use this when a host really ends, such as an embedded root unmounting or a test finishing.

```ts
import { Pulse } from "@priemskiyyy/pulse";
import { browser } from "@priemskiyyy/pulse/browser";

export const mountWidget = (onReturn: () => void) => {
  const pulse = new Pulse({ adapter: browser() });
  const stopForeground = pulse.on("foreground", onReturn);

  pulse.start();

  return () => {
    stopForeground();
    pulse.dispose();
  };
};
```

- `dispose()` ends the observation for good: queued input is dropped, listeners are cleared without being told, the adapter's cleanup runs, and the last snapshot stays readable.
- It is final wherever it is called: inside a listener, inside `onError` or `onDiagnostic`, and inside `now` or an adapter's `available()` or `observe()`. The rest of the current delivery is dropped.
- Later `dispose()` calls do nothing. Every call that starts or subscribes throws `DISPOSED`, and there is no restart.
- Dispose in tests, at the end of an embedded root's mount, or at another explicit host teardown, after removing the integrations that read the Pulse.

## Common Mistakes

### HIGH: Copying the snapshot instead of subscribing

Wrong:

```ts
import { pulse } from "src/lifecycle";

const isForeground = pulse.state.get().phase === "foreground";

export const shouldPoll = () => isForeground;
```

Correct:

```ts
import { pulse } from "src/lifecycle";

export const shouldPoll = () => pulse.state.get().phase === "foreground";
```

A copied value is frozen at the moment it was read, usually the unknown baseline before `start()`. Read `state.get()` at the moment of the decision, or follow changes with `state.subscribe()`. Source: src/types/ObservableValue.ts.

### HIGH: Waiting for an event to learn the current state

Wrong:

```ts
import { pulse } from "src/lifecycle";

let active = false;

pulse.on("foreground", () => {
  active = true;
});

pulse.on("background", () => {
  active = false;
});
```

Correct:

```ts
import { pulse } from "src/lifecycle";

export const isActive = () => pulse.state.get().phase === "foreground";
```

The baseline is never an event and events never replay, so code that only listens to `on` is wrong from startup, or from the moment it attaches late, until the next transition. Transitions are for reacting to an edge; the state is for knowing where the app is. Code that must act on the current state and on every change calls its reaction once with `get()` and again from `state.subscribe()`, as in Core Patterns. Source: docs/states-and-transitions.md#what-counts-as-a-transition.

### HIGH: Disposing on background, pagehide, blur or unmount

Wrong:

```ts
import { pulse } from "src/lifecycle";

pulse.on("background", () => {
  pulse.dispose();
});
```

Correct:

```ts
import { pulse } from "src/lifecycle";

export const teardownApplication = (stopIntegrations: () => void) => {
  stopIntegrations();
  pulse.dispose();
};
```

`dispose()` is terminal. A page restored from the back and forward cache, an app returning from background or a remounted component would find a Pulse that can never start again, and subscribing to it throws `DISPOSED`. Dispose only at an explicit host teardown; components and providers never dispose. Source: docs/getting-started.md#ownership.

### HIGH: Treating unknown as background or as false

Wrong:

```ts
import { pulse } from "src/lifecycle";

export const hasUserLeft = () => pulse.state.get().phase !== "foreground";
```

Correct:

```ts
import type { LifecyclePhase } from "@priemskiyyy/pulse";

import { pulse } from "src/lifecycle";

const PAUSES_POLLING = {
  foreground: false,
  background: true,
  unknown: true,
} satisfies Record<LifecyclePhase, boolean>;

export const shouldPausePolling = () => PAUSES_POLLING[pulse.state.get().phase];
```

`unknown` means no usable evidence: before `start()`, on a server, with an unavailable adapter, after an unmapped platform status, and for Android interaction until focus evidence arrives. Reading `phase !== "foreground"` as "the user left", or `interaction !== "available"` as "unfocused", turns missing evidence into a claim; decide per service what unknown means and name it in code. Source: docs/states-and-transitions.md#two-fields.

### HIGH: Retrying `start()` on a failed instance

Wrong:

```ts
import { pulse } from "src/lifecycle";

export const startWithRetry = () => {
  try {
    pulse.start();
  } catch {
    pulse.start();
  }
};
```

Correct:

```ts
import { Pulse } from "@priemskiyyy/pulse";
import { browser } from "@priemskiyyy/pulse/browser";

export const restartLifecycle = () => {
  const pulse = new Pulse({ adapter: browser() });

  pulse.start();

  return pulse;
};
```

After `START_FAILED`, every call on the same instance that starts or subscribes throws `FAILED_INSTANCE`, and the listeners registered before the failure are gone. Create a new Pulse and register again. Source: src/utils/Pulse.ts.

### MEDIUM: Expecting `on` to report interaction changes

A visible window losing focus, an iOS `inactive` interruption or the Android notification drawer change `interaction` only. They are commits, not transitions: follow them with `state.subscribe()`. Source: docs/states-and-transitions.md#what-counts-as-a-transition.

### MEDIUM: Unhandled promises from async listeners

Wrong:

```ts
import { pulse } from "src/lifecycle";

export const refreshOnForeground = (refresh: () => Promise<void>) =>
  pulse.on("foreground", async () => {
    await refresh();
  });
```

Correct:

```ts
import { pulse } from "src/lifecycle";

export const refreshOnForeground = (refresh: () => Promise<void>) =>
  pulse.on("foreground", () => {
    refresh().catch((error: unknown) => console.warn("Refresh failed", error));
  });
```

Pulse calls listeners synchronously and ignores what they return, so a rejected promise never reaches `onError`; it becomes an unhandled rejection. Source: docs/getting-started.md#async-work-is-yours.

### MEDIUM: A Pulse per component, service or call

Each `new Pulse` that starts installs its own host listeners and is never disposed by anyone. Keep one Pulse per observed host; every reader subscribes to it. Source: docs/getting-started.md.

## Completion

- A search for `new Pulse(` finds one call per observed host, and `start()` runs once, from client bootstrap code. If a component, service or helper creates or starts one, move it to the entry module.
- After `start()` in a working host, `pulse.state.get().phase` becomes known once the host reports a state. If it stays unknown, look for an `onDiagnostic` `unavailable` record or an `onError` report. React Native also reads unknown, without either, while `AppState` reports no mapped status.
- Every `state.subscribe()` and `on()` call has an owner that calls the returned unsubscribe. If a subscription is dropped on the floor, store the unsubscribe where its owner's teardown can call it.
- A search for `dispose()` finds it only in explicit teardown paths and tests. If one sits in a visibility, pagehide, blur or unmount handler, remove it.
