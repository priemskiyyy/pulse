---
name: pulse-runtime
description: "Use when creating or driving the Pulse application lifecycle runtime (@priemskiyyy/pulse): new Pulse({ adapter, now, onError, onDiagnostic }), where the one instance lives, start() at bootstrap, dispose() only at an explicit host teardown, reading the phase and interaction snapshot with state.get(), following it with state.subscribe() instead of copying it, foreground and background transitions with on(), observedAway, what unknown means, PulseError codes such as START_FAILED, FAILED_INSTANCE and DISPOSED, and onError and onDiagnostic. Not for choosing an adapter (browser-adapter, react-native-adapter), making services follow the lifecycle (lifecycle-integrations), or components (the framework binding skills)."
metadata:
  purpose: "Teach the lifecycle of the one Pulse an application owns: constructing observes nothing, the application starts it once and disposes it only at a real teardown, and every reader follows the frozen snapshot and the two transitions through subscriptions instead of copying a value or waiting for a replay."
  type: core
  library: "@priemskiyyy/pulse"
  library_version: "0.1.0"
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

One `Pulse` owns one observation of one host (a page, a React Native app) through one adapter. Its state is two fields, `phase` and `interaction`, published as frozen snapshots; its events are `foreground` and `background`. It reports what the host observed and never decides what the application may run. The application creates, starts and disposes it; components and services only read and subscribe.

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

Create the instance once, at module scope or in the entry file, and call `start()` once from client bootstrap code. Constructing observes nothing: the adapter is not called, the clock is not read. `start()` probes `adapter.available()`; when it answers false (the browser adapter on a server, the React Native adapter on the web) Pulse observes nothing and the state stays unknown. A repeated `start()` is a no-op. The adapter choice lives in browser-adapter and react-native-adapter.

| Option         | Default         | Meaning                                                                |
| -------------- | --------------- | ---------------------------------------------------------------------- |
| `adapter`      | required        | `browser()`, `reactNative({ appState, platform })` or a custom adapter |
| `now`          | `Date.now`      | Epoch milliseconds, sampled once per observation                       |
| `onError`      | `console.error` | `(error, context)` for every reported error                            |
| `onDiagnostic` | none            | `started`, `unavailable`, `commit` and `duplicate` records             |

Every option is read once, at construction.

## Core Patterns

### Read the snapshot, then follow it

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

`state.get()` answers the current snapshot, the same frozen object until the next commit, without touching the host. `state.subscribe(listener)` calls a listener with no arguments after each commit and answers its unsubscribe; it never calls back at once, so read `get()` first when the current value matters, and read it again inside the listener. Both methods work detached (`const { get } = pulse.state`).

There are seven valid snapshots. `background` always carries `interaction: "unavailable"`; `foreground` and `unknown` combine with `available`, `unavailable` or `unknown`. The first snapshot of every Pulse is `UNKNOWN_LIFECYCLE_STATE`.

### Listen to the two transitions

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

| Previous   | Next       | Event        |
| ---------- | ---------- | ------------ |
| unknown    | foreground | none         |
| unknown    | background | none         |
| foreground | background | `background` |
| background | foreground | `foreground` |
| foreground | foreground | none         |
| any known  | unknown    | none         |

Discovering the first state is a baseline, so startup is never a return. An unknown phase breaks continuity: `foreground`, `unknown`, `foreground` is no event. A change of interaction alone commits a new snapshot and notifies `state.subscribe`, never `on`. Events never replay, and a listener added during a commit starts with the next one. Each call to `on` or `subscribe` is its own registration, even for the same function.

`observedAway` is the milliseconds between an observed departure and this entry, an estimate from the clock, never a stopwatch. It is `null` when the background phase was a baseline, an unknown phase came between, or the clock threw, answered a non-finite number or moved backwards. Zero is a valid duration. Each event also carries `sequence`, `from`, `to` and `observedAt` (`null` when the clock failed).

### Know the delivery order

