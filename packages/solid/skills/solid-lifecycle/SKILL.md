---
name: solid-lifecycle
description: "Use when showing or reacting to the app lifecycle in Solid or SolidStart components with @priemskiyyy/pulse-solid: providing the Pulse to the tree, rendering whether the app is in foreground, reacting inside one component when the app comes back, or rendering on a server and hydrating. Not for creating the Pulse or choosing an adapter (pulse-runtime, browser-adapter) or app-wide reactions such as refetching on return (lifecycle-integrations)."
metadata:
  purpose: "Teach the Solid binding: the Pulse is created, started and disposed outside Solid, PulseProvider only publishes it, both primitives answer accessors that are read where they are used, the snapshot reads unknown until mounted, and transition subscriptions live in effects that never run on the server."
  type: framework
  library: "@priemskiyyy/pulse-solid"
  library_version: "0.1.0"
  framework: solid
sources:
  - src/primitives/useLifecycle.ts
  - src/primitives/usePulse.ts
  - src/context/PulseProvider.ts
  - priemskiyyy/pulse:docs/solid.md
requires:
  - "@priemskiyyy/pulse#pulse-runtime"
---

# Pulse in Solid

This skill builds on `@priemskiyyy/pulse#pulse-runtime`; read it first. `@priemskiyyy/pulse-solid` has the same three names as the React binding, with Solid shapes:

- `PulseProvider`, a component that publishes the Pulse.
- `useLifecycle`, an accessor of the snapshot.
- `usePulse`, an accessor of the provider's Pulse.

None of them starts, disposes or configures the Pulse. It supports `solid-js` 1.9 and later 1.x releases.

The examples carry `/** @jsxImportSource solid-js */` so they compile on their own; a Solid project sets `jsxImportSource` in its tsconfig instead.

## Rules

- Start the Pulse in the client entry and publish it with one `PulseProvider`; never start or dispose it in a component (see Setup).
- Subscribe app-wide reactions, such as refetching on return, with `pulse.on()` in the client entry (see Setup).
- Call the `useLifecycle()` accessor in JSX, a memo or an effect, never once in the component body (see Read the accessor where it is used).
- React inside one component with `pulse().on()` inside `createEffect`, released by `onCleanup` (see React to a transition inside one component).
- Never react to a transition with an effect on the phase (see Common Mistakes: Deriving transitions from an effect on the phase).

## Setup

```tsx
// src/App.tsx
/** @jsxImportSource solid-js */
import { PulseProvider, useLifecycle } from "@priemskiyyy/pulse-solid";

import { pulse } from "src/lifecycle";

const Phase = () => {
  const lifecycle = useLifecycle();

  return <span>{lifecycle().phase}</span>;
};

export const App = () => (
  <PulseProvider pulse={pulse}>
    <Phase />
  </PulseProvider>
);
```

```tsx
// src/index.tsx
/** @jsxImportSource solid-js */
import { render } from "solid-js/web";

import { App } from "src/App";
import { refreshConversations } from "src/conversations";
import { pulse } from "src/lifecycle";

pulse.on("foreground", refreshConversations);
pulse.start();

const root = document.getElementById("root");

if (root !== null) {
  render(() => <App />, root);
}
```

- `src/lifecycle.ts` creates the Pulse with its adapter (browser-adapter).
- Start it once from client code: the entry above, or `entry-client.tsx` in SolidStart.
- App-wide reactions subscribe in the same entry, outside any component, so they run once and keep running whichever components are mounted (lifecycle-integrations).
- `PulseProvider` follows a new `pulse` prop.

## Core Patterns

### Read the accessor where it is used

Use this when a component shows the phase or the interaction.

```tsx
/** @jsxImportSource solid-js */
import { useLifecycle } from "@priemskiyyy/pulse-solid";
import { Show } from "solid-js";

export const LifecycleBadge = () => {
  const lifecycle = useLifecycle();

  return (
    <Show
      when={lifecycle().phase !== "unknown"}
      fallback={<span>Checking</span>}
    >
      <span>
        {lifecycle().phase} / {lifecycle().interaction}
      </span>
    </Show>
  );
};
```

- `useLifecycle()` reads the nearest provider's Pulse; `useLifecycle(source)` reads the given one, and a passed source always wins.
- The accessor answers the frozen snapshot.
- It reads `UNKNOWN_LIFECYCLE_STATE` on the server and until the component is mounted, so hydration claims the server markup as it is; then it follows the live state.
- Call it inside JSX, `createMemo` or an effect, never once in the component body.

### React to a transition inside one component

Use this when a reaction belongs to one mounted component, such as marking the open conversation read when the user comes back.

```tsx
/** @jsxImportSource solid-js */
import { usePulse } from "@priemskiyyy/pulse-solid";
import { createEffect, onCleanup } from "solid-js";

import { markConversationRead } from "src/conversations";

type ConversationScreenProps = { conversationId: string };

export const ConversationScreen = (props: ConversationScreenProps) => {
  const pulse = usePulse();

  createEffect(() => {
    onCleanup(
      pulse().on("foreground", () =>
        markConversationRead(props.conversationId),
      ),
    );
  });

  return <h1>{props.conversationId}</h1>;
};
```

