---
name: migrate-to-pulse
description: "Use when replacing hand-written lifecycle code with Pulse (@priemskiyyy/pulse): React Native AppState.addEventListener('change') handlers and useAppState hooks, the appState.current.match(/inactive|background/) return check, document visibilitychange listeners and document.hidden or visibilityState checks, window focus and blur refetch listeners, and pagehide handlers; mapping each to state.subscribe or on(), moving listeners out of components into one Pulse the application starts, and keeping or deliberately changing behavior for iOS inactive, focus-only changes and unknown."
metadata:
  purpose: "Teach a migration that replaces every direct lifecycle listener with one bootstrap-owned Pulse, maps each old check to the snapshot or a transition, and makes each behavior difference (iOS inactive, focus-only changes, the first state, unknown) an explicit decision instead of an accident."
  type: lifecycle
  library: "@priemskiyyy/pulse"
  library_version: "0.1.0"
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

## Setup

1. **Inventory.** Search for `AppState.addEventListener`, `AppState.currentState`, `visibilitychange`, `document.hidden`, `visibilityState`, `addEventListener("focus"`, `addEventListener("blur"`, `pagehide`, `pageshow`, `beforeunload` and `freeze`, and for custom hooks such as `useAppState` or `usePageVisibility`. Each hit is either a state read, an edge handler or a save-on-exit handler.
2. **Create the Pulse** in one module with the adapter for each platform (browser-adapter, react-native-adapter), and call `start()` once from bootstrap code.
3. **Replace each hit** using the table below, and delete the old listener in the same change.
4. **Write down each behavior difference** the table marks, as a code comment or in the change description, so it is a decision.
5. **Check:** the inventory search finds no lifecycle listener outside Pulse.

| Old code                                             | With Pulse                                    | Behavior difference                                                      |
| ---------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------ |
| `AppState.currentState === "active"`                 | `pulse.state.get().phase === "foreground"`    | iOS `inactive` is foreground too; Android interaction can be `unknown`   |
| `change` to `active` from `inactive` or `background` | `pulse.on("foreground", …)`                   | iOS `inactive` to `active` is no event                                   |
| `change` to `background`                             | `pulse.on("background", …)`                   | no event when the previous state was unknown                             |
| `document.hidden`, `visibilityState === "hidden"`    | `pulse.state.get().phase === "background"`    | `pagehide` holds background until `pageshow`; prerendering is background |
| `visibilitychange` to `visible`                      | `pulse.on("foreground", …)`                   | one event per restore, however many signals announce it                  |
| `window` `focus` and `blur`                          | `interaction` through `pulse.state.subscribe` | focus moving between controls or into an iframe changes nothing          |
| `useAppState()`, `usePageVisibility()`               | `useLifecycle()` from the binding             | reads unknown on the server and while hydrating                          |
| `pagehide`, `beforeunload` or `background` save      | persist as the application changes            | no event is a guaranteed exit hook                                       |

## Core Patterns

### Replace the AppState return check

Wrong:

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

Correct, in the module that boots the app:

```ts
import { refreshConversations } from "src/conversations";
import { pulse } from "src/lifecycle";

pulse.on("foreground", refreshConversations);
pulse.start();
```

The old check also fires when an iOS interruption ends (`inactive` to `active`: Notification Center, an incoming call); Pulse's `foreground` event does not, because the app never left the foreground. When the refresh must also run after an interruption, follow `interaction` becoming `available` with `state.subscribe` instead. The hook goes away: a refresh is app-wide, so it subscribes once at bootstrap instead of once per mounted component, and keeps working when that component unmounts. A reaction that belongs to one screen subscribes in one effect in that screen (react-lifecycle).

### Replace visibility listeners in services

Wrong:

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

Correct:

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

`observeForegroundEligibility` is the helper from lifecycle-integrations, copied into the application. The old code ran whenever the document was not hidden; the new one runs only in a known foreground, so it waits for `start()` and stays paused wherever the state is unknown. That is the recommended policy; when the old behavior is required, follow `phase !== "background"` instead and say so. The timer no longer ticks in background, and an interaction-only change does not restart it.

### Replace a component hook with the binding

```tsx
import { useLifecycle } from "@priemskiyyy/pulse-react";

export const AwayBanner = () => {
  const { phase } = useLifecycle();

  return phase === "background" ? <p>Paused while in background</p> : null;
};
```

A hand-written `useAppState` that kept `useState(AppState.currentState)` and its own listener becomes `useLifecycle()`: one shared observation, frozen snapshots, and unknown on the server. Vue, Solid and Svelte have the same names with their own shapes (vue-lifecycle, solid-lifecycle, svelte-lifecycle).

## Common Mistakes

### HIGH: Keeping the old listener beside Pulse

A `visibilitychange` or `AppState` listener left in place next to `pulse.on("foreground", refetch)` runs the work twice and keeps the old policy alive in one corner of the app. Delete each old listener in the same change that adds its replacement. Source: README.md#why-not-use-appstate-or-visibilitychange-directly.

### HIGH: Translating "not active" into `phase !== "foreground"` everywhere

`AppState` code that treated anything but `active` as gone becomes code that treats `unknown` as gone: before `start()`, on the web build with the native adapter, or on an unmapped status. Map `background` to `phase === "background"`, and decide separately what `unknown` means. Source: docs/states-and-transitions.md#two-fields.

### HIGH: Changing iOS inactive behavior silently

Old code that paused on `inactive` paused for Notification Center and incoming calls; with Pulse that is `foreground` with `interaction: "unavailable"` and no transition. Keep the old behavior by following interaction, or drop it on purpose, and record which. Source: src/adapters/react-native/utils/constants/classifications.ts.

### HIGH: A new Pulse in every migrated component

Replacing each component's `AppState.addEventListener` with its own `new Pulse(...)` and `start()` multiplies host listeners and leaves instances nobody disposes. Create one Pulse, start it at bootstrap, and read it through the binding or `usePulse()`. Source: docs/getting-started.md.

### MEDIUM: Migrating save-on-exit handlers into `on("background")`

A `beforeunload` or `pagehide` save moved into a `background` listener is still not guaranteed to finish, and Pulse holds background across `pagehide` without announcing an exit. Persist as the application changes instead. Source: docs/getting-started.md#async-work-is-yours, docs/browser.md#limits.

### MEDIUM: Keeping `typeof document` guards

The browser adapter reads nothing until `start()` and is unavailable on a server, so a guard around the Pulse or its readers only adds null checks. Source: src/adapters/browser/browser.ts.

## Completion

- The inventory search finds no `AppState`, `visibilitychange`, `document.hidden`, window `focus` or `blur` lifecycle listener outside Pulse.
- One Pulse exists per host, started once at bootstrap; components use the binding.
- Every behavior difference in the table that applies to the codebase is written down as kept or changed.
- The app's lifecycle-dependent features behave the same on a tab switch, an app switch and a return, apart from the recorded differences.
