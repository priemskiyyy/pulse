---
name: lifecycle-integrations
description: "Use when making app work follow the lifecycle with @priemskiyyy/pulse: pausing polling, sockets or timers while the app is in background, refreshing data when the user comes back, driving TanStack Query focus from the app state, or deciding what an unknown state means for a service. Not for creating or starting the Pulse (pulse-runtime) or reacting inside components (react-lifecycle, vue-lifecycle, solid-lifecycle, svelte-lifecycle)."
metadata:
  purpose: "Teach services to follow the lifecycle with their own explicit policy: reconcile with the current state at once and on every change, react to transitions only for edges, keep unknown distinct from background, own every subscription they create, and never treat the away estimate as a security or billing signal."
  type: core
  library: "@priemskiyyy/pulse"
  library_version: "0.1.1"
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

This skill builds on pulse-runtime; read it first for the snapshot, the transitions and ownership. Pulse reports what the host observed and decides nothing. Every service that pauses, resumes or refreshes owns its policy, including what `unknown` means, and owns the subscriptions it creates.

## Rules

- Subscribe app-wide reactions once, in the entry module, outside any component (see Drive TanStack Query focus from the phase).
- Pause and resume work by reconciling with the current state at once and on every change, never from transitions alone (see Pause and resume work with the phase).
- Refresh on return with `pulse.on("foreground")`, and read a `null` away time as unknown, never as zero (see Refresh after a return to foreground).
- Catch every promise a listener starts; Pulse neither awaits nor catches it (see Refresh after a return to foreground).
- Write down what `unknown` and interaction-only changes mean for each service (see Write the unknown policy down).
- Never use `observedAway` for session expiry, authorization or billing (see Common Mistakes).

## Setup

The helpers below are application code, compiled and tested in the repository's `examples/shared/recipes`. They are not exports of `@priemskiyyy/pulse`: copy the one you need into the application.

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

- Foreground is eligible; background and unknown are not.
- `apply` runs at once with the current state, then only when eligibility changes, so a service that attaches late needs no replayed event.
- It accepts a `LifecycleSource`, the structural `{ state }` a `Pulse` satisfies, so tests can pass any source.
- It never starts the Pulse.

## Core Patterns

### Pause and resume work with the phase

Use this when polling, a socket, an animation loop or a sync engine should run only in foreground.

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

- The same shape pauses a socket, an animation loop or a sync engine.
- The returned function stops both the subscription and the work, and its owner calls it.
- Pulse schedules nothing: timers belong to the service.

### Refresh after a return to foreground

Use this when data should refresh once the user comes back after being away long enough.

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

- `observedAway` is `null` when the departure was not observed: a background baseline, an unknown phase between, or a failed clock. A `null` away time means "unknown", never zero, and this policy refreshes then.
- Unknown straight to foreground is no event, also after background, so this policy does not run then. When a host can lose track, for example after a failed reading, and the data has to be fresh once it is back, subscribe to `state` as well and decide what that entry means.
- A rapid background, foreground, background, foreground sequence is two foreground events, in order. Deduplicate or cancel in-flight work in the service.
- Pulse neither awaits nor catches the promise, and a background event does not keep JavaScript running.

### Drive TanStack Query focus from the phase

Use this when the app uses TanStack Query and its refetch on focus should follow the app state.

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

- Query's focus follows the phase. A browser focus-only change, iOS `inactive` and the Android notification drawer leave Query focused.
- Install it once, at bootstrap: the focus manager is a singleton that replaces its setup, and nothing restores the one before.
- Query already refetches stale queries when it regains focus, so do not also refetch on every foreground event. Connectivity belongs to `onlineManager`, never to the phase.
- `@tanstack/react-query` re-exports the same `focusManager` singleton.

### Write the unknown policy down

Use this when a service follows interaction, or when unknown should mean something other than paused.

```ts
import type { InteractionState } from "@priemskiyyy/pulse";

import { pulse } from "src/lifecycle";

const PAUSES_MEDIA = {
  available: false,
  unavailable: true,
  unknown: false,
} satisfies Record<InteractionState, boolean>;

export const pauseOnInterruption = (media: HTMLMediaElement) => {
  const apply = () => {
    if (!PAUSES_MEDIA[pulse.state.get().interaction]) {
      return;
    }

    media.pause();
  };

  apply();

  return pulse.state.subscribe(apply);
};
```

| Service                          | Follows                                    | Unknown means                |
| -------------------------------- | ------------------------------------------ | ---------------------------- |
| Polling, sockets, sync           | Runs only while the phase is foreground    | Paused                       |
| Query focus                      | Focused only while the phase is foreground | Unfocused                    |
| Pausing media on an interruption | Pauses when interaction is unavailable     | Keeps playing                |
| Refresh on return                | The foreground event                       | A `null` away time refreshes |

