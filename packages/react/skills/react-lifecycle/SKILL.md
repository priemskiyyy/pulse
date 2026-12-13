---
name: react-lifecycle
description: "Use when reading app lifecycle state in React or React Native components with @priemskiyyy/pulse-react: PulseProvider, useLifecycle() or useLifecycle(source) for phase and interaction, usePulse() with useEffect for on('foreground') and on('background') subscriptions, server rendering and hydration that read unknown first, Strict Mode, and keeping start() and dispose() out of components and effects. Not for creating the Pulse or choosing an adapter (pulse-runtime, browser-adapter, react-native-adapter) or services outside components (lifecycle-integrations)."
metadata:
  purpose: "Teach the React binding: the Pulse is created, started and disposed outside React, the provider only publishes it, useLifecycle is the subscription to the snapshot, and transitions are subscribed with usePulse in an effect instead of being derived from re-renders."
  type: framework
  library: "@priemskiyyy/pulse-react"
  library_version: "0.1.0"
  framework: react
sources:
  - src/hooks/useLifecycle.ts
  - src/hooks/usePulse.ts
  - src/context/PulseProvider.tsx
  - priemskiyyy/pulse:docs/react.md
requires:
  - "@priemskiyyy/pulse#pulse-runtime"
---

# Pulse in React

This skill builds on `@priemskiyyy/pulse#pulse-runtime`; read it first. `@priemskiyyy/pulse-react` is three names: `PulseProvider`, `useLifecycle` and `usePulse`. None of them starts, disposes or configures the Pulse. It supports React 18.3 and 19, works the same in React Native, and its module is marked `"use client"`.

## Setup

```tsx
// src/App.tsx
import { PulseProvider, useLifecycle } from "@priemskiyyy/pulse-react";

import { pulse } from "src/lifecycle";

const Phase = () => <span>{useLifecycle().phase}</span>;

export const App = () => (
  <PulseProvider pulse={pulse}>
    <Phase />
  </PulseProvider>
);
```

```tsx
// src/main.tsx
import { createRoot } from "react-dom/client";

import { App } from "src/App";
import { pulse } from "src/lifecycle";

pulse.start();

const container = document.getElementById("root");

if (container !== null) {
  createRoot(container).render(<App />);
}
```

`src/lifecycle.ts` creates the Pulse with its adapter (browser-adapter, react-native-adapter). Start it once in the client entry: `src/main.tsx` here, `index.js` in React Native, or `instrumentation-client.ts` in Next.js. In the Next.js App Router, render `PulseProvider` from a client component that imports the Pulse module, as `App` does here: a Pulse instance cannot pass from a server component as a prop.

## Core Patterns

### Render the snapshot with `useLifecycle`

```tsx
import { useLifecycle } from "@priemskiyyy/pulse-react";

export const LifecycleBadge = () => {
  const { phase, interaction } = useLifecycle();

  if (phase === "unknown") {
    return <span>Checking</span>;
  }

  return (
    <span>
      {phase} / {interaction}
    </span>
  );
};
```

`useLifecycle()` reads the nearest provider's Pulse; `useLifecycle(source)` reads the given one, and a passed source always wins. It subscribes with `useSyncExternalStore`, answers the frozen snapshot and re-renders only when it changes. Any `LifecycleSource` works, not only a `Pulse`. Many hooks add many passive subscriptions and no platform listener; unmounting all of them stops nothing, and a remount reads the current state.

### Subscribe to transitions with `usePulse` in an effect

```tsx
import { usePulse } from "@priemskiyyy/pulse-react";
import { useEffect } from "react";

export const useRefreshOnForeground = (refresh: () => void) => {
  const pulse = usePulse();

  useEffect(() => pulse.on("foreground", refresh), [pulse, refresh]);
};
```

`on()` answers its unsubscribe, which is the effect's cleanup. Transition listeners hear every edge in order, even when React batches the commits and renders only the latest snapshot. Pass a stable `refresh` (a `useCallback` or a module function), or the effect resubscribes on every render. Services that are not components subscribe at bootstrap instead (lifecycle-integrations).

### Render on a server and hydrate

On the server, `useLifecycle` answers `UNKNOWN_LIFECYCLE_STATE` every time, so render with a Pulse that never starts there (the browser adapter is unavailable on a server anyway) or with any source whose `get` answers that constant; never fake foreground. On the client, a Pulse that already knows its state still hydrates from unknown, then re-renders with the live state, so the markup never mismatches. Render unknown as a neutral state, not as background or offline.