For each commit the snapshot changes first, then every state listener runs, then every transition listener, then errors are reported, then the `commit` diagnostic. Every callback of a commit reads that commit: an observation sent from inside a callback waits until the current commit's callbacks finish. A listener that throws is caught, the others still run, and the error goes to `onError` with the origin `state-listener` or `transition-listener`. Delivery is synchronous: Pulse neither awaits nor catches a promise a listener returns.

### Report errors and diagnostics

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

`onError` receives every error a running Pulse reports, with a frozen context: `origin` is one of `adapter`, `observation`, `clock`, `state-listener`, `transition-listener`, `diagnostic` or `cleanup`. Without it, Pulse writes to `console.error`. Reporting an error never changes the state on its own; the exception is an invalid observation (background with an interaction other than `unavailable`), which publishes unknown and reports `INVALID_OBSERVATION`. `onDiagnostic` receives `started`, `unavailable`, `commit` (with `from`, `to` and `transition`) and `duplicate` records synchronously; none is built without it, and Pulse keeps no history.

| `PulseError` code       | When                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------- |
| `START_FAILED`          | `start()` threw because the adapter's `available()` or `observe()` threw; see `cause`       |
| `FAILED_INSTANCE`       | `start()`, `state.subscribe()` or `on()` on an instance whose start failed                  |
| `DISPOSED`              | `start()`, `state.subscribe()` or `on()` after `dispose()`                                  |
| `INVALID_OBSERVATION`   | reported to `onError`: an adapter sent background with interaction other than `unavailable` |
| `INVALID_CLOCK`         | reported to `onError`: `now` threw, answered a non-finite number or moved backwards         |
| `INVALID_CONFIGURATION` | thrown by a binding's `usePulse()` or sourceless `useLifecycle()` without a provider        |

### Handle a failed start with a new instance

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
    }

    return null;
  }

  return pulse;
};
```

A failed start is final for that instance: it clears its listeners, and `start()`, `state.subscribe()` and `on()` then throw `FAILED_INSTANCE`. To retry, create a new Pulse and register again.

### Dispose only at an explicit teardown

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

`dispose()` ends the observation for good: queued input is dropped, listeners are cleared without being told, the adapter's cleanup runs, and the last snapshot stays readable. Later `dispose()` calls do nothing; `start()`, `state.subscribe()` and `on()` throw `DISPOSED`. There is no restart. Dispose in tests, at the end of an embedded root's mount, or at another explicit host teardown, after removing the integrations that read the Pulse.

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

`dispose()` is terminal. A page restored from the back/forward cache, an app returning from background or a remounted component would find a Pulse that can never start again, and subscribing to it throws `DISPOSED`. Dispose only at an explicit host teardown; components and providers never dispose. Source: docs/getting-started.md#ownership.

### HIGH: Treating unknown as background or as false

`unknown` means no usable evidence: before `start()`, on a server, with an unavailable adapter, after an unmapped platform status, and for Android interaction until focus evidence arrives. Writing `phase !== "foreground"` as "the user left" or `interaction !== "available"` as "unfocused" turns missing evidence into a claim. Decide per service what unknown means and name it in code. Source: docs/states-and-transitions.md#two-fields.

### HIGH: Retrying `start()` on a failed instance

After `START_FAILED`, the same instance throws `FAILED_INSTANCE` from `start()`, `state.subscribe()` and `on()`, and the listeners registered before the failure are gone. Create a new Pulse and register again. Source: src/utils/Pulse.ts.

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

Each `new Pulse` that starts installs its own host listeners and is never disposed by anyone. One Pulse per observed host; every reader subscribes to it. Source: docs/getting-started.md.

## Completion

- The application has one `new Pulse` per observed host, and `start()` is called once, from client bootstrap code.
- After `start()` in a working host, `pulse.state.get().phase` becomes known once the host reports a state; when it stays unknown, look for an `onDiagnostic` `unavailable` record or an `onError` report. React Native also reads unknown, without either, while `AppState` reports no mapped status.
- Every `state.subscribe()` and `on()` call has an owner that calls the returned unsubscribe.
- `dispose()` appears only in explicit teardown paths, never in a visibility, pagehide, blur or unmount handler.
