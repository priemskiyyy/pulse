---
name: react-native-adapter
description: "Use when observing a React Native or Expo app's lifecycle with @priemskiyyy/pulse/react-native: setting up the adapter with AppState, handling iOS interruptions such as Notification Center or a call, deciding what Android's unknown focus means, picking the adapter for the web build, or keeping headless tasks out of the lifecycle. Not for the runtime itself (pulse-runtime) or replacing existing AppState listeners (migrate-to-pulse)."
metadata:
  purpose: "Teach the React Native adapter: the application passes AppState and Platform.OS in, iOS inactive is foreground without interaction, Android interaction is unknown until a focus or blur arrives, the web build uses the browser adapter, and nothing in JavaScript runs early enough to hide content from the app switcher."
  type: core
  library: "@priemskiyyy/pulse"
  library_version: "0.1.2"
sources:
  - src/adapters/react-native/reactNative.ts
  - src/adapters/react-native/types/AppStateLike.ts
  - src/adapters/react-native/utils/constants/classifications.ts
  - src/adapters/react-native/utils/constants/states.ts
  - priemskiyyy/pulse:docs/react-native.md
  - priemskiyyy/pulse:docs/decisions.md
requires:
  - pulse-runtime
---

# Pulse in React Native and Expo

This skill builds on pulse-runtime; read it first for ownership, snapshots and transitions. `reactNative()` from `@priemskiyyy/pulse/react-native` maps React Native's `AppState` to phase and interaction on iOS and Android. Expo uses the same adapter; there is no Expo-specific one.

## Rules

