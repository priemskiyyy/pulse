---
name: write-adapter
description: "Use when writing a custom lifecycle adapter for @priemskiyyy/pulse because the browser and React Native adapters do not cover the host, mapping host statuses to the lifecycle, reporting host failures, or proving the adapter with the conformance suite from @priemskiyyy/pulse/testing. Not for documents or web views (browser-adapter), iOS and Android (react-native-adapter), or testing application code (test-lifecycle)."
metadata:
  purpose: "Teach the adapter contract as a plain object over a host the application owns: a cheap synchronous probe, a synchronous observe that reports complete snapshots in order and subscribes before it reads, a cleanup that removes only its own subscriptions, and the runner-independent conformance suite that proves it."
  type: core
  library: "@priemskiyyy/pulse"
  library_version: "0.1.1"
sources:
  - src/types/LifecycleAdapter.ts
  - src/types/LifecycleObserver.ts
  - src/utils/internal/intake/readObservation.ts
  - src/testing/testLifecycleAdapter.ts
  - src/testing/types/AdapterConformanceHarness.ts
  - priemskiyyy/pulse:docs/custom-adapters.md
requires:
  - pulse-runtime
---

# Writing a lifecycle adapter

This skill builds on pulse-runtime; read it first for snapshots, ownership and errors. Use `browser()` for any document, such as Electron renderers and web builds, and `reactNative()` for iOS and Android; write an adapter only for another host. An adapter is a plain object, not a class or a subclass.

## Rules

- Write a plain object with `name`, `available` and `observe`, over a host the application passes in (see Setup).
- Subscribe to the host before reading its baseline, read it into a variable, and only then ask whether an event already arrived (see Setup).
- Send complete snapshots; background always carries `interaction: "unavailable"` (see The contract).
- Answer `available()` false for a missing host instead of throwing (see The contract).
- Map host statuses with a `satisfies Record` table, and map a status without evidence to unknown (see Map host statuses with an exhaustive table).
- Prove the adapter with `testLifecycleAdapter` (see Prove the adapter with the conformance suite).

## Setup

```ts
// src/fromHost.ts
import type { LifecycleAdapter, LifecycleState } from "@priemskiyyy/pulse";

export type Host = {
  isReady: () => boolean;
  read: () => LifecycleState;
  subscribe: (listener: (state: LifecycleState) => void) => () => void;
};

export const fromHost = (host: Host): LifecycleAdapter => ({
  name: "custom-host",
  available: () => host.isReady(),
  observe: (observer) => {
    let closed = false;
    let received = false;

    const remove = host.subscribe((state) => {
      if (closed) {
        return;
      }

      received = true;
      observer.next(state);
    });

    // Subscribed first: a change during the read wins over the baseline.
    const baseline = host.read();

    if (!received) {
      observer.next(baseline);
    }

    return () => {
      if (closed) {
        return;
      }

      closed = true;
      remove();
    };
  },
});
```

```ts
import { Pulse } from "@priemskiyyy/pulse";

import { fromHost } from "src/fromHost";
import type { Host } from "src/fromHost";

export const createPulse = (host: Host) => {
  const pulse = new Pulse({ adapter: fromHost(host) });

  pulse.start();

  return pulse;
};
```

The host is borrowed: the application creates it and passes it in, the way `reactNative()` takes `AppState` instead of importing React Native.

### The contract

| Part                    | Rule                                                                                                                                                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `available()`           | A cheap, synchronous probe. When it answers false, `start()` never calls `observe`, the state stays unknown and `onDiagnostic` receives `unavailable`. A missing host is unavailable, not an error.                 |
| `observe(observer)`     | Registers synchronously and answers a synchronous cleanup. It may report a baseline at once, later, or never. A snapshot sent during `observe` is held until `start()` owns the cleanup, then committed.            |
| `observer.next(state)`  | Carries both `phase` and `interaction`. Duplicates are fine; the core drops them. Background always has `interaction: "unavailable"`.                                                                               |
| Order                   | Report observations in the order the source delivered them. Never let a baseline read overwrite a newer event: subscribe first, then read.                                                                          |
| `observer.error(error)` | Changes no state, and reaches `onError` with the origin `adapter`. When evidence becomes unusable, first send a snapshot with those fields `unknown`, then the error.                                               |
| Cleanup                 | Removes only this observation's own subscriptions, synchronously and idempotently, and silences its callbacks. One adapter object can serve two Pulses, so every `observe` call keeps its own state in its closure. |

The core drops callbacks after cleanup on its own, but a conforming adapter is silent anyway.

## Core Patterns

### Map host statuses with an exhaustive table

Use this when the host reports its own status names instead of a phase and an interaction.

