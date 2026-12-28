# Changelog

## @priemskiyyy/pulse 0.1.2 - 2026-12-29

- `dispose()` from inside an adapter's `available()` is final: nothing is observed and nothing is told afterwards. It used to start the Pulse again.
- `start()` from inside `available()` is a repeat, like any other. It used to observe the source twice, and `dispose()` let go only one of the two.
- `dispose()` from inside `now` drops the observation that the time was for. It used to change the last snapshot when a callback was running.
- What the source says while `now` runs waits behind the observation that the time is for. It used to come first, so an older state could stay.
- `browser({ target })` follows a frame that is observed before it has loaded into its real document. It used to stay on the empty first one, and told background for good.
- `testLifecycleAdapter` notices what its checks say: an observation that another one takes over, a repeated cleanup that closes another observation, a first snapshot that comes after the cleanup, and an error without a text. An adapter with one of these mistakes passed before and fails now.
- `testLifecycleAdapter` closes its first observation when the adapter throws at the second. It used to stay open in the host.
- `testLifecycleAdapter` starts the adapter in the background too, sends the host away right after the start, sends it away twice, and starts again after the last cleanup. An adapter that was right only at first passed before and fails now.
- New in `@priemskiyyy/pulse/testing`: `attack({ create, check })` tells your app every short story of a lifecycle, with late, swapped and failed answers, and fails with the shortest one that breaks it.
- `createMockAdapter`: `emit`, `error` and `resolveInitial` from inside a callback come after what is still being told, so every observation hears the same order. An `emit` used to come first, and the other observations never heard the state before it.

## @priemskiyyy/pulse-react 0.1.2 - 2026-12-29

- `useLifecycle(source)` calls `get` and `subscribe` on the readable, so an instance of a class can be a source. It used to lose its `this` and throw.

## @priemskiyyy/pulse-solid 0.1.2 - 2026-12-29

- `useLifecycle` follows the source as soon as the component is mounted, so its `onMount` reads the live state. It used to read unknown there.
- `useLifecycle` subscribes before it reads, so a change in between is not lost.

## @priemskiyyy/pulse-vue 0.1.2 - 2026-12-29

- `useLifecycle` subscribes before it reads, so a change in between is not lost.

## @priemskiyyy/pulse-svelte 0.1.2 - 2026-12-29

- `useLifecycle` subscribes before it reads, so a change in between is not lost.

## @priemskiyyy/pulse 0.1.1 - 2026-12-14

Physical-device behavior, real back/forward-cache restoration and freeze/discard
remain unverified; see the
[verification matrix](https://priemskiyyy.github.io/pulse/verification).

- `reactNative({ appState })` accepts the `AppState` of React Native 0.87, whose `currentState` is a plain string. `AppStateLike.currentState` is typed `string | null | undefined`, and its listeners take an optional status. A status the adapter does not map still reads as unknown.
- Ships the `pulse-runtime`, `browser-adapter`, `react-native-adapter`, `lifecycle-integrations`, `write-adapter`, `test-lifecycle` and `migrate-to-pulse` agent skills. `npx @tanstack/intent@latest install` adds guidance to load them to an agent config file.

## @priemskiyyy/pulse-react 0.1.1 - 2026-12-14

- Ships the `react-lifecycle` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.

## @priemskiyyy/pulse-solid 0.1.1 - 2026-12-14

- Ships the `solid-lifecycle` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.

## @priemskiyyy/pulse-vue 0.1.1 - 2026-12-14

- Ships the `vue-lifecycle` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.

## @priemskiyyy/pulse-svelte 0.1.1 - 2026-12-14

- Ships the `svelte-lifecycle` agent skill. `npx @tanstack/intent@latest install` adds guidance to load it to an agent config file.

## @priemskiyyy/pulse 0.1.0 - 2026-09-29

First stable release. Physical-device behavior, real back/forward-cache
restoration and freeze/discard remain unverified; see the
[verification matrix](docs/verification.md).

- Breaking: `@priemskiyyy/pulse/react` moved to its own package, `@priemskiyyy/pulse-react`, like the bindings of the other Priemskiyyy libraries. The core has no framework peer.
- `PulseError` has the code `INVALID_CONFIGURATION`, which a binding throws when a hook reads no source.

## @priemskiyyy/pulse-react 0.1.0 - 2026-09-29

- First release. `PulseProvider` publishes one Pulse to a tree, `usePulse()` returns it, and `useLifecycle(source?)` reads the given source or the provider's Pulse, unknown on the server and while hydrating. The provider never starts or disposes the Pulse.
- Without a provider, `usePulse()` and a sourceless `useLifecycle()` throw `PulseError` with `INVALID_CONFIGURATION`.
- Requires React 18.3 or 19.

## @priemskiyyy/pulse-solid 0.1.0 - 2026-09-29

- First release. `PulseProvider`, `usePulse()` and `useLifecycle(source?)` for Solid 1.9, as accessors, unknown until mounted.

## @priemskiyyy/pulse-vue 0.1.0 - 2026-09-29

- First release. `PulseProvider`, `usePulse()` and `useLifecycle(source?)` for Vue 3.5, as computed refs, unknown until mounted.

## @priemskiyyy/pulse-svelte 0.1.0 - 2026-09-29

- First release. `PulseProvider`, `usePulse()` and `useLifecycle(source?)` for Svelte 5.7, read through `current`, unknown until mounted. It ships its sources for the application's Svelte compiler.

## @priemskiyyy/pulse 0.1.0-beta.1 - 2026-09-29

Public beta. Install with `@priemskiyyy/pulse@next`. Physical-device behavior,
real back/forward-cache restoration and freeze/discard remain unverified; see
the [verification matrix](docs/verification.md).

- First release. `Pulse` owns one observation of an application's lifecycle: a frozen `{ phase, interaction }` snapshot through `state.get()` and `state.subscribe()`, and deduplicated `foreground` and `background` transitions through `on()`.
- Unknown is a value. Initial discovery, interaction-only changes and changes across an unknown phase are never transitions.
- A foreground event carries `observedAway`, the milliseconds since an observed departure, or `null` when the pair was not fully observed or the clock failed or moved backwards.
- Observations are delivered in order: an observation made from a callback waits behind the current commit. Nothing is scheduled, polled or debounced.
- An adapter is a plain `{ name, available, observe }`. When `available()` is false, `start()` observes nothing and the state stays unknown.
- `browser()` observes a document's visibility and focus, holds background from `pagehide` to `pageshow`, and treats a prerendering document as background. A throwing getter leaves only its own field unknown and is reported after that state.
- `reactNative({ appState, platform })` maps iOS `active` and `inactive`, Android `active` with `focus` and `blur` evidence, and never imports React Native.
- Both adapters undo a setup that throws and try every removal on cleanup, even when one throws.
- `useLifecycle(source)` under `./react` reads the current snapshot and hydrates from unknown. It never starts or disposes anything.
- `createMockAdapter`, `createTestClock` and the runner-independent `testLifecycleAdapter` conformance suite under `./testing`.
- Requires React 18.3 or 19 for `./react`, and nothing else.