### Test a component with the mock adapter

```tsx
import { Pulse } from "@priemskiyyy/pulse";
import { PulseProvider, useLifecycle } from "@priemskiyyy/pulse-react";
import { createMockAdapter } from "@priemskiyyy/pulse/testing";
import { act, render } from "@testing-library/react";
import { expect, test } from "vitest";

const Phase = () => <span>{useLifecycle().phase}</span>;

test("follows the phase", () => {
  const mock = createMockAdapter({
    initial: { phase: "foreground", interaction: "available" },
  });
  const pulse = new Pulse({ adapter: mock.adapter });

  pulse.start();

  const view = render(
    <PulseProvider pulse={pulse}>
      <Phase />
    </PulseProvider>,
  );

  expect(view.container.textContent).toBe("foreground");

  act(() => mock.emit({ phase: "background", interaction: "unavailable" }));

  expect(view.container.textContent).toBe("background");

  view.unmount();
  pulse.dispose();
});
```

Wrap `emit` in `act()` so React applies the update before the assertion. test-lifecycle covers the mock adapter and the clock.

## Common Mistakes

### HIGH: Starting or disposing the Pulse in an effect

Wrong:

```tsx
import { useEffect } from "react";

import { pulse } from "src/lifecycle";

export const LifecycleRoot = () => {
  useEffect(() => {
    pulse.start();

    return () => pulse.dispose();
  }, []);

  return null;
};
```

Strict Mode runs the cleanup once in development, and a disposed Pulse cannot start again: the next subscription throws `DISPOSED`. Start the Pulse in the client entry, outside React, and dispose it only at an explicit teardown after the tree unmounted. Source: docs/react.md#it-only-observes.

### HIGH: Mirroring the snapshot into `useState`

Wrong:

```tsx
import { usePulse } from "@priemskiyyy/pulse-react";
import { useEffect, useState } from "react";

export const usePhase = () => {
  const pulse = usePulse();
  const [phase, setPhase] = useState(pulse.state.get().phase);

  useEffect(
    () => pulse.state.subscribe(() => setPhase(pulse.state.get().phase)),
    [pulse],
  );

  return phase;
};
```

Correct:

```tsx
import { useLifecycle } from "@priemskiyyy/pulse-react";

export const usePhase = () => useLifecycle().phase;
```

The copy misses a change between render and the effect's subscription, renders a known state during hydration where the server rendered unknown, and can tear across components. `useLifecycle` handles all three. Source: src/hooks/useLifecycle.ts.

### HIGH: Deriving transitions from a re-render

Wrong:

```tsx
import { useLifecycle } from "@priemskiyyy/pulse-react";
import { useEffect } from "react";

export const useRefreshOnForeground = (refresh: () => void) => {
  const { phase } = useLifecycle();

  useEffect(() => {
    if (phase === "foreground") {
      refresh();
    }
  }, [phase, refresh]);
};
```

This refreshes on mount and after hydration, when nothing returned, and misses a `background`, `foreground` pair that React batched into one render. Subscribe with `usePulse().on("foreground", …)` in an effect, as in Core Patterns. Source: docs/states-and-transitions.md#what-counts-as-a-transition.

### HIGH: Creating the Pulse in a component

`useMemo(() => new Pulse(...), [])` or `useState(() => new Pulse(...))` creates an instance per mount that nobody starts or disposes correctly, and Strict Mode creates two. Create it in a module, publish it with `PulseProvider`. Source: docs/getting-started.md.

### MEDIUM: Hooks outside a provider

`usePulse()` and a sourceless `useLifecycle()` throw `PulseError` with `INVALID_CONFIGURATION` when no `PulseProvider` is above them. Wrap the tree once, or pass the source: `useLifecycle(pulse)`. Source: src/hooks/usePulse.ts.

### MEDIUM: Disposing while components can still mount

Subscribing to a disposed Pulse throws `DISPOSED`, so a component that mounts after `dispose()` fails instead of reading a stale snapshot. Unmount the React tree and remove every integration before disposing. Source: docs/react.md#teardown.

## Completion

- `pulse.start()` runs once in the client entry; no component or effect calls `start()` or `dispose()`.
- Components read the snapshot with `useLifecycle()` and subscribe to transitions with `usePulse().on(...)` in an effect whose cleanup is the returned unsubscribe.
- Server-rendered markup shows the unknown state, and hydration logs no mismatch.
- Under Strict Mode in development, switching tabs still updates every `useLifecycle` reader.