```ts
import type { LifecycleState } from "@priemskiyyy/pulse";

type HostStatus = "visible" | "obscured" | "suspended" | "starting";

export const HOST_STATES = {
  visible: { phase: "foreground", interaction: "available" },
  obscured: { phase: "foreground", interaction: "unavailable" },
  suspended: { phase: "background", interaction: "unavailable" },
  starting: { phase: "unknown", interaction: "unknown" },
} satisfies Record<HostStatus, LifecycleState>;
```

- `satisfies Record` over the host's status union fails to compile when the host adds a status.
- A status that carries no evidence maps to `unknown`, never to a guess.

### Prove the adapter with the conformance suite

Use this when the adapter is written and needs proof that it follows the contract.

```ts
// src/createFakeHost.ts
import type { LifecycleState } from "@priemskiyyy/pulse";

import type { Host } from "src/fromHost";

const FOREGROUND = {
  phase: "foreground",
  interaction: "available",
} satisfies LifecycleState;
const BACKGROUND = {
  phase: "background",
  interaction: "unavailable",
} satisfies LifecycleState;

export const createFakeHost = () => {
  let state: LifecycleState = FOREGROUND;
  const listeners = new Set<(state: LifecycleState) => void>();

  const set = (next: LifecycleState) => {
    state = next;

    for (const listener of [...listeners]) {
      listener(next);
    }
  };

  const host: Host = {
    isReady: () => true,
    read: () => state,
    subscribe: (listener) => {
      const registration = (next: LifecycleState) => listener(next);

      listeners.add(registration);

      return () => {
        listeners.delete(registration);
      };
    },
  };

  return {
    host,
    foreground: () => set(FOREGROUND),
    background: () => set(BACKGROUND),
    listenerCount: () => listeners.size,
  };
};
```

```ts
import { testLifecycleAdapter } from "@priemskiyyy/pulse/testing";
import { expect, test } from "vitest";

import { createFakeHost } from "src/createFakeHost";
import { fromHost } from "src/fromHost";

test("the host adapter conforms", async () => {
  const report = await testLifecycleAdapter(() => {
    const fake = createFakeHost();

    return {
      adapter: fromHost(fake.host),
      foreground: fake.foreground,
      background: fake.background,
      settle: async () => {},
      subscriptionCount: fake.listenerCount,
      disposeHost: () => {},
    };
  });

  expect(report.passed).toHaveLength(8);
});
```

`testLifecycleAdapter(createHarness)` needs no test runner. It runs eight checks, each against a fresh harness:

1. Availability.
2. No host subscription before `start()`.
3. A valid foreground baseline with no transition.
4. The background and foreground mapping: twice in a row, in the background right after the start, and with a start in the background.
5. Cleanup that removes every subscription, and an adapter that can be started again after it.
6. Independent observations: two at once both hear the host, and closing one leaves the other.
7. Idempotent cleanup: a second call removes nothing that belongs to another observation.
8. Silence after cleanup, also for a first snapshot that was still on its way.

| Harness member      | Meaning                                                                                        |
| ------------------- | ---------------------------------------------------------------------------------------------- |
| `adapter`           | The adapter under test; its host starts in foreground                                          |
| `foreground`        | Moves the host to foreground                                                                   |
| `background`        | Moves the host to background                                                                   |
| `settle`            | Resolves once the host delivered everything it queued; `async () => {}` for a synchronous host |
| `subscriptionCount` | Counts the subscriptions the adapter installed, 0 before any observation                       |
| `disposeHost`       | Releases the harness's host after each check                                                   |

- An error reported while a check's Pulse runs fails that check.
- It answers `{ passed }` or throws one error naming every failed check.
- It calls each harness's `disposeHost()` even after a failure.
- Run the suite against a real host where one is available: passing it against a fake proves nothing about a device.

## Common Mistakes

### HIGH: Reading the baseline before subscribing

Wrong:

```ts
import type { LifecycleAdapter } from "@priemskiyyy/pulse";

import type { Host } from "src/fromHost";

export const fromHost = (host: Host): LifecycleAdapter => ({
  name: "custom-host",
  available: () => host.isReady(),
  observe: (observer) => {
    observer.next(host.read());

    return host.subscribe((state) => observer.next(state));
  },
});
```

Correct:

```ts
import type { LifecycleAdapter } from "@priemskiyyy/pulse";

import type { Host } from "src/fromHost";

export const fromHost = (host: Host): LifecycleAdapter => ({
  name: "custom-host",
  available: () => host.isReady(),
  observe: (observer) => {
    let closed = false;
    let received = false;

    const remove = host.subscribe((state) => {
      if (closed) {
        return;
      }

      received = true;
      observer.next(state);
    });

    const baseline = host.read();

    if (!received) {
      observer.next(baseline);
    }

    return () => {
      if (closed) {
        return;
      }

      closed = true;
      remove();
    };
  },
});
```

