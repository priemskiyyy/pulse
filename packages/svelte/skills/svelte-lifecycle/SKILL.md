---
name: svelte-lifecycle
description: "Use when showing or reacting to the app lifecycle in Svelte 5 or SvelteKit components with @priemskiyyy/pulse-svelte: providing the Pulse to the app, rendering whether the app is in foreground, reacting inside one component when the app comes back, or rendering on a server and hydrating. Not for creating the Pulse or choosing an adapter (pulse-runtime, browser-adapter) or app-wide reactions such as refetching on return (lifecycle-integrations)."
metadata:
  purpose: "Teach the Svelte binding: the Pulse is created, started and disposed outside Svelte, PulseProvider only publishes it, both utilities are read through a current getter that must not be destructured, the snapshot reads unknown until mounted, and transition subscriptions are returned from effects."
  type: framework
  library: "@priemskiyyy/pulse-svelte"
  library_version: "0.1.1"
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

This skill builds on `@priemskiyyy/pulse#pulse-runtime`; read it first. `@priemskiyyy/pulse-svelte` has the same three names as the React binding, read through `current` the way Svelte's own reactive classes are:

- `PulseProvider`, a component that publishes the Pulse.
- `useLifecycle`, the snapshot.
- `usePulse`, the provider's Pulse.

None of them starts, disposes or configures the Pulse. It supports Svelte 5.7 and later 5.x releases and ships its sources for the application's Svelte compiler.

## Rules

- Start the Pulse in client code and render one `PulseProvider` near the root; never start or dispose it in a component (see Setup).
- Subscribe app-wide reactions, such as refetching on return, with `pulse.on()` in the client entry (see Setup).
- Keep the `useLifecycle()` object and read `current` in markup or `$derived`; never destructure it (see Read current where it is used).
- React inside one component by returning `pulse.current.on()` from `$effect`, never with an effect on the phase (see React to a transition inside one component).
- Call both utilities during component initialization only (see Common Mistakes: Calling the utilities outside component initialization).

## Setup

```ts
// src/main.ts
import { mount } from "svelte";

import App from "src/App.svelte";
import { refreshConversations } from "src/conversations";
import { pulse } from "src/lifecycle";

pulse.on("foreground", refreshConversations);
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

- `src/lifecycle.ts` creates the Pulse with its adapter (browser-adapter).
- Start it once from client code: the entry above, or `hooks.client.ts` in SvelteKit.
- App-wide reactions subscribe in the same client code, outside any component, so they run once and keep running whichever components are mounted (lifecycle-integrations).
- `PulseProvider` follows a new `pulse` prop.

## Core Patterns

### Read `current` where it is used

Use this when a component shows the phase or the interaction.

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
{:else if lifecycle.current.phase === "foreground"}
  <span>{lifecycle.current.phase} / {lifecycle.current.interaction}</span>
{/if}
```

- `useLifecycle()` reads the nearest provider's Pulse; `useLifecycle(source)` reads the given one, and a passed source always wins.
- `current` is a getter over the frozen snapshot.
- It reads `UNKNOWN_LIFECYCLE_STATE` on the server and while hydrating, because effects never run on the server and run after mount on the client; then it follows the live state.
- Read `lifecycle.current` in markup or `$derived`. The last branch names `foreground` too, with no `{:else}`, so a phase added later renders nothing instead of the foreground badge.

### React to a transition inside one component

Use this when a reaction belongs to one mounted component, such as marking the open conversation read when the user comes back.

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

- `on()` answers its unsubscribe, and returning it from `$effect` makes it the effect's teardown.
- Reading `pulse.current` inside the effect subscribes again when the provider publishes a new Pulse.
- The listener reads `props.conversationId` when it runs, so it sees the current prop without resubscribing.
- The same `$effect` works in a `.svelte.ts` module function that a component calls during initialization.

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

Wrong:

```svelte
<script lang="ts">
  import { onMount } from "svelte";

  import { pulse } from "src/lifecycle";

  onMount(() => {
    pulse.start();

    return () => pulse.dispose();
  });
</script>
```

Correct, in the client entry:

```ts
import { pulse } from "src/lifecycle";

pulse.start();
```

This ties the application's observation to one component: after the first teardown the Pulse cannot start again, and later subscriptions throw `DISPOSED`. The same holds for `$effect`; dispose only at an explicit teardown. Source: docs/svelte.md#it-only-observes.

### HIGH: Deriving transitions from an effect on the phase

Wrong:

```svelte
<script lang="ts">
  import { useLifecycle } from "@priemskiyyy/pulse-svelte";

  import { refreshConversations } from "src/conversations";

  const lifecycle = useLifecycle();

  $effect(() => {
    if (lifecycle.current.phase === "foreground") {
      refreshConversations();
    }
  });
</script>
```

Correct, in the client entry:

```ts
import { refreshConversations } from "src/conversations";
import { pulse } from "src/lifecycle";

pulse.on("foreground", refreshConversations);
pulse.start();
```

The effect runs after mount, when unknown becomes the live state and nothing returned. It also runs once per mounted component and stops when that component unmounts; a reaction that belongs to one component returns `pulse.current.on()` from an effect instead, as in Core Patterns. Source: docs/states-and-transitions.md#what-counts-as-a-transition.

### MEDIUM: Calling the utilities outside component initialization

Both utilities read Svelte context, so they must run while a component initializes: at the top of its script or in a function it calls synchronously. Called from an event handler, a timer or an async function after its first `await`, Svelte refuses the context read. Without a provider above, `usePulse()` and a sourceless `useLifecycle()` throw. The error is a `PulseError` with the code `INVALID_CONFIGURATION`. Wrap the root once, or pass the source: `useLifecycle(pulse)`. Source: src/utilities/usePulse.ts.

### MEDIUM: Expecting a passed source to change

`useLifecycle(source)` reads the source it was called with for the component's lifetime. To switch Pulses at runtime, change the provider's `pulse` prop, which `useLifecycle()` and `usePulse()` follow. Source: src/utilities/useLifecycle.svelte.ts.

## Completion

- `pulse.start()` runs once from client code, and a search finds no `start()` or `dispose()` call in a component. Move any such call to the client entry or an explicit teardown.
- Components keep the `useLifecycle()` object and read `current` in markup or `$derived`. If a script destructures `current`, keep the object instead.
- No `$effect` acts on the phase, and transition subscriptions are returned from `$effect`. Replace an effect on the phase with `pulse.on()` in the client entry, or with `pulse.current.on()` returned from the effect.
- Server-rendered markup shows the unknown state, and hydration reuses it without a mismatch. If Svelte reports a context error, move the utility call to the top of the component script.
