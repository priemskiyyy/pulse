---
name: react-lifecycle
description: "Use when showing or reacting to the app lifecycle in React or React Native components with @priemskiyyy/pulse-react: providing the Pulse to the tree, rendering whether the app is in foreground, reacting inside one component when the app comes back, rendering on a server and hydrating, or testing such a component. Not for creating the Pulse or choosing an adapter (pulse-runtime, browser-adapter, react-native-adapter) or app-wide reactions such as refetching on return (lifecycle-integrations)."
metadata:
  purpose: "Teach the React binding: the Pulse is created, started and disposed outside React, the provider only publishes it, useLifecycle is the subscription to the snapshot, and transitions are subscribed with usePulse in an effect instead of being derived from re-renders."
  type: framework
  library: "@priemskiyyy/pulse-react"
  library_version: "0.1.1"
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

## Rules

- Start the Pulse in the client entry and publish it with one `PulseProvider`; never start or dispose it in a component (see Setup).
- Subscribe app-wide reactions, such as refetching on return, with `pulse.on()` in the client entry (see Setup).
- Render the state with `useLifecycle()`, never from a copy in `useState` (see Render the snapshot with useLifecycle).
- React inside one component with `usePulse().on()` in one effect, never with an effect that watches `useLifecycle()` (see React to a transition inside one component).
- Render unknown as a neutral state, never as background or offline (see Render on a server and hydrate).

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
import { refreshConversations } from "src/conversations";
import { pulse } from "src/lifecycle";

pulse.on("foreground", refreshConversations);
pulse.start();

const container = document.getElementById("root");

if (container !== null) {
  createRoot(container).render(<App />);
}
```

- `src/lifecycle.ts` creates the Pulse with its adapter (browser-adapter, react-native-adapter).
- Start it once in the client entry: `src/main.tsx` here, `index.js` in React Native, or `instrumentation-client.ts` in Next.js.
- App-wide reactions subscribe in the same entry, outside React, so they run once and keep running whichever components are mounted (lifecycle-integrations).
- In the Next.js App Router, render `PulseProvider` from a client component that imports the Pulse module, as `App` does here: a Pulse instance cannot pass from a server component as a prop.

## Core Patterns

### Render the snapshot with `useLifecycle`

Use this when a component shows the phase or the interaction.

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

- `useLifecycle()` reads the nearest provider's Pulse; `useLifecycle(source)` reads the given one, and a passed source always wins. Any `LifecycleSource` works, not only a `Pulse`.
- It subscribes with `useSyncExternalStore`, answers the frozen snapshot and re-renders only when it changes.
- Many hooks add many passive subscriptions and no platform listener.
- Unmounting all of them stops nothing, and a remount reads the current state.

### React to a transition inside one component

Use this when a reaction belongs to one mounted component, such as marking the open conversation read when the user comes back.

```tsx
import { usePulse } from "@priemskiyyy/pulse-react";
import { useEffect } from "react";

import { markConversationRead } from "src/conversations";

type ConversationScreenProps = { conversationId: string };

export const ConversationScreen = ({
  conversationId,
}: ConversationScreenProps) => {
  const pulse = usePulse();

  useEffect(
    () => pulse.on("foreground", () => markConversationRead(conversationId)),
    [pulse, conversationId],
  );

  return <h1>{conversationId}</h1>;
};
```

- `on()` answers its unsubscribe, which is the effect's cleanup.
- Transition listeners hear every edge in order, even when React batches the commits and renders only the latest snapshot.
- The listener reads `conversationId` from the render that subscribed, so it is a dependency. A callback prop the listener calls is a dependency too, and an unstable one resubscribes on every render.
- In React 19.2, wrap such a listener in `useEffectEvent` and depend on `pulse` alone. The binding also supports React 18.3, which has no `useEffectEvent`.

### Render on a server and hydrate

Use this when the app renders on a server, as in Next.js or Remix.

```tsx
import { renderToString } from "react-dom/server";

import { App } from "src/App";

