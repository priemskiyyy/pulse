---
name: migrate-to-pulse
description: "Use when replacing hand-written lifecycle code with @priemskiyyy/pulse: React Native AppState listeners and useAppState hooks, document visibilitychange or document.hidden checks, window focus and blur refetch listeners, or pagehide and beforeunload saves, and deciding which behavior changes to keep. Not for an app without such code (pulse-runtime) or services built on Pulse from the start (lifecycle-integrations)."
metadata:
  purpose: "Teach a migration that replaces every direct lifecycle listener with one bootstrap-owned Pulse, maps each old check to the snapshot or a transition, and makes each behavior difference (iOS inactive, focus-only changes, the first state, unknown) an explicit decision instead of an accident."
  type: lifecycle
  library: "@priemskiyyy/pulse"
  library_version: "0.1.1"
sources:
  - src/utils/Pulse.ts
  - src/adapters/react-native/utils/constants/classifications.ts
  - src/adapters/browser/utils/sampleDocument.ts
  - priemskiyyy/pulse:README.md
  - priemskiyyy/pulse:docs/states-and-transitions.md
  - priemskiyyy/pulse:docs/react-native.md
  - priemskiyyy/pulse:docs/browser.md
requires:
  - pulse-runtime
  - lifecycle-integrations
---

# Migrating to Pulse

This skill builds on pulse-runtime and lifecycle-integrations; read them first. The migration replaces every direct lifecycle listener with subscriptions to one Pulse that the application creates and starts once. The bindings (react-lifecycle and its Vue, Solid and Svelte siblings) replace per-component hooks.

## Rules

- Inventory every lifecycle listener first, and delete each old listener in the same change that replaces it (see Setup).
- Create one Pulse and start it once at bootstrap, never one per migrated component (see Setup).
- Move app-wide reactions, such as a refresh on return, to the entry module instead of a component hook (see Replace the AppState return check).
- Replace visibility checks in services with `observeForegroundEligibility` (see Replace visibility listeners in services).
- Replace `useAppState` and `usePageVisibility` with the binding's `useLifecycle()` (see Replace a component hook with the binding).
- Record each behavior difference as kept or changed (see Setup).

## Setup

1. **Inventory.** Search for the terms below. Each hit is a state read, an edge handler or a save-on-exit handler.
2. **Create the Pulse** in one module with the adapter for each platform (browser-adapter, react-native-adapter), and call `start()` once from bootstrap code.
3. **Replace each hit** using the table below, and delete the old listener in the same change.
4. **Write down each behavior difference** the table marks, as a code comment or in the change description, so it is a decision.
5. **Check:** the inventory search finds no lifecycle listener outside Pulse.

The inventory terms:

- `AppState.addEventListener` and `AppState.currentState`
- `visibilitychange`, `document.hidden` and `visibilityState`
- `addEventListener("focus"` and `addEventListener("blur"`
- `pagehide` and `pageshow`
- `beforeunload` and `freeze`
- Custom hooks such as `useAppState` or `usePageVisibility`

| Old code                                             | With Pulse                                    | Behavior difference                                                      |
| ---------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------ |
| `AppState.currentState === "active"`                 | `pulse.state.get().phase === "foreground"`    | iOS `inactive` is foreground too; Android interaction can be `unknown`   |
| `change` to `active` from `inactive` or `background` | `pulse.on("foreground", …)`                   | iOS `inactive` to `active` is no event                                   |
| `change` to `background`                             | `pulse.on("background", …)`                   | No event when the previous state was unknown                             |
| `document.hidden`, `visibilityState === "hidden"`    | `pulse.state.get().phase === "background"`    | `pagehide` holds background until `pageshow`; prerendering is background |
| `visibilitychange` to `visible`                      | `pulse.on("foreground", …)`                   | One event per restore, however many signals announce it                  |
| `window` `focus` and `blur`                          | `interaction` through `pulse.state.subscribe` | Focus moving between controls or into an iframe changes nothing          |
| `useAppState()`, `usePageVisibility()`               | `useLifecycle()` from the binding             | Reads unknown on the server and while hydrating                          |
| `pagehide`, `beforeunload` or `background` save      | Persist as the application changes            | No event is a guaranteed exit hook                                       |

