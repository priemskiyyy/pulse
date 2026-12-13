---
name: react-native-adapter
description: "Use when observing a React Native or Expo app's lifecycle with Pulse (@priemskiyyy/pulse/react-native): reactNative({ appState: AppState, platform: Platform.OS }), how iOS active, inactive, background and extension and Android active, focus and blur map to phase and interaction, why Android interaction stays unknown until focus evidence arrives, choosing browser() for the web build with .native.ts and .web.ts files, and headless tasks. Not for the runtime itself (pulse-runtime) or replacing existing AppState listeners (migrate-to-pulse)."
metadata:
  purpose: "Teach the React Native adapter: the application passes AppState and Platform.OS in, iOS inactive is foreground without interaction, Android interaction is unknown until a focus or blur arrives, the web build uses the browser adapter, and nothing in JavaScript runs early enough to hide content from the app switcher."
  type: core
  library: "@priemskiyyy/pulse"
  library_version: "0.1.0"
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

Pulse never imports React Native: the application passes `AppState` and the value of `Platform.OS`. Start the Pulse once from the module that boots the app, outside any component. The adapter is available when `AppState.isAvailable` is true and the platform is `ios` or `android`; anywhere else, the web included, `start()` observes nothing and the state stays unknown.

| `AppState`            | iOS                      | Android                                      |
| --------------------- | ------------------------ | -------------------------------------------- |
| `active`              | foreground / available   | foreground / unknown until `focus` or `blur` |
| `inactive`            | foreground / unavailable | unknown / unknown                            |
| `background`          | background / unavailable | background / unavailable                     |
| `unknown`, unresolved | unknown / unknown        | unknown / unknown                            |
| `extension`           | unknown / unknown        | unknown / unknown                            |

`extension` means the code runs inside an app extension, which has no app lifecycle to observe. A status React Native adds later, and not yet mapped, is unknown.

## Core Patterns

### Read iOS inactive as foreground without interaction

An iOS interruption (`active`, `inactive`, `active`) changes interaction only, so `on("foreground")` and `on("background")` stay quiet and `state.subscribe` hears two commits. `inactive` then `background` is one `background` event, at `background`. `background`, `inactive`, `active` enters foreground at `inactive`.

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

### Decide what Android's unknown interaction means

Android reports `focus` and `blur` apart from its app state and offers no current-focus reading. Until fresh evidence arrives, `active` is `foreground` with `interaction: "unknown"`. Focus evidence only counts since the last move into background or unknown, and the notification drawer changes interaction without changing phase.

```ts
import type { LifecycleState } from "@priemskiyyy/pulse";

export const isEligibleForWork = ({ phase }: LifecycleState) =>
  phase === "foreground";

export const isEligibleForPlayback = ({
  phase,
  interaction,
}: LifecycleState) => {
  if (phase !== "foreground") {
    return false;
  }

  return interaction !== "unavailable";
};
```

Gate background-sensitive work on the phase. Require `interaction === "available"` only for a stricter policy that accepts holding work on Android while focus is unknown.

### Pick the adapter per platform with platform files

For an Expo or React Native app that also builds for the web, choose the adapter with platform files instead of a runtime check:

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

Importers keep `import { pulse } from "src/lifecycle"`; the bundler picks the file. React Native Web's `AppState` answers `active` when it does not know, so the web build observes the document instead (browser-adapter).

### Know what startup reports

The adapter subscribes before it reads `AppState.currentState`, so a change during the read wins over a stale baseline. An unresolved state (`null` on older React Native versions) is unknown with the listeners attached; there is no polling and no timeout. The first known state is a baseline, never an event.

### Leave headless tasks alone

A headless task runs JavaScript without the UI. Do not start the UI's Pulse from it, and do not treat the task's execution as foreground.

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

The JavaScript event arrives too late: the system snapshot for the app switcher can already show the content. A privacy screen that must cover content before the snapshot needs native code. Source: docs/react-native.md#limits.

### HIGH: Treating iOS inactive as background

The multitasking view, Notification Center or an incoming call makes iOS `inactive`. With Pulse that is still `foreground` with `interaction: "unavailable"`, and no transition. Pausing playback or uploads on `inactive` as if the app had left cuts off work the user still sees; read the phase for leaving and the interaction for interruptions. Source: src/adapters/react-native/utils/constants/classifications.ts.

### HIGH: Requiring `interaction === "available"` on Android

Android `active` reports `interaction: "unknown"` until a `focus` or `blur` arrives, so a gate on `available` can keep work off after launch or a return. Gate on `phase === "foreground"` unless the stricter policy is intended. Source: docs/react-native.md#why-interaction-is-unknown-on-android.

### HIGH: Using `reactNative()` in the web build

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

Strict Mode runs the cleanup once in development, and a disposed Pulse cannot start again. Start it once from the boot module; components read it through react-lifecycle. Source: docs/react.md#it-only-observes.

## Completion

- On an iOS device or simulator, opening Notification Center moves `interaction` to `unavailable` with `phase` still `foreground`, and sending the app home produces one `background` event.
- On Android, a launch reads `foreground` with `interaction: "unknown"` until a focus or blur arrives, and no service waits on `available` unless that is its stated policy.
- The web build imports a `.web.ts` file that uses `browser()`.
- `start()` runs once from the boot module, never from a component, effect or headless task.