- Pass `AppState` and `Platform.OS` into `reactNative()`, and start the Pulse once from the module that boots the app (see Setup).
- Read leaving from the phase: iOS `inactive` is still foreground, with interaction unavailable (see Read iOS inactive as foreground without interaction).
- Gate work on `phase === "foreground"`, not on `interaction === "available"`, unless the stricter policy is intended (see Decide what Android's unknown interaction means).
- Use `browser()` for the web build through a `.web.ts` platform file (see Pick the adapter per platform with platform files).
- Cover sensitive content for the app switcher in native code, never from a background listener (see Common Mistakes).

## Setup

```ts
// src/lifecycle.ts
import { Pulse } from "@priemskiyyy/pulse";
import { reactNative } from "@priemskiyyy/pulse/react-native";
import { AppState, Platform } from "react-native";

export const pulse = new Pulse({
  adapter: reactNative({ appState: AppState, platform: Platform.OS }),
});
```

```ts
// src/bootstrap.ts
import { pulse } from "src/lifecycle";

pulse.start();
```

- Pulse never imports React Native: the application passes `AppState` and the value of `Platform.OS`.
- Start the Pulse once from the module that boots the app, outside any component.
- The adapter is available when `AppState.isAvailable` is true and the platform is `ios` or `android`. Anywhere else, the web included, `start()` observes nothing and the state stays unknown.
- A headless task runs JavaScript without the UI. Do not start the UI's Pulse from it, and do not treat the task's execution as foreground.

| `AppState`            | iOS                                 | Android                                                 |
| --------------------- | ----------------------------------- | ------------------------------------------------------- |
| `active`              | Foreground, interaction available   | Foreground, interaction unknown until a focus or a blur |
| `inactive`            | Foreground, interaction unavailable | Unknown phase and interaction                           |
| `background`          | Background, interaction unavailable | Background, interaction unavailable                     |
| `unknown`, unresolved | Unknown phase and interaction       | Unknown phase and interaction                           |
| `extension`           | Unknown phase and interaction       | Unknown phase and interaction                           |

- `extension` means the code runs inside an app extension, which has no app lifecycle to observe.
- A status React Native adds later, and not yet mapped, is unknown.

The adapter subscribes before it reads `AppState.currentState`, so a change during the read wins over a stale baseline. An unresolved state (`null` on older React Native versions) is unknown with the listeners attached; there is no polling and no timeout. The first known state is a baseline, never an event.

## Core Patterns

### Read iOS inactive as foreground without interaction

Use this when code should react to an interruption such as Notification Center, the multitasking view or an incoming call.

```ts
import { pulse } from "src/lifecycle";

export const followInterruptions = (setDimmed: (dimmed: boolean) => void) => {
  const read = () => {
    const { phase, interaction } = pulse.state.get();

    setDimmed(phase === "foreground" && interaction === "unavailable");
  };

  read();

  return pulse.state.subscribe(read);
};
```

- An iOS interruption (`active`, `inactive`, `active`) changes interaction only. `on("foreground")` and `on("background")` stay quiet, and `state.subscribe` hears two commits.
- One interruption can be more than one such pair: Notification Center was two on an iPhone with iOS 18.3. Follow the state, and do not count the commits.
- `inactive` followed by `background` is one background event, committed at `background`.
- Leaving background through `inactive` to `active` enters foreground at `inactive`.

### Decide what Android's unknown interaction means

Use this when a service gates work or playback on the lifecycle and also runs on Android.

```ts
import type { InteractionState, LifecycleState } from "@priemskiyyy/pulse";

const PLAYS = {
  available: true,
  unavailable: false,
  unknown: true,
} satisfies Record<InteractionState, boolean>;

export const isEligibleForWork = ({ phase }: LifecycleState) =>
  phase === "foreground";

export const isEligibleForPlayback = ({
  phase,
  interaction,
}: LifecycleState) => {
  if (phase !== "foreground") {
    return false;
  }

  return PLAYS[interaction];
};
```

- Android reports `focus` and `blur` apart from its app state and offers no current-focus reading. Until fresh evidence arrives, `active` is `foreground` with `interaction: "unknown"`.
- Focus evidence only counts since the last move into background or unknown. A `blur` can come after `background`, as on the way to the home screen of a Samsung phone with Android 15. Interaction is then unavailable after the return, not unknown, until `focus`.
- The notification drawer changes interaction without changing phase.
- Gate background-sensitive work on the phase. Require `interaction === "available"` only for a stricter policy that accepts holding work on Android while focus is unknown.

### Pick the adapter per platform with platform files

Use this when an Expo or React Native app also builds for the web.

```ts
// src/lifecycle.native.ts
import { Pulse } from "@priemskiyyy/pulse";
import { reactNative } from "@priemskiyyy/pulse/react-native";
import { AppState, Platform } from "react-native";

export const pulse = new Pulse({
  adapter: reactNative({ appState: AppState, platform: Platform.OS }),
});
```

```ts
// src/lifecycle.web.ts
import { Pulse } from "@priemskiyyy/pulse";
import { browser } from "@priemskiyyy/pulse/browser";

export const pulse = new Pulse({ adapter: browser() });
```

- Choose the adapter with platform files instead of a runtime check.
- Importers keep `import { pulse } from "src/lifecycle"`, and the bundler picks the file.
- React Native Web's `AppState` answers `active` when it does not know, so the web build observes the document instead (browser-adapter).

## Common Mistakes

### HIGH: Hiding sensitive content from the app switcher on background

Wrong:

```ts
import { pulse } from "src/lifecycle";

export const coverOnBackground = (setCovered: (covered: boolean) => void) =>
  pulse.on("background", () => {
    setCovered(true);
  });
```

Correct: cover the content from native code. No JavaScript event, from Pulse or from `AppState`, arrives early enough.

The JavaScript event arrives too late: the system snapshot for the app switcher can already show the content. A privacy screen that must cover content before the snapshot needs native code. Source: docs/react-native.md#limits.

### HIGH: Treating iOS inactive as background

Wrong:

```ts
import { pulse } from "src/lifecycle";

export const followUploads = (setPaused: (paused: boolean) => void) => {
  const apply = () => {
    setPaused(pulse.state.get().interaction === "unavailable");
  };

  apply();

  return pulse.state.subscribe(apply);
};
```

Correct:

```ts
import { pulse } from "src/lifecycle";

export const followUploads = (setPaused: (paused: boolean) => void) => {
  const apply = () => {
    setPaused(pulse.state.get().phase === "background");
  };

  apply();

  return pulse.state.subscribe(apply);
};
```

The multitasking view, Notification Center or an incoming call makes iOS `inactive`, which Pulse reports as `foreground` with `interaction: "unavailable"` and no transition. Pausing playback or uploads there cuts off work the user still sees; read the phase for leaving and the interaction for interruptions. Source: src/adapters/react-native/utils/constants/classifications.ts.

### HIGH: Requiring `interaction === "available"` on Android

Wrong:

```ts
import { pulse } from "src/lifecycle";

export const canRunWork = () => {
  const { phase, interaction } = pulse.state.get();

  return phase === "foreground" && interaction === "available";
};
```

Correct:

```ts
import { pulse } from "src/lifecycle";

export const canRunWork = () => pulse.state.get().phase === "foreground";
```

Android `active` reports `interaction: "unknown"` until a `focus` or `blur` arrives, so a gate on `available` can keep work off after launch or a return. Gate on the phase unless the stricter policy is intended. Source: docs/react-native.md#why-interaction-is-unknown-on-android.

### HIGH: Using `reactNative()` in the web build

Wrong, as the only lifecycle module of an app that also builds for the web:

```ts
import { Pulse } from "@priemskiyyy/pulse";
import { reactNative } from "@priemskiyyy/pulse/react-native";
import { AppState, Platform } from "react-native";

export const pulse = new Pulse({
  adapter: reactNative({ appState: AppState, platform: Platform.OS }),
});
```

Correct, next to a `.native.ts` file that keeps `reactNative()`:

```ts
// src/lifecycle.web.ts
import { Pulse } from "@priemskiyyy/pulse";
import { browser } from "@priemskiyyy/pulse/browser";

export const pulse = new Pulse({ adapter: browser() });
```

`reactNative()` answers unavailable for `web`, so the state stays unknown forever there. Use `browser()` in a `.web.ts` platform file. Source: src/adapters/react-native/reactNative.ts.

### MEDIUM: Starting the Pulse in a component or headless task

Wrong:

```tsx
import { useEffect } from "react";

import { pulse } from "src/lifecycle";

export const Root = () => {
  useEffect(() => {
    pulse.start();

    return () => pulse.dispose();
  }, []);

  return null;
};
```

Correct, in the module that boots the app:

```ts
import { pulse } from "src/lifecycle";

pulse.start();
```

Strict Mode runs the cleanup once in development, and a disposed Pulse cannot start again. Start it once from the boot module; components read it through react-lifecycle. Source: docs/react.md#it-only-observes.

## Completion

- On an iOS device or simulator, opening Notification Center moves the interaction to unavailable with the phase still foreground, and sending the app home produces one `background` event. If Notification Center pauses work, move that check from interaction to phase.
- On Android, a launch reads `foreground` with `interaction: "unknown"` until a focus or blur arrives. If a service stays off after launch, check whether it waits on `available` without meaning to.
- The web build imports a `.web.ts` file that uses `browser()`. If the web build reads unknown forever, add that platform file.
- A search for `start()` finds one call, in the boot module, and none in a component, effect or headless task. Move any other call there.
