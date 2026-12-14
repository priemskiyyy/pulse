---
name: vue-lifecycle
description: "Use when reading app lifecycle state in Vue 3 components and composables with @priemskiyyy/pulse-vue: PulseProvider, useLifecycle() or useLifecycle(source) as a read-only computed ref of phase and interaction, usePulse() as a computed ref for on() subscriptions cleaned up with onScopeDispose, Nuxt and server rendering where the ref reads unknown until mounted, and keeping start() and dispose() out of components. Not for creating the Pulse or choosing an adapter (pulse-runtime, browser-adapter) or services outside components (lifecycle-integrations)."
metadata:
  purpose: "Teach the Vue binding: the Pulse is created, started and disposed outside Vue, PulseProvider only publishes it, useLifecycle is a read-only computed ref that reads unknown until mounted, and transition subscriptions are made after mount and released with the component's scope."
  type: framework
  library: "@priemskiyyy/pulse-vue"
  library_version: "0.1.0"
  framework: vue
sources:
  - src/composables/useLifecycle.ts
  - src/composables/usePulse.ts
  - src/context/PulseProvider.ts
  - priemskiyyy/pulse:docs/vue.md
requires:
  - "@priemskiyyy/pulse#pulse-runtime"
---

# Pulse in Vue

This skill builds on `@priemskiyyy/pulse#pulse-runtime`; read it first. `@priemskiyyy/pulse-vue` has the same three names as the React binding with Vue shapes: `PulseProvider`, `useLifecycle` (a read-only computed ref of the snapshot) and `usePulse` (a computed ref of the provider's Pulse). None of them starts, disposes or configures the Pulse. It supports Vue 3.5 and later 3.x releases.

## Setup

```ts
// src/main.ts
import { createApp } from "vue";

import App from "src/App.vue";
import { pulse } from "src/lifecycle";

pulse.start();
createApp(App).mount("#app");
```

```vue
<!-- src/App.vue -->
<script setup lang="ts">
import { PulseProvider } from "@priemskiyyy/pulse-vue";

import LifecycleBadge from "src/LifecycleBadge.vue";
import { pulse } from "src/lifecycle";
</script>

<template>
  <PulseProvider :pulse="pulse">
    <LifecycleBadge />
  </PulseProvider>
</template>
```

`src/lifecycle.ts` creates the Pulse with its adapter (browser-adapter). Start it once from client code: the entry above, or a client-only plugin (a `.client.ts` plugin file) in Nuxt. There is no `app.use()` plugin: the provider is a component in the root template, and it follows a new `pulse` prop.

## Core Patterns

### Render the snapshot with `useLifecycle`

```vue
<!-- src/LifecycleBadge.vue -->
<script setup lang="ts">
import { useLifecycle } from "@priemskiyyy/pulse-vue";
import { computed } from "vue";

const lifecycle = useLifecycle();
const isAway = computed(() => lifecycle.value.phase === "background");
</script>

<template>
  <span v-if="lifecycle.phase === 'unknown'">Checking</span>
  <span v-else-if="isAway">Away</span>
  <span v-else>{{ lifecycle.phase }} / {{ lifecycle.interaction }}</span>
</template>
```

`useLifecycle()` reads the nearest provider's Pulse; `useLifecycle(source)` reads the given one, and a passed source always wins. The ref is read-only and holds the frozen snapshot itself, not a reactive proxy. It reads `UNKNOWN_LIFECYCLE_STATE` during `setup` and on the server, and follows the live state from `onMounted`, so the server and the hydrating client render the same markup. Derive values with `computed`; never copy `.value` into a variable during `setup`.

### React to a transition inside one component

```vue
<!-- src/ConversationScreen.vue -->
<script setup lang="ts">
import { usePulse } from "@priemskiyyy/pulse-vue";
import { onMounted, onScopeDispose } from "vue";

import { markConversationRead } from "src/conversations";

type ConversationScreenProps = { conversationId: string };

const props = defineProps<ConversationScreenProps>();
const pulse = usePulse();

onMounted(() => {
  onScopeDispose(
    pulse.value.on("foreground", () =>
      markConversationRead(props.conversationId),
    ),
  );
});
</script>

<template>
  <h1>{{ props.conversationId }}</h1>
</template>
```

`on()` answers its unsubscribe, which the component's scope runs on unmount. Subscribing inside `onMounted` keeps the server from registering a listener: Vue runs `setup` on the server but never disposes a component's scope there, and never runs `onMounted`. The listener reads `props.conversationId` when it runs, so it always sees the current prop. Transition listeners hear every edge in order; `useLifecycle` reports only the snapshot. App-wide reactions, such as refetching on foreground or pausing work in background, subscribe once in the client entry instead, next to `pulse.start()` (lifecycle-integrations).

### Test a component with the mock adapter

```ts
import { Pulse } from "@priemskiyyy/pulse";
import { PulseProvider, useLifecycle } from "@priemskiyyy/pulse-vue";
import { createMockAdapter } from "@priemskiyyy/pulse/testing";
import { getByRole } from "@testing-library/dom";
import { expect, test } from "vitest";
import { createApp, defineComponent, h, nextTick } from "vue";

const Phase = defineComponent(() => {
  const lifecycle = useLifecycle();

  return () => h("output", lifecycle.value.phase);
});

test("follows the phase", async () => {
  const mock = createMockAdapter({
    initial: { phase: "foreground", interaction: "available" },
  });
  const pulse = new Pulse({ adapter: mock.adapter });
  const host = document.createElement("div");

  pulse.start();

  const app = createApp(() => h(PulseProvider, { pulse }, () => h(Phase)));

  app.mount(host);
  await nextTick();
  expect(getByRole(host, "status").textContent).toBe("foreground");

  mock.emit({ phase: "background", interaction: "unavailable" });
  await nextTick();
  expect(getByRole(host, "status").textContent).toBe("background");

  app.unmount();
  pulse.dispose();
});
```

The first render reads unknown and the mounted hook moves it to the live state, so await `nextTick()` before asserting. Run it in a DOM environment such as jsdom.

## Common Mistakes

### HIGH: Copying `.value` during setup

Wrong:

```ts
import { useLifecycle } from "@priemskiyyy/pulse-vue";

export const usePhase = () => {
  const { phase } = useLifecycle().value;

  return phase;
};
```

Correct:

```ts
import { useLifecycle } from "@priemskiyyy/pulse-vue";
import { computed } from "vue";

export const usePhase = () => {
  const lifecycle = useLifecycle();

  return computed(() => lifecycle.value.phase);
};
```

The ref reads unknown until the component is mounted, so a value copied in `setup` is always `"unknown"` and never changes. Keep the ref and derive with `computed`. Source: src/composables/useLifecycle.ts.

### HIGH: Subscribing to transitions during setup in a server-rendered app

Wrong:

```vue
<script setup lang="ts">
import { usePulse } from "@priemskiyyy/pulse-vue";
import { onScopeDispose } from "vue";

import { markConversationRead } from "src/conversations";

type ConversationScreenProps = { conversationId: string };

const props = defineProps<ConversationScreenProps>();

onScopeDispose(
  usePulse().value.on("foreground", () =>
    markConversationRead(props.conversationId),
  ),
);
</script>
```

On the server, `setup` runs for every request and `onScopeDispose` never does, so each render adds a listener to the server's module-level Pulse that is never removed, holding the request's closures. Subscribe inside `onMounted`, as in Core Patterns; in a client-only app both forms behave the same. Source: src/composables/useLifecycle.ts.

### HIGH: Starting or disposing the Pulse in a component

`pulse.start()` in `onMounted` and `pulse.dispose()` in `onUnmounted` ties the application's observation to one component: after the first unmount the Pulse cannot start again, and later subscriptions throw `DISPOSED`. Start it in the client entry; dispose only at an explicit teardown. Source: docs/vue.md#it-only-observes.

### HIGH: Deriving transitions with `watch`

A `watch` on `lifecycle.value.phase` fires when the mounted hook replaces unknown with the live state, where nothing returned, and a `background`, `foreground` pair inside one tick can coalesce into no change. It also runs once per mounted component and stops when that component unmounts. Subscribe app-wide reactions with `pulse.on(...)` in the client entry, and a component reaction with `usePulse().value.on(...)` inside `onMounted`, as in Core Patterns. Source: docs/states-and-transitions.md#what-counts-as-a-transition.

### MEDIUM: Composables outside a provider

`usePulse()` and a sourceless `useLifecycle()` throw `PulseError` with `INVALID_CONFIGURATION` when no `PulseProvider` is above the component. Wrap the root once, or pass the source: `useLifecycle(pulse)`. Source: src/composables/usePulse.ts.

### MEDIUM: Expecting a passed source to change

`useLifecycle(source)` reads the source it was called with for the component's lifetime. To switch Pulses at runtime, change the provider's `pulse` prop, which `useLifecycle()` and `usePulse()` follow. Source: src/composables/useLifecycle.ts.

## Completion

- `pulse.start()` runs once from client code, never from a component.
- Components keep the `useLifecycle()` ref and derive with `computed`; no `setup` copies `.value`.
- App-wide reactions subscribe with `pulse.on(...)` in the client entry. Component transition subscriptions are made in `onMounted` and released with the scope.
- Server-rendered markup shows the unknown state, and hydration reports no mismatch.
