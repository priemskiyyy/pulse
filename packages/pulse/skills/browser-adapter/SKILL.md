---
name: browser-adapter
description: "Use when observing a web page or web view with @priemskiyyy/pulse/browser: setting up the browser adapter, rendering on a server, telling a hidden tab from an unfocused window, keeping one Pulse across the back and forward cache, handling prerendered or background-opened tabs, or watching an iframe's document. Not for iOS and Android builds (react-native-adapter) or replacing existing visibilitychange code (migrate-to-pulse)."
metadata:
  purpose: "Teach what the browser adapter observes and what it does not: visibility is the phase and window focus the interaction, pagehide holds background until pageshow so one Pulse survives the back/forward cache, a server render stays unknown, and no browser event is a guaranteed exit hook."
  type: core
  library: "@priemskiyyy/pulse"
  library_version: "0.1.1"
sources:
  - src/adapters/browser/browser.ts
  - src/adapters/browser/utils/sampleDocument.ts
  - src/adapters/browser/types/BrowserOptions.ts
  - priemskiyyy/pulse:docs/browser.md
  - priemskiyyy/pulse:docs/decisions.md
requires:
  - pulse-runtime
---

# Pulse in the browser

This skill builds on pulse-runtime; read it first for ownership, snapshots and transitions. `browser()` from `@priemskiyyy/pulse/browser` observes one document: its visibility is the phase and `document.hasFocus()` is the interaction.

## Rules

- Create the Pulse with `browser()` at module scope, with no `typeof window` guard (see Setup).
- Read leaving from the phase and focus from the interaction; a blurred window is still in foreground (see Tell focus from visibility).
- Never dispose on pagehide: one Pulse survives the back and forward cache (see Keep one Pulse across pagehide and the back and forward cache).
- Check `observedAway !== null` before treating a foreground event as a return (see Tell a return from a first entry).
- Persist as the app changes; no browser event is a guaranteed exit hook (see Common Mistakes: Saving state on background or pagehide).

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

- Creating the adapter reads nothing: the global `window` is resolved only when observation starts.
- The adapter is unavailable when there is no window (a server render) or the target is a detached frame. `start()` then observes nothing, `onDiagnostic` receives `unavailable`, and the state stays unknown.
- So the same module can be imported during server rendering without a `typeof window` guard.

| Document                                  | `phase`      | `interaction`     |
| ----------------------------------------- | ------------ | ----------------- |
| Visible, and `hasFocus()` answers true    | `foreground` | `available`       |
| Visible, and `hasFocus()` answers false   | `foreground` | `unavailable`     |
| Hidden, held by pagehide, or prerendering | `background` | `unavailable`     |
| Any other `visibilityState`               | `unknown`    | From `hasFocus()` |
| `visibilityState` throws                  | `unknown`    | From `hasFocus()` |
| `hasFocus()` throws while visible         | `foreground` | `unknown`         |

A getter that throws is reported through `onError` after the snapshot it left unknown. A throwing `prerendering` getter reads as not prerendering, so visibility and focus still decide the snapshot.

Every document is a page to this adapter, web views included:

| Host                                             | Adapter                                                                                   |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------- |
| A browser page or an Electron renderer           | `browser()`                                                                               |
| The web build of an Expo or React Native Web app | `browser()`, because React Native Web's `AppState` answers `active` when it does not know |
| A Capacitor WebView                              | Likely `browser()`, which no device trace has confirmed yet                               |
| The Electron main process or a Tauri window      | None: they describe desktop windows, not an application lifecycle                         |

## Core Patterns

### Keep one Pulse across pagehide and the back and forward cache

Use this when a page can be restored from the back and forward cache, which is any page by default.

```ts
window.addEventListener("pageshow", (event) => {
  if (event.persisted) {
    console.info("Restored from the back and forward cache");
  }
});
```

- Every `pagehide`, persisted or not, holds the phase at background until the next `pageshow`. While held, `resume`, `focus` and `visibilitychange` cannot declare foreground early.
- `pageshow` releases the hold and resamples, so a page restored hidden stays background until it is visible. A restore after an observed departure is at most one foreground event, however many signals announce it.
- A restored page keeps its JavaScript and its listeners, so the Pulse that was running keeps running. Never dispose on `pagehide`.
- When every departure signal was missed, a restore invents nothing. A service that must react to a restore itself reads `pageshow.persisted` directly, as above.

### Tell focus from visibility

Use this when code cares whether the window has focus, not whether the page is visible.

```ts
import type { InteractionState } from "@priemskiyyy/pulse";

import { pulse } from "src/lifecycle";

const FOCUSED = {
  available: true,
  unavailable: false,
  unknown: null,
} satisfies Record<InteractionState, boolean | null>;

export const followFocus = (apply: (focused: boolean | null) => void) => {
  const read = () => {
    apply(FOCUSED[pulse.state.get().interaction]);
  };

  read();

  return pulse.state.subscribe(read);
};
```

- A visible window that loses focus to another window, the devtools or a native dialog stays `foreground` with `interaction: "unavailable"`.
- That is a commit, not a transition: `state.subscribe` hears it, `on` does not.
- Focus moving between controls, or into an iframe, never changes interaction. Only the window's own focus and blur events resample.
- While something inside an iframe has the focus, the browser tells the page nothing when the user leaves for another window and comes back, so `interaction` can be old there. `phase` stays right. Do not gate anything on `interaction` in a page whose main content is an iframe.

### Observe another window's document

