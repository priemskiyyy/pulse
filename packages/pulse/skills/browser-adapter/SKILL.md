---
name: browser-adapter
description: "Use when observing a web page's lifecycle with the Pulse browser adapter (@priemskiyyy/pulse/browser): browser() or browser({ target }) for another window's document, server rendering where the adapter is unavailable and the state stays unknown, how document visibility and window focus map to phase and interaction, pagehide, pageshow and the back/forward cache, freeze, resume and prerendering, and web views such as Electron renderers or Expo and React Native Web builds. Not for iOS and Android native builds (react-native-adapter) or replacing existing visibilitychange code (migrate-to-pulse)."
metadata:
  purpose: "Teach what the browser adapter observes and what it does not: visibility is the phase and window focus the interaction, pagehide holds background until pageshow so one Pulse survives the back/forward cache, a server render stays unknown, and no browser event is a guaranteed exit hook."
  type: core
  library: "@priemskiyyy/pulse"
  library_version: "0.1.0"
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

Creating the adapter reads nothing: the global `window` is resolved only when observation starts. The adapter is unavailable when there is no window (a server render) or the target is a detached frame; `start()` then observes nothing, `onDiagnostic` receives `unavailable`, and the state stays unknown. So the same module can be imported during server rendering without a `typeof window` guard.

| Document                                  | `phase`      | `interaction`               |
| ----------------------------------------- | ------------ | --------------------------- |
| visible, `hasFocus()` true / false        | `foreground` | `available` / `unavailable` |
| hidden, pagehide-latched, or prerendering | `background` | `unavailable`               |
| any other `visibilityState`               | `unknown`    | from `hasFocus()`           |
| `visibilityState` throws                  | `unknown`    | from `hasFocus()`           |
| `hasFocus()` throws while visible         | `foreground` | `unknown`                   |

A getter that throws is reported through `onError` after the snapshot it left unknown. A throwing `prerendering` getter reads as not prerendering, so visibility and focus still decide the snapshot.

## Core Patterns

### Keep one Pulse across pagehide and the back/forward cache

Every `pagehide`, persisted or not, holds the phase at background until the next `pageshow`; while held, `resume`, `focus` and `visibilitychange` cannot declare foreground early. `pageshow` releases the hold and resamples, so a page restored hidden stays background until it is visible. A restore after an observed departure is at most one foreground event, however many signals announce it.

A page restored from the back/forward cache keeps its JavaScript and its listeners, so the Pulse that was running keeps running. Never dispose on `pagehide`. When every departure signal was missed, a restore invents nothing; a service that must react to a restore itself reads `pageshow.persisted` directly:

```ts
window.addEventListener("pageshow", (event) => {
  if (event.persisted) {
    console.info("Restored from the back/forward cache");
  }
});
```

### Tell focus from visibility

A visible window that loses focus to another window, the devtools or a native dialog stays `foreground` with `interaction: "unavailable"`. That is a commit, not a transition: `state.subscribe` hears it, `on` does not. Focus moving between controls, or into an iframe, never changes interaction; only the window's own focus and blur events resample.

```ts
import { pulse } from "src/lifecycle";

export const followFocus = (apply: (focused: boolean | null) => void) => {
  const read = () => {
    const { interaction } = pulse.state.get();

    apply(interaction === "unknown" ? null : interaction === "available");
  };

  read();

  return pulse.state.subscribe(read);
};
```

### Observe another window's document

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

`browser({ target })` observes that window's own document, never a parent's. The owner of this Pulse disposes it when it removes the frame. The frame must be same-origin: reading a cross-origin frame's document throws, and `start()` turns that into `START_FAILED`.

### Read prerendering and background-opened tabs correctly

A positively prerendering document, or a tab opened in the background, starts with a background baseline. Its activation is a `foreground` event with `observedAway: null`, because no departure was observed. A foreground event is an entry, not proof of a return: check `observedAway !== null` when the code means "came back after being away". `freeze` and `resume` only resample; a discarded or reloaded document starts a new Pulse with no history.

### Use `browser()` in every web view

An Electron renderer and the web build of an Expo or React Native Web app are documents: use `browser()` there. A Capacitor WebView's document is likely observable with `browser()` too, which no device trace has confirmed yet. React Native Web's `AppState` answers `active` when it does not know, and `reactNative()` is unavailable on the web anyway. The Electron main process and Tauri windows describe desktop windows, not an application lifecycle, and have no adapter.

## Common Mistakes

### HIGH: Disposing or recreating the Pulse on pagehide

Wrong:

```ts
import { pulse } from "src/lifecycle";

window.addEventListener("pagehide", () => {
  pulse.dispose();
});
```

Correct: no handler. The same document can come back from the back/forward cache with its listeners intact, and a disposed Pulse cannot start again. The adapter already holds background from `pagehide` to `pageshow`. Source: docs/browser.md#pagehide-and-pageshow.

### HIGH: Saving state on background or pagehide

The browser can terminate a page without any final event, and Pulse neither awaits nor guarantees work started from a listener. A `background` event is no time to save state the user cannot lose: persist as the application changes. Pulse registers no `unload` or `beforeunload` listener, and adding one does not make it an exit hook. Source: docs/getting-started.md#async-work-is-yours, docs/browser.md#limits.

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

- In a real browser, switching tabs moves `phase` to `background` and back, with one `background` and one `foreground` event.
- Focusing another window leaves `phase` at `foreground` and moves `interaction` to `unavailable`, with no transition.
- A server render reads `UNKNOWN_LIFECYCLE_STATE`, not an error; if `start()` runs there, it reports the `unavailable` diagnostic instead of throwing.
- No `pagehide`, `blur` or `visibilitychange` handler disposes the Pulse.