export const renderPage = () => renderToString(<App />);
```

- On the server, `useLifecycle` answers `UNKNOWN_LIFECYCLE_STATE` every time. Render with a Pulse that never starts there, or with any source whose `get` answers that constant; never fake foreground.
- The browser adapter is unavailable on a server anyway, so the module Pulse in `App` reads unknown there.
- On the client, a Pulse that already knows its state still hydrates from unknown, then re-renders with the live state, so the markup never mismatches.
- Render unknown as a neutral state, not as background or offline.

### Test a component with the mock adapter

Use this when a component test should follow scripted lifecycle changes.

```tsx
import { Pulse } from "@priemskiyyy/pulse";
import { PulseProvider, useLifecycle } from "@priemskiyyy/pulse-react";
import { createMockAdapter } from "@priemskiyyy/pulse/testing";
import { act, render } from "@testing-library/react";
import { expect, test } from "vitest";

const Phase = () => <output>{useLifecycle().phase}</output>;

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

  expect(view.getByRole("status").textContent).toBe("foreground");

  act(() => mock.emit({ phase: "background", interaction: "unavailable" }));

  expect(view.getByRole("status").textContent).toBe("background");

  view.unmount();
  pulse.dispose();
});
```

- Wrap `emit` in `act()` so React applies the update before the assertion.
- test-lifecycle covers the mock adapter and the clock.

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

Correct, in the client entry:

```ts
import { pulse } from "src/lifecycle";

pulse.start();
```

Strict Mode runs the cleanup once in development, and a disposed Pulse cannot start again: the next subscription throws `DISPOSED`. Dispose only at an explicit teardown after the tree unmounted. Source: docs/react.md#it-only-observes.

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

import { refreshConversations } from "src/conversations";

export const Inbox = () => {
  const { phase } = useLifecycle();

  useEffect(() => {
    if (phase === "foreground") {
      refreshConversations();
    }
  }, [phase]);

  return <h1>Inbox</h1>;
};
```

Correct, in the client entry:

```ts
import { refreshConversations } from "src/conversations";
import { pulse } from "src/lifecycle";

pulse.on("foreground", refreshConversations);
pulse.start();
```

The effect refreshes on mount and after hydration, when nothing returned, misses a `background`, `foreground` pair that React batched into one render, runs once per mounted `Inbox` and stops when it unmounts. A reaction that belongs to one component subscribes in one effect instead, as in Core Patterns. Source: docs/states-and-transitions.md#what-counts-as-a-transition.

### HIGH: Creating the Pulse in a component

Wrong:

```tsx
import { Pulse } from "@priemskiyyy/pulse";
import { browser } from "@priemskiyyy/pulse/browser";
import { PulseProvider } from "@priemskiyyy/pulse-react";
import { useState } from "react";

export const App = () => {
  const [pulse] = useState(() => new Pulse({ adapter: browser() }));

  return <PulseProvider pulse={pulse}>{null}</PulseProvider>;
};
```

Correct:

```tsx
import { PulseProvider } from "@priemskiyyy/pulse-react";

import { pulse } from "src/lifecycle";

export const App = () => <PulseProvider pulse={pulse}>{null}</PulseProvider>;
```

`useState(() => new Pulse(...))` or `useMemo(() => new Pulse(...), [])` creates an instance per mount that nobody starts or disposes correctly, and Strict Mode creates two. Create it in a module and publish it with `PulseProvider`. Source: docs/getting-started.md.

### MEDIUM: Hooks outside a provider

`usePulse()` and a sourceless `useLifecycle()` throw when no provider is above them. The error is a `PulseError` with the code `INVALID_CONFIGURATION`. Wrap the tree once, or pass the source: `useLifecycle(pulse)`. Source: src/hooks/usePulse.ts.

### MEDIUM: Disposing while components can still mount

Subscribing to a disposed Pulse throws `DISPOSED`, so a component that mounts after `dispose()` fails instead of reading a stale snapshot. Unmount the React tree and remove every integration before disposing. Source: docs/react.md#teardown.

## Completion

- `pulse.start()` runs once in the client entry, and a search finds no `start()` or `dispose()` call in a component or effect. Move any such call to the entry or to an explicit teardown.
- No `useEffect` acts on a value read from `useLifecycle()`. Replace each one with `pulse.on()` in the client entry, or with `usePulse().on()` in one effect whose cleanup is the returned unsubscribe.
- Server-rendered markup shows the unknown state, and hydration logs no mismatch. If it mismatches, look for a component that renders a copied snapshot instead of `useLifecycle()`.
- Under Strict Mode in development, switching tabs still updates every `useLifecycle` reader. If a reader stops updating, look for a `dispose()` in an effect cleanup.
