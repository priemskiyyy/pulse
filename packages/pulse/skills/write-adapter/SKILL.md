---
name: write-adapter
description: "Use when writing a custom Pulse lifecycle adapter (@priemskiyyy/pulse) for a host the browser and React Native adapters do not cover: the LifecycleAdapter { name, available, observe } contract, reporting complete snapshots through observer.next and failures through observer.error, the baseline race between subscribing and reading, a synchronous idempotent cleanup that removes only its own subscriptions, borrowing the platform module instead of importing it, and proving the adapter with testLifecycleAdapter and an AdapterConformanceHarness from @priemskiyyy/pulse/testing."
metadata:
  purpose: "Teach the adapter contract as a plain object over a host the application owns: a cheap synchronous probe, a synchronous observe that reports complete snapshots in order and subscribes before it reads, a cleanup that removes only its own subscriptions, and the runner-independent conformance suite that proves it."
  type: core
  library: "@priemskiyyy/pulse"
  library_version: "0.1.0"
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

This skill builds on pulse-runtime; read it first for snapshots, ownership and errors. Use `browser()` for any document (Electron renderers, web builds) and `reactNative()` for iOS and Android; write an adapter only for another host. An adapter is a plain object, not a class or a subclass.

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

## Core Patterns

### Follow the contract

- **`available()`** is a cheap, synchronous probe. When it answers false, `start()` never calls `observe`, the state stays unknown and `onDiagnostic` receives `unavailable`. A missing host is unavailable, not an error.
- **`observe(observer)`** registers synchronously and answers a synchronous cleanup. It may report a baseline at once, later, or never. A snapshot sent during `observe` is held until `start()` owns the cleanup, then committed.
- **Complete snapshots.** Every `observer.next` carries both `phase` and `interaction`. Duplicates are fine; the core drops them. `background` always has `interaction: "unavailable"`.
- **Order.** Report observations in the order the source delivered them, and never let a baseline read overwrite a newer event: subscribe first, then read.
- **Errors only report.** `observer.error(error)` changes no state; it reaches `onError` with the origin `adapter`. When evidence becomes unusable, first send a snapshot with those fields `unknown`, then the error.
- **Cleanup** removes only this observation's own subscriptions, synchronously and idempotently, and silences its callbacks. One adapter object can serve two Pulses, so every `observe` call keeps its own state in its closure.

The core drops callbacks after cleanup on its own, but a conforming adapter is silent anyway.

### Map host statuses with an exhaustive table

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

`satisfies Record` over the host's status union fails to compile when the host adds a status. A status that carries no evidence maps to `unknown`, never to a guess.

### Prove the adapter with the conformance suite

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

`testLifecycleAdapter(createHarness)` needs no test runner. It runs eight checks, each against a fresh harness: availability, no host subscription before `start()`, a valid foreground baseline with no transition, the background and foreground mapping, cleanup that removes every subscription, independent observations, idempotent cleanup and silence after cleanup. An error reported while a check's Pulse runs fails that check. It answers `{ passed }` or throws one error naming every failed check, and calls each harness's `disposeHost()` even after a failure.

The harness's host starts in foreground; `settle()` resolves once the host delivered everything it queued (an `async () => {}` for a synchronous host); `subscriptionCount()` counts the subscriptions the adapter installed, 0 before any observation. Run the suite against a real host where one is available: passing it against a fake proves nothing about a device.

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

A change between the read and the subscription is lost, and Pulse stays on the stale baseline until the next change. Subscribe first, read second, and skip the baseline when an event already arrived, as in Setup. Source: docs/custom-adapters.md#the-contract.

### HIGH: Background with interaction available or unknown

`{ phase: "background", interaction: "available" }` type-checks, but the core publishes `UNKNOWN_LIFECYCLE_STATE` instead and reports `INVALID_OBSERVATION` to `onError`; the conformance suite fails it as an invalid snapshot. Background is always `interaction: "unavailable"`. Source: src/utils/internal/intake/readObservation.ts.

### HIGH: Removing listeners the adapter did not add

A cleanup that calls the host's `removeAllListeners()` or clears a shared list also removes the application's own listeners and the other Pulse's. Keep each subscription's remover and call only those. Source: docs/custom-adapters.md#the-contract.

### HIGH: Importing the platform at module scope

An adapter module that imports an SDK or native module runs it on import, everywhere the adapter's package is imported, servers included. Take the host as an option and let the application import it. Source: docs/custom-adapters.md#the-contract.

### MEDIUM: Throwing when the host is missing

A missing host answered by a throw in `observe` becomes `START_FAILED`, and that Pulse can never start. Answer `available()` false instead: the state stays unknown and the diagnostic says why. Throw only for a host that is present but broken. Source: src/utils/Pulse.ts.

### MEDIUM: Asynchronous registration or cleanup

`observe` must answer its cleanup synchronously; an `async observe` does not compile against `LifecycleAdapter`. A host whose listener registration resolves later cannot honor a synchronous cleanup; this is one reason Capacitor's `App` plugin has no adapter. Prefer a synchronous host API, or `browser()` when the host is a web view. Source: src/types/LifecycleAdapter.ts, docs/decisions.md#adapters-left-out.

### MEDIUM: Sending the error before the unknown snapshot

When a reading fails, send the snapshot with that field `unknown` first and the error second, so a report never outlives the evidence it explains. An error alone leaves the last known value in place. Source: src/types/LifecycleObserver.ts.

## Completion

- `testLifecycleAdapter` passes all eight checks against the fake host, and against a real host where one is available.
- `available()` answers false without throwing where the host is missing.
- Every snapshot the adapter sends is complete, and background always carries `interaction: "unavailable"`.
- Two Pulses over one adapter object keep independent subscriptions, and disposing one leaves the other running.
