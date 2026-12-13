---
name: lifecycle-integrations
description: "Use when making application work follow the app lifecycle with Pulse (@priemskiyyy/pulse): pausing and resuming polling, sockets or timers in background, refreshing data when the app comes back to foreground, wiring TanStack Query's focusManager to Pulse, deciding what unknown and interaction-only changes mean for a service, reconciling a service that attaches late with the current state instead of waiting for an event, async work in transition listeners, and why observedAway is no session timeout, authorization or billing signal. Not for creating or starting the Pulse (pulse-runtime) or components (the framework binding skills)."
metadata:
  purpose: "Teach services to follow the lifecycle with their own explicit policy: reconcile with the current state at once and on every change, react to transitions only for edges, keep unknown distinct from background, own every subscription they create, and never treat the away estimate as a security or billing signal."
  type: core
  library: "@priemskiyyy/pulse"
  library_version: "0.1.0"
sources:
  - src/types/LifecycleSource.ts
  - src/types/ObservableValue.ts
  - src/types/ForegroundEvent.ts
  - priemskiyyy/pulse:docs/recipes.md
  - priemskiyyy/pulse:examples/shared/recipes/observeForegroundEligibility.ts
  - priemskiyyy/pulse:examples/shared/recipes/installPulseQueryFocus.ts
  - priemskiyyy/pulse:docs/states-and-transitions.md
requires:
  - pulse-runtime
---

# Making work follow the lifecycle

This skill builds on pulse-runtime; read it first for the snapshot, the transitions and ownership. Pulse reports what the host observed and decides nothing: every service that pauses, resumes or refreshes owns its policy, including what `unknown` means, and owns the subscriptions it creates.

## Setup

The helpers below are application code, compiled and tested in the repository's `examples/shared/recipes`; they are not exports of `@priemskiyyy/pulse`. Copy the one you need into the application.

```ts
// src/observeForegroundEligibility.ts
import type { LifecycleSource } from "@priemskiyyy/pulse";

export const observeForegroundEligibility = (
  source: LifecycleSource,
  apply: (eligible: boolean) => void,
) => {
  let closed = false;
  let previous: boolean | null = null;

  const handleChange = () => {
    if (closed) {
      return;
    }

    const eligible = source.state.get().phase === "foreground";

    if (eligible === previous) {
      return;
    }

    previous = eligible;
    apply(eligible);
  };

  const unsubscribe = source.state.subscribe(handleChange);

  try {
    handleChange();
  } catch (error) {
    closed = true;
    unsubscribe();
    throw error;
  }

  return () => {
    if (closed) {
      return;
    }

    closed = true;
    unsubscribe();
  };
};
```

Foreground is eligible; background and unknown are not. `apply` runs at once with the current state, then only when eligibility changes, so a service that attaches late needs no replayed event. It accepts a `LifecycleSource`, the structural `{ state }` a `Pulse` satisfies, so tests can pass any source. It never starts the Pulse.

## Core Patterns

### Pause and resume work with the phase

```ts
import { pulse } from "src/lifecycle";
import { observeForegroundEligibility } from "src/observeForegroundEligibility";

export const startPolling = (poll: () => void, intervalMs: number) => {
  let timer: ReturnType<typeof setInterval> | null = null;

  const stopTimer = () => {
    if (timer === null) {
      return;
    }

    clearInterval(timer);
    timer = null;
  };

  const stopObserving = observeForegroundEligibility(pulse, (eligible) => {
    stopTimer();

    if (eligible) {
      timer = setInterval(poll, intervalMs);
    }
  });

  return () => {
    stopObserving();
    stopTimer();
  };
};
```

The same shape pauses a socket, an animation loop or a sync engine. The returned function stops both the subscription and the work, and its owner calls it. Pulse schedules nothing: timers belong to the service.

### Refresh after a return to foreground

```ts
import { pulse } from "src/lifecycle";

export const refreshWhenStale = (
  refresh: () => Promise<void>,
  staleAfterMs: number,
) =>
  pulse.on("foreground", (event) => {
    if (event.observedAway !== null && event.observedAway < staleAfterMs) {
      return;
    }

    refresh().catch((error: unknown) => console.warn("Refresh failed", error));
  });
```

`observedAway` is `null` when the departure was not observed (a background baseline, an unknown phase between, a failed clock), so a `null` away time means "unknown", never zero; this policy refreshes then. A rapid `background`, `foreground`, `background`, `foreground` is two foreground events, in order: deduplicate or cancel in-flight work in the service. Pulse neither awaits nor catches the promise, and a background event does not keep JavaScript running.

### Drive TanStack Query focus from the phase

```ts
// src/installPulseQueryFocus.ts
import type { LifecycleSource } from "@priemskiyyy/pulse";
import type { FocusManager } from "@tanstack/query-core";

import { observeForegroundEligibility } from "src/observeForegroundEligibility";

export const installPulseQueryFocus = (
  source: LifecycleSource,
  manager: Pick<FocusManager, "setEventListener">,
) => {
  manager.setEventListener((setFocused) =>
    observeForegroundEligibility(source, setFocused),
  );
};
```