## Core Patterns

### Replace the AppState return check

Use this when a hook refreshes data when `AppState` moves back to `active`.

Before:

```tsx
import { useEffect, useRef } from "react";
import { AppState } from "react-native";

export const useRefreshOnReturn = (refresh: () => void) => {
  const appState = useRef(AppState.currentState);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (appState.current.match(/inactive|background/) && next === "active") {
        refresh();
      }

      appState.current = next;
    });

    return () => subscription.remove();
  }, [refresh]);
};
```

After, in the module that boots the app:

```ts
import { refreshConversations } from "src/conversations";
import { pulse } from "src/lifecycle";

pulse.on("foreground", refreshConversations);
pulse.start();
```

- The old check also fires when an iOS interruption ends (`inactive` to `active`: Notification Center, an incoming call). Pulse's `foreground` event does not, because the app never left the foreground.
- When the refresh must also run after an interruption, follow `interaction` becoming `available` with `state.subscribe` instead.
- The hook goes away: a refresh is app-wide, so it subscribes once at bootstrap instead of once per mounted component, and keeps working when that component unmounts.
- A reaction that belongs to one screen subscribes in one effect in that screen (react-lifecycle).

### Replace visibility listeners in services

Use this when a service polls or refreshes and checks `document.hidden` or listens to `visibilitychange`.

Before:

```ts
export const startPolling = (poll: () => void) => {
  const timer = setInterval(() => {
    if (document.hidden) {
      return;
    }

    poll();
  }, 30_000);

  const handleVisibilityChange = () => {
    if (document.visibilityState === "visible") {
      poll();
    }
  };

  document.addEventListener("visibilitychange", handleVisibilityChange);

  return () => {
    clearInterval(timer);
    document.removeEventListener("visibilitychange", handleVisibilityChange);
  };
};
```

After:

```ts
import { pulse } from "src/lifecycle";
import { observeForegroundEligibility } from "src/observeForegroundEligibility";

export const startPolling = (poll: () => void) => {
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

    if (!eligible) {
      return;
    }

    poll();
    timer = setInterval(poll, 30_000);
  });

  return () => {
    stopObserving();
    stopTimer();
  };
};
```

- `observeForegroundEligibility` is the helper from lifecycle-integrations, copied into the application.
- The old code ran whenever the document was not hidden. The new one runs only in a known foreground, so it waits for `start()` and stays paused wherever the state is unknown.
- That is the recommended policy. When the old behavior is required, follow `phase !== "background"` instead and say so.
- The timer no longer ticks in background, and an interaction-only change does not restart it.

### Replace a component hook with the binding

Use this when a component reads a hand-written `useAppState` or `usePageVisibility` hook to render.

```tsx
import { useLifecycle } from "@priemskiyyy/pulse-react";

export const AwayBanner = () => {
  const isInBackground = useLifecycle().phase === "background";

  return isInBackground ? <p>Paused while in background</p> : null;
};
```

- A hand-written `useAppState` that kept `useState(AppState.currentState)` and its own listener becomes `useLifecycle()`.
- That gives one shared observation, frozen snapshots, and unknown on the server.
- Vue, Solid and Svelte have the same names with their own shapes (vue-lifecycle, solid-lifecycle, svelte-lifecycle).

## Common Mistakes

### HIGH: Keeping the old listener beside Pulse

Wrong:

```ts
import { refreshConversations } from "src/conversations";
import { pulse } from "src/lifecycle";

pulse.on("foreground", refreshConversations);

document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    refreshConversations();
  }
});
```

Correct:

```ts
import { refreshConversations } from "src/conversations";
import { pulse } from "src/lifecycle";

pulse.on("foreground", refreshConversations);
```

The leftover listener runs the work twice and keeps the old policy alive in one corner of the app. Delete each old listener in the same change that adds its replacement. Source: README.md#why-not-use-appstate-or-visibilitychange-directly.

### HIGH: Translating "not active" into `phase !== "foreground"` everywhere

Wrong:

```ts
import { pulse } from "src/lifecycle";

export const isAway = () => pulse.state.get().phase !== "foreground";
```

Correct:

```ts
import { pulse } from "src/lifecycle";

export const isInBackground = () => pulse.state.get().phase === "background";
```

`AppState` code that treated anything but `active` as gone becomes code that treats `unknown` as gone: before `start()`, on the web build with the native adapter, or on an unmapped status. Map `background` to `phase === "background"`, and decide separately what `unknown` means. Source: docs/states-and-transitions.md#two-fields.

### HIGH: Changing iOS inactive behavior silently

Wrong:

```ts
import { pulse } from "src/lifecycle";

export const pauseWhenAway = (pausePlayback: () => void) =>
  pulse.on("background", pausePlayback);
```

Correct, keeping the old pause on interruptions:

```ts
import { pulse } from "src/lifecycle";

export const pauseWhenInterrupted = (pausePlayback: () => void) => {
  const apply = () => {
    const isInterrupted = pulse.state.get().interaction === "unavailable";

    if (!isInterrupted) {
      return;
    }

    pausePlayback();
  };

  apply();

  return pulse.state.subscribe(apply);
};
```

Old code that paused on `inactive` paused for Notification Center and incoming calls; with Pulse that is `foreground` with `interaction: "unavailable"` and no transition. Keep the old behavior by following interaction, or drop it on purpose, and record which. Source: src/adapters/react-native/utils/constants/classifications.ts.

### HIGH: A new Pulse in every migrated component

Wrong:

```ts
import { Pulse } from "@priemskiyyy/pulse";
import { browser } from "@priemskiyyy/pulse/browser";

import { refreshConversations } from "src/conversations";

export const watchConversations = () => {
  const pulse = new Pulse({ adapter: browser() });

  pulse.start();

  return pulse.on("foreground", refreshConversations);
};
```

Correct:

```ts
import { refreshConversations } from "src/conversations";
import { pulse } from "src/lifecycle";

export const watchConversations = () =>
  pulse.on("foreground", refreshConversations);
```

Replacing each component's `AppState.addEventListener` with its own `new Pulse(...)` and `start()` multiplies host listeners and leaves instances nobody disposes. Create one Pulse, start it at bootstrap, and read it through the binding or `usePulse()`. Source: docs/getting-started.md.

### MEDIUM: Migrating save-on-exit handlers into `on("background")`

A `beforeunload` or `pagehide` save moved into a `background` listener is still not guaranteed to finish. Pulse also holds background across `pagehide` without announcing an exit. Persist as the application changes instead. Source: docs/getting-started.md#async-work-is-yours, docs/browser.md#limits.

### MEDIUM: Keeping `typeof document` guards

The browser adapter reads nothing until `start()` and is unavailable on a server, so a guard around the Pulse or its readers only adds null checks. Source: src/adapters/browser/browser.ts.

## Completion

- The inventory search finds no `AppState`, `visibilitychange`, `document.hidden`, window focus or blur lifecycle listener outside Pulse. Replace or delete each hit that remains.
- A search for `new Pulse(` finds one call per host, started once at bootstrap, and components use the binding. Move any other instance's readers to the shared Pulse.
- Every behavior difference in the table that applies to the codebase is written down as kept or changed. Add the missing ones to the change description.
- The app's lifecycle-dependent features behave the same on a tab switch, an app switch and a return, apart from the recorded differences. If one differs without a record, decide and record it.