- Background is not a logout, unknown is not offline, and a focus-only change is not leaving.
- A service that needs interaction reads `state.subscribe`, because interaction changes are never transitions.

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

Correct:

```ts
import { pulse } from "src/lifecycle";

export const checkSessionOnReturn = (checkSession: () => Promise<void>) =>
  pulse.on("foreground", () => {
    checkSession().catch((error: unknown) =>
      console.warn("Session check failed", error),
    );
  });
```

`observedAway` is an estimate from a clock the device controls. The lock silently never fires when the departure was not observed or the clock was set back, which make `observedAway` `null`, or when the app reloaded or relaunched, which starts a new Pulse with no departure to pair. Enforce session expiry on the server, and use the away time only for user-experience choices such as refreshing. Source: docs/states-and-transitions.md#observed-away-time.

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

The first known state is a baseline, not an event, and events never replay. So the transition-only version never resumes at launch and never pauses a service that attached while the app was already in background. Source: docs/recipes.md#foreground-eligibility.

### HIGH: Treating unknown as background or offline

Wrong:

```ts
import { pulse } from "src/lifecycle";

export const followConnectivity = (showOffline: (offline: boolean) => void) =>
  pulse.state.subscribe(() => {
    showOffline(pulse.state.get().phase !== "foreground");
  });
```

Correct:

```ts
import { onlineManager } from "@tanstack/query-core";

export const followConnectivity = (showOffline: (offline: boolean) => void) => {
  showOffline(!onlineManager.isOnline());

  return onlineManager.subscribe((online) => showOffline(!online));
};
```

Unknown is the state before `start()`, on a server, with an unavailable adapter and after unmapped platform statuses. Logging out, clearing caches or showing "offline" on `phase !== "foreground"` acts on missing evidence; name the policy per service, as in the table above. Source: docs/recipes.md#other-services.

### HIGH: Refetching on every foreground event on top of Query focus

Wrong:

```ts
import type { QueryClient } from "@tanstack/query-core";

import { pulse } from "src/lifecycle";

export const refetchOnReturn = (queryClient: QueryClient) =>
  pulse.on("foreground", () => {
    queryClient
      .invalidateQueries()
      .catch((error: unknown) => console.warn("Refetch failed", error));
  });
```

Correct:

```ts
import { focusManager } from "@tanstack/query-core";

import { installPulseQueryFocus } from "src/installPulseQueryFocus";
import { pulse } from "src/lifecycle";

installPulseQueryFocus(pulse, focusManager);
```

With the focus manager driven by Pulse, Query refetches stale queries when focus returns. The extra invalidation refetches every active query on each return, fresh ones included, so `staleTime` no longer limits refetching; where both ask for the same query at once, Query sends one request. Source: docs/recipes.md#tanstack-query-focus.

### HIGH: Saving or flushing state only on background

Wrong:

```ts
import { pulse } from "src/lifecycle";

export const saveOnBackground = (save: () => Promise<void>) =>
  pulse.on("background", () => {
    save().catch((error: unknown) => console.warn("Save failed", error));
  });
```

Correct:

```ts
export const updateDraft = (text: string) => {
  localStorage.setItem("draft", text);
};
```

A background event can be the last JavaScript that runs, and work it starts may never finish. Persist as the application changes; a background flush is a best effort, not a guarantee. Source: src/types/BackgroundEvent.ts, docs/getting-started.md#async-work-is-yours.

### MEDIUM: Importing the recipes from the package

`observeForegroundEligibility` and `installPulseQueryFocus` are not exported by `@priemskiyyy/pulse`, so an import of them fails to resolve. Copy them into the application, as above. Source: docs/recipes.md.

### MEDIUM: Installing the Query focus bridge more than once

`focusManager.setEventListener` replaces the previous setup, and nothing restores the one before. Installing from a component or per screen leaves the last installer in charge. Install once at bootstrap. Source: examples/shared/recipes/installPulseQueryFocus.ts.

## Completion

- Every service that pauses or resumes work applies the current state when it attaches, then follows changes. If one only listens to `on()`, move it to `observeForegroundEligibility` or call its reaction once before subscribing.
- Each service's policy for `unknown` and for interaction-only changes is explicit in code. If a check reads `phase !== "foreground"` without a stated policy, name the policy as in the table above.
- Each service that keeps in step with the lifecycle holds against `attack` from `@priemskiyyy/pulse/testing`, with its policy as the `check`. The test-lifecycle skill shows how. If it fails, the numbered story in the error is the case that the service forgot.
- Calling a service's stop function stops its subscription and the work it started: switching tabs afterwards triggers nothing. If work continues, return one function that stops both.
- A search for `setEventListener` finds one call, at bootstrap. Move any call from a component or screen to the entry module.
- A search for `observedAway` finds no authorization, session expiry or billing decision. Move such a decision to the server.