```ts
// src/bootstrap.ts
import { focusManager } from "@tanstack/query-core";

import { installPulseQueryFocus } from "src/installPulseQueryFocus";
import { pulse } from "src/lifecycle";

installPulseQueryFocus(pulse, focusManager);
pulse.start();
```

Query's focus follows the phase: a browser focus-only change, iOS `inactive` and the Android notification drawer leave Query focused. Install it once, at bootstrap: the focus manager is a singleton that replaces its setup, and nothing restores the one before. Query already refetches stale queries when it regains focus, so do not also refetch on every foreground event. Connectivity belongs to `onlineManager`, never to the phase. `@tanstack/react-query` re-exports the same `focusManager` singleton.

### Write the unknown policy down

| Service                          | Follows                           | Unknown means                  |
| -------------------------------- | --------------------------------- | ------------------------------ |
| Polling, sockets, sync           | phase: `foreground` runs          | paused                         |
| Query focus                      | phase: `foreground` is focused    | unfocused                      |
| Pausing media on an interruption | interaction: `unavailable` pauses | keeps playing                  |
| Refresh on return                | the `foreground` event            | `observedAway: null` refreshes |

Background is not a logout, unknown is not offline, and a focus-only change is not leaving. A service that needs interaction reads `state.subscribe`, because interaction changes are never transitions.

## Common Mistakes

### CRITICAL: `observedAway` as a session timeout, authorization or billing signal

Wrong:

```ts
import { pulse } from "src/lifecycle";

export const lockAfterAway = (lock: () => void) =>
  pulse.on("foreground", (event) => {
    if (event.observedAway !== null && event.observedAway > 15 * 60_000) {
      lock();
    }
  });
```

`observedAway` is an estimate from a clock the device controls. This lock silently never fires when the departure was not observed or the clock was set back, which make `observedAway` `null`, or when the app reloaded or relaunched, which starts a new Pulse with no departure to pair. Enforce session expiry on the server; use the away time only for user-experience choices such as refreshing. Source: docs/states-and-transitions.md#observed-away-time.

### HIGH: Starting work only from a transition

Wrong:

```ts
import { pulse } from "src/lifecycle";

export const startSync = (resume: () => void, pause: () => void) => {
  const stopForeground = pulse.on("foreground", resume);
  const stopBackground = pulse.on("background", pause);

  return () => {
    stopForeground();
    stopBackground();
  };
};
```

Correct:

```ts
import { pulse } from "src/lifecycle";
import { observeForegroundEligibility } from "src/observeForegroundEligibility";

export const startSync = (resume: () => void, pause: () => void) =>
  observeForegroundEligibility(pulse, (eligible) => {
    if (eligible) {
      resume();

      return;
    }

    pause();
  });
```

The first known state is a baseline, not an event, and events never replay, so the transition-only version never resumes at launch and never pauses a service that attached while the app was already in background. Source: docs/recipes.md#foreground-eligibility.

### HIGH: Treating unknown as background or offline

Unknown is the state before `start()`, on a server, with an unavailable adapter and after unmapped platform statuses. Logging out, clearing caches or showing "offline" on `phase !== "foreground"` acts on missing evidence. Name the policy per service, as in the table above. Source: docs/recipes.md#other-services.

### HIGH: Refetching on every foreground event on top of Query focus

With the focus manager driven by Pulse, Query refetches stale queries when focus returns. A foreground listener that also calls `invalidateQueries` refetches every active query on each return, fresh ones included, so `staleTime` no longer limits refetching; where both ask for the same query at once, Query sends one request. Source: docs/recipes.md#tanstack-query-focus.

### HIGH: Saving or flushing state only on background

A background event can be the last JavaScript that runs, and work it starts may never finish. Persist as the application changes; a background flush is a best effort, not a guarantee. Source: src/types/BackgroundEvent.ts, docs/getting-started.md#async-work-is-yours.

### MEDIUM: Importing the recipes from the package

`observeForegroundEligibility` and `installPulseQueryFocus` are not exported by `@priemskiyyy/pulse`; an import of them fails to resolve. Copy them into the application, as above. Source: docs/recipes.md.

### MEDIUM: Installing the Query focus bridge more than once

`focusManager.setEventListener` replaces the previous setup, and nothing restores the one before. Installing from a component or per screen leaves the last installer in charge. Install once at bootstrap. Source: examples/shared/recipes/installPulseQueryFocus.ts.

## Completion

- Every service reconciles with `pulse.state.get()` when it attaches, then follows changes; none waits for a first event.
- Each service's policy for `unknown` and for interaction-only changes is explicit in code.
- Every subscription a service creates is stopped by its owner, together with the work it started.
- No code reads `observedAway` for authorization, session expiry or billing.