- `usePulse()` answers an accessor: call `pulse()` to get the Pulse.
- The effect subscribes again when the provider publishes a new Pulse, releases the old subscription first, and releases the last one when the owner is disposed.
- Effects never run on the server, so the server registers nothing.
- The listener reads `props.conversationId` when it runs, so it sees the current prop without resubscribing.

## Common Mistakes

### HIGH: Reading the accessor once in the component body

Wrong:

```tsx
/** @jsxImportSource solid-js */
import { useLifecycle } from "@priemskiyyy/pulse-solid";

export const Phase = () => {
  const { phase } = useLifecycle()();

  return <span>{phase}</span>;
};
```

Correct:

```tsx
/** @jsxImportSource solid-js */
import { useLifecycle } from "@priemskiyyy/pulse-solid";

export const Phase = () => {
  const lifecycle = useLifecycle();

  return <span>{lifecycle().phase}</span>;
};
```

A Solid component body runs once, before mount, when the accessor still reads unknown; the destructured `phase` is `"unknown"` forever. Read the accessor in JSX or a memo. Source: src/primitives/useLifecycle.ts.

### HIGH: Starting or disposing the Pulse in a component

Wrong:

```tsx
/** @jsxImportSource solid-js */
import { onCleanup, onMount } from "solid-js";

import { pulse } from "src/lifecycle";

export const LifecycleRoot = () => {
  onMount(() => pulse.start());
  onCleanup(() => pulse.dispose());

  return null;
};
```

Correct, in the client entry:

```ts
import { pulse } from "src/lifecycle";

pulse.start();
```

This ties the application's observation to one component: after the first cleanup the Pulse cannot start again, and later subscriptions throw `DISPOSED`. Dispose only at an explicit teardown. Source: docs/solid.md#it-only-observes.

### HIGH: Deriving transitions from an effect on the phase

Wrong:

```tsx
/** @jsxImportSource solid-js */
import { useLifecycle } from "@priemskiyyy/pulse-solid";
import { createEffect } from "solid-js";

import { refreshConversations } from "src/conversations";

export const Inbox = () => {
  const lifecycle = useLifecycle();

  createEffect(() => {
    if (lifecycle().phase === "foreground") {
      refreshConversations();
    }
  });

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

The effect fires after mount, when unknown becomes the live state and nothing returned. It also runs once per mounted component and stops when that component's owner is disposed; a reaction that belongs to one component subscribes inside `createEffect` instead, as in Core Patterns. Source: docs/states-and-transitions.md#what-counts-as-a-transition.

### MEDIUM: Subscribing in the component body

Wrong:

```tsx
/** @jsxImportSource solid-js */
import { usePulse } from "@priemskiyyy/pulse-solid";
import { onCleanup } from "solid-js";

import { markConversationRead } from "src/conversations";

type ConversationScreenProps = { conversationId: string };

export const ConversationScreen = (props: ConversationScreenProps) => {
  onCleanup(
    usePulse()().on("foreground", () =>
      markConversationRead(props.conversationId),
    ),
  );

  return <h1>{props.conversationId}</h1>;
};
```

A component body runs once, so this subscription stays on the Pulse the provider held then and never moves to a new `pulse` prop. It also subscribes during every server render, until Solid disposes that render's root. Subscribe inside `createEffect`, as in Core Patterns: an effect never runs on the server and moves to the provider's new Pulse. Source: src/primitives/usePulse.ts.

### MEDIUM: Primitives outside a provider

`usePulse()` and a sourceless `useLifecycle()` throw when no provider is above them. The error is a `PulseError` with the code `INVALID_CONFIGURATION`. Wrap the root once, or pass the source: `useLifecycle(pulse)`. Source: src/primitives/usePulse.ts.

### MEDIUM: Expecting a passed source to change

`useLifecycle(source)` reads the source it was called with for the owner's lifetime; it takes a source, not an accessor. To switch Pulses at runtime, change the provider's `pulse` prop, which `useLifecycle()` and `usePulse()` follow. Source: src/primitives/useLifecycle.ts.

## Completion

- `pulse.start()` runs once from client code, and a search finds no `start()` or `dispose()` call in a component. Move any such call to the client entry or an explicit teardown.
- Every `useLifecycle()` accessor is called in JSX, a memo or an effect. If a component body destructures it, read the accessor where the value is used.
- No `createEffect` acts on the phase. Replace each one with `pulse.on()` in the client entry, or with `pulse().on()` inside `createEffect`.
- Server-rendered markup shows the unknown state, and hydration reuses it without a mismatch. If a component keeps an old Pulse after the provider's prop changes, move its subscription from the body into `createEffect`.