Use this when a same-origin iframe or another window needs its own lifecycle.

```ts
import { Pulse } from "@priemskiyyy/pulse";
import { browser } from "@priemskiyyy/pulse/browser";

export const observeFrame = (frame: HTMLIFrameElement) => {
  const target = frame.contentWindow;

  if (target === null) {
    return null;
  }

  const pulse = new Pulse({ adapter: browser({ target }) });

  pulse.start();

  return pulse;
};
```

- `browser({ target })` observes that window's own document, never a parent's.
- It can start before the frame has loaded. The empty document that every frame begins with leaves then, which is a `background` followed by a `foreground`.
- The owner of this Pulse disposes it when it removes the frame.
- The frame must be same-origin: reading a cross-origin frame's document throws, and `start()` turns that into `START_FAILED`.

### Tell a return from a first entry

Use this when code should only act when the user comes back after being away.

```ts
import { pulse } from "src/lifecycle";

export const welcomeBack = (show: (awayMs: number) => void) =>
  pulse.on("foreground", (event) => {
    if (event.observedAway === null) {
      return;
    }

    show(event.observedAway);
  });
```

- A positively prerendering document, or a tab opened in the background, starts with a background baseline.
- Its activation is a `foreground` event with `observedAway: null`, because no departure was observed. A foreground event is an entry, not proof of a return.
- `freeze` and `resume` only resample. A discarded or reloaded document starts a new Pulse with no history.

## Common Mistakes

### HIGH: Disposing or recreating the Pulse on pagehide

Wrong:

```ts
import { pulse } from "src/lifecycle";

window.addEventListener("pagehide", () => {
  pulse.dispose();
});
```

Correct, with no pagehide handler at all:

```ts
import { Pulse } from "@priemskiyyy/pulse";
import { browser } from "@priemskiyyy/pulse/browser";

export const pulse = new Pulse({ adapter: browser() });
```

The same document can come back from the back and forward cache with its listeners intact, and a disposed Pulse cannot start again. The adapter already holds background from `pagehide` to `pageshow`. Source: docs/browser.md#pagehide-and-pageshow.

### HIGH: Saving state on background or pagehide

Wrong:

```ts
import { pulse } from "src/lifecycle";

export const saveOnBackground = (save: () => void) =>
  pulse.on("background", save);
```

Correct:

```ts
export const updateDraft = (text: string) => {
  localStorage.setItem("draft", text);
};
```

The browser can terminate a page without any final event, and Pulse neither awaits nor guarantees work started from a listener, so persist as the application changes. Pulse registers no `unload` or `beforeunload` listener, and adding one does not make it an exit hook. Source: docs/getting-started.md#async-work-is-yours, docs/browser.md#limits.

### HIGH: Treating blur as leaving

Wrong:

```ts
window.addEventListener("blur", () => {
  console.info("The user left");
});
```

Correct:

```ts
import { pulse } from "src/lifecycle";

const stop = pulse.on("background", () => {
  console.info("The page was hidden");
});
```

A blurred window can still be fully visible beside another window. Leaving is a phase change; focus is interaction evidence and says nothing about attention. Source: docs/browser.md#mapping.

### HIGH: Treating every foreground event as a return

Wrong:

```ts
import { pulse } from "src/lifecycle";

export const welcomeBack = (show: () => void) => pulse.on("foreground", show);
```

Correct:

```ts
import { pulse } from "src/lifecycle";

export const welcomeBack = (show: () => void) =>
  pulse.on("foreground", (event) => {
    if (event.observedAway === null) {
      return;
    }

    show();
  });
```

A prerendered page's activation and a tab opened in the background both produce a `foreground` event from a background baseline, with `observedAway: null`. Code that shows "welcome back" or refreshes "after being away" checks `observedAway !== null`. Source: src/types/ForegroundEvent.ts, docs/browser.md#freeze-discard-and-prerendering.

### MEDIUM: Guarding the Pulse behind `typeof window`

Wrong:

```ts
import { Pulse } from "@priemskiyyy/pulse";
import { browser } from "@priemskiyyy/pulse/browser";

export const pulse =
  typeof window === "undefined" ? null : new Pulse({ adapter: browser() });
```

Correct:

```ts
import { Pulse } from "@priemskiyyy/pulse";
import { browser } from "@priemskiyyy/pulse/browser";

export const pulse = new Pulse({ adapter: browser() });
```

The adapter reads nothing until `start()` and is unavailable on a server, where the state stays unknown. A nullable Pulse forces null checks into every reader and gives the bindings nothing to read during server rendering. Source: src/adapters/browser/browser.ts.

### MEDIUM: Using `reactNative()` for the web build

React Native's adapter is unavailable on `web`, so the state stays unknown there. Pick `browser()` for the web build with a platform file (react-native-adapter). Source: docs/decisions.md#adapters-left-out.

## Completion

- In a real browser, switching tabs moves the phase to background and back, with one `background` and one `foreground` event. If no event arrives, check that `start()` ran and that `onDiagnostic` reported `started`.
- Focusing another window leaves the phase at foreground and moves the interaction to unavailable, with no transition. If code reacts to this as leaving, move it from `blur` or `interaction` to `on("background")`.
- A server render reads `UNKNOWN_LIFECYCLE_STATE`, not an error; if `start()` runs there, it reports the `unavailable` diagnostic instead of throwing. If the render throws, remove any `typeof window` guard that hands the bindings `null`.
- A search for `dispose()` finds no pagehide, blur or visibilitychange handler. Remove any you find.
