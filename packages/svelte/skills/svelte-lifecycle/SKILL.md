---
name: svelte-lifecycle
description: "Use when reading app lifecycle state in Svelte 5 or SvelteKit with @priemskiyyy/pulse-svelte: PulseProvider, useLifecycle() or useLifecycle(source) read through current for phase and interaction, usePulse().current.on() returned from $effect, keeping reactivity by reading current instead of destructuring it, server rendering and hydration that read unknown until mounted, and keeping start() and dispose() out of components. Not for creating the Pulse or choosing an adapter (pulse-runtime, browser-adapter) or services outside components (lifecycle-integrations)."
metadata:
  purpose: "Teach the Svelte binding: the Pulse is created, started and disposed outside Svelte, PulseProvider only publishes it, both utilities are read through a current getter that must not be destructured, the snapshot reads unknown until mounted, and transition subscriptions are returned from effects."
  type: framework
  library: "@priemskiyyy/pulse-svelte"
  library_version: "0.1.0"
  framework: svelte
sources:
  - src/utilities/useLifecycle.svelte.ts
  - src/utilities/usePulse.ts
  - src/context/PulseProvider.svelte
  - priemskiyyy/pulse:docs/svelte.md
requires:
  - "@priemskiyyy/pulse#pulse-runtime"
---

# Pulse in Svelte

This skill builds on `@priemskiyyy/pulse#pulse-runtime`; read it first. `@priemskiyyy/pulse-svelte` has the same three names as the React binding, read through `current` the way Svelte's own reactive classes are: `PulseProvider`, `useLifecycle` (the snapshot) and `usePulse` (the provider's Pulse). None of them starts, disposes or configures the Pulse. It supports Svelte 5.7 and later 5.x releases and ships its sources for the application's Svelte compiler.

## Setup

```ts
// src/main.ts
import { mount } from "svelte";

import App from "src/App.svelte";
import { pulse } from "src/lifecycle";

pulse.start();

const target = document.getElementById("app");

if (target !== null) {
  mount(App, { target });
}
```

```svelte
<!-- src/App.svelte -->
<script lang="ts">
  import { PulseProvider } from "@priemskiyyy/pulse-svelte";

  import LifecycleBadge from "src/LifecycleBadge.svelte";
  import { pulse } from "src/lifecycle";
</script>

<PulseProvider {pulse}><LifecycleBadge /></PulseProvider>
```

`src/lifecycle.ts` creates the Pulse with its adapter (browser-adapter). Start it once from client code: the entry above, or `hooks.client.ts` in SvelteKit. `PulseProvider` follows a new `pulse` prop.

## Core Patterns

### Read `current` where it is used

```svelte
<!-- src/LifecycleBadge.svelte -->
<script lang="ts">
  import { useLifecycle } from "@priemskiyyy/pulse-svelte";

  const lifecycle = useLifecycle();
  const isAway = $derived(lifecycle.current.phase === "background");
</script>

{#if lifecycle.current.phase === "unknown"}
  <span>Checking</span>
{:else if isAway}
  <span>Away</span>
{:else}
  <span>{lifecycle.current.phase} / {lifecycle.current.interaction}</span>
{/if}
```

`useLifecycle()` reads the nearest provider's Pulse; `useLifecycle(source)` reads the given one, and a passed source always wins. `current` is a getter over the frozen snapshot. It reads `UNKNOWN_LIFECYCLE_STATE` on the server and while hydrating, because effects never run on the server and run after mount on the client; then it follows the live state. Read `lifecycle.current` in markup or `$derived`.

### React to a transition inside one component

```svelte
<!-- src/ConversationScreen.svelte -->
<script lang="ts">
  import { usePulse } from "@priemskiyyy/pulse-svelte";

  import { markConversationRead } from "src/conversations";

  type ConversationScreenProps = { conversationId: string };

  const props: ConversationScreenProps = $props();
  const pulse = usePulse();

  $effect(() =>
    pulse.current.on("foreground", () =>
      markConversationRead(props.conversationId),
    ),
  );
</script>

<h1>{props.conversationId}</h1>
```

`on()` answers its unsubscribe, and returning it from `$effect` makes it the effect's teardown. Reading `pulse.current` inside the effect subscribes again when the provider publishes a new Pulse. The listener reads `props.conversationId` when it runs, so it sees the current prop without resubscribing. The same `$effect` works in a `.svelte.ts` module function that a component calls during initialization. App-wide reactions, such as refetching on foreground or pausing work in background, subscribe once in the client entry instead, next to `pulse.start()` (lifecycle-integrations).

## Common Mistakes

### HIGH: Destructuring `current`

Wrong:

```svelte
<script lang="ts">
  import { useLifecycle } from "@priemskiyyy/pulse-svelte";

  const { phase } = useLifecycle().current;
</script>

<span>{phase}</span>
```

Correct:

```svelte
<script lang="ts">
  import { useLifecycle } from "@priemskiyyy/pulse-svelte";

  const lifecycle = useLifecycle();
</script>

<span>{lifecycle.current.phase}</span>
```

Destructuring calls the getter once, during initialization, when it still reads unknown; the variable is `"unknown"` forever. Keep the object and read `current` where the value is used. Source: src/utilities/useLifecycle.svelte.ts.

### HIGH: Starting or disposing the Pulse in a component

`pulse.start()` in `onMount` or `$effect` and `pulse.dispose()` in its teardown ties the application's observation to one component: after the first teardown the Pulse cannot start again, and later subscriptions throw `DISPOSED`. Start it in the client entry; dispose only at an explicit teardown. Source: docs/svelte.md#it-only-observes.

### MEDIUM: Deriving transitions from an effect on the phase

A `$effect` that calls `refresh()` when `lifecycle.current.phase` is `"foreground"` runs after mount, when unknown becomes the live state and nothing returned. It also runs once per mounted component and stops when that component unmounts. Subscribe app-wide reactions with `pulse.on(...)` in the client entry, and return `pulse.current.on("foreground", …)` from an effect for a component reaction. Source: docs/states-and-transitions.md#what-counts-as-a-transition.

### MEDIUM: Calling the utilities outside component initialization

Both utilities read Svelte context, so they must run while a component initializes: at the top of its script or in a function it calls synchronously. Called from an event handler, a timer or an async function after its first `await`, Svelte refuses the context read. Without a `PulseProvider` above, `usePulse()` and a sourceless `useLifecycle()` throw `PulseError` with `INVALID_CONFIGURATION`; wrap the root once, or pass the source: `useLifecycle(pulse)`. Source: src/utilities/usePulse.ts.

### MEDIUM: Expecting a passed source to change

`useLifecycle(source)` reads the source it was called with for the component's lifetime. To switch Pulses at runtime, change the provider's `pulse` prop, which `useLifecycle()` and `usePulse()` follow. Source: src/utilities/useLifecycle.svelte.ts.

## Completion

- `pulse.start()` runs once from client code, never from a component.
- Components keep the `useLifecycle()` object and read `current` in markup or `$derived`; nothing destructures it.
- App-wide reactions subscribe with `pulse.on(...)` in the client entry. Component transition subscriptions are returned from `$effect`.
- Server-rendered markup shows the unknown state, and hydration reuses it without a mismatch.