A change between the read and the subscription is lost, and Pulse stays on the stale baseline until the next change. Subscribe first, read second, and skip the baseline when an event already arrived. Source: docs/custom-adapters.md#the-contract.

`if (!received) observer.next(host.read())` has the same mistake again: it asks before the read, and an event that arrives while the host answers still loses. The conformance suite cannot see this one, because its host never changes during a read, so it needs a test of its own.

### HIGH: Background with interaction available or unknown

Wrong:

```ts
import type { LifecycleState } from "@priemskiyyy/pulse";

export const SUSPENDED = {
  phase: "background",
  interaction: "available",
} satisfies LifecycleState;
```

Correct:

```ts
import type { LifecycleState } from "@priemskiyyy/pulse";

export const SUSPENDED = {
  phase: "background",
  interaction: "unavailable",
} satisfies LifecycleState;
```

The wrong snapshot type-checks, but the core publishes `UNKNOWN_LIFECYCLE_STATE` instead and reports `INVALID_OBSERVATION` to `onError`; the conformance suite fails it as an invalid snapshot. Background is always `interaction: "unavailable"`. Source: src/utils/internal/intake/readObservation.ts.

### HIGH: Removing listeners the adapter did not add

Wrong:

```ts
import type { LifecycleAdapter } from "@priemskiyyy/pulse";

import { fromHost } from "src/fromHost";
import type { Host } from "src/fromHost";

type SharedHost = Host & { removeAllListeners: () => void };

export const fromSharedHost = (host: SharedHost): LifecycleAdapter => {
  const adapter = fromHost(host);

  return {
    ...adapter,
    observe: (observer) => {
      adapter.observe(observer);

      return () => host.removeAllListeners();
    },
  };
};
```

Correct:

```ts
import type { LifecycleAdapter } from "@priemskiyyy/pulse";

import { fromHost } from "src/fromHost";
import type { Host } from "src/fromHost";

type SharedHost = Host & { removeAllListeners: () => void };

export const fromSharedHost = (host: SharedHost): LifecycleAdapter =>
  fromHost(host);
```

A cleanup that calls the host's `removeAllListeners()` or clears a shared list also removes the application's own listeners and the other Pulse's. Keep each subscription's remover and call only those. Source: docs/custom-adapters.md#the-contract.

### HIGH: Importing the platform at module scope

Wrong:

```ts
import { AppState } from "react-native";

export const isHostReady = () => AppState.isAvailable;
```

Correct:

```ts
import type { AppStateStatic } from "react-native";

export const isHostReady = (appState: Pick<AppStateStatic, "isAvailable">) =>
  appState.isAvailable;
```

An adapter module that imports an SDK or native module runs it on import, everywhere the adapter's package is imported, servers included. Take the host as an option and let the application import it; a type-only import runs nothing. Source: docs/custom-adapters.md#the-contract.

### MEDIUM: Throwing when the host is missing

A missing host answered by a throw in `observe` becomes `START_FAILED`, and that Pulse can never start. Answer `available()` false instead: the state stays unknown and the diagnostic says why. Throw only for a host that is present but broken. Source: src/utils/Pulse.ts.

### MEDIUM: Asynchronous registration or cleanup

`observe` must answer its cleanup synchronously; an `async observe` does not compile against `LifecycleAdapter`. A host whose listener registration resolves later cannot honor a synchronous cleanup, which is one reason Capacitor's `App` plugin has no adapter. Prefer a synchronous host API, or `browser()` when the host is a web view. Source: src/types/LifecycleAdapter.ts, docs/decisions.md#adapters-left-out.

### MEDIUM: Sending the error before the unknown snapshot

When a reading fails, send the snapshot with that field `unknown` first and the error second, so a report never outlives the evidence it explains. An error alone leaves the last known value in place. Source: src/types/LifecycleObserver.ts.

## Completion

- `testLifecycleAdapter` passes all eight checks against the fake host, and against a real host where one is available. If it throws, the error names each failed check; fix the contract rule that check covers.
- `available()` answers false without throwing where the host is missing. If `start()` throws `START_FAILED` there, move the missing-host check into `available()`.
- Every snapshot the adapter sends is complete, and background always carries `interaction: "unavailable"`. If `onError` receives `INVALID_OBSERVATION`, fix the status table.
- Two Pulses over one adapter object keep independent subscriptions, and disposing one leaves the other running. If disposing one silences the other, keep each observation's state in its `observe` closure and remove only its own subscriptions.
