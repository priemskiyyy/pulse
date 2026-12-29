# Pulse skill spec

Pulse observes one host's application lifecycle (a page or a React Native app) through one adapter, and reports a `phase` and an `interaction` as frozen snapshots plus deduplicated `foreground` and `background` transitions. The skills teach agents to follow the snapshot through subscriptions instead of copying it or waiting for a replayed event, to keep one application-owned Pulse that only bootstrap code starts and only an explicit teardown disposes, to treat `unknown` as its own value with a policy per service, and to keep the away estimate out of security decisions.

## Domains

| Domain                              | Description                                                                                                                                  | Skills                                                            |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Observing the lifecycle             | The Pulse runtime: one instance per host, its ownership, the frozen snapshot, the two transitions, errors and diagnostics.                   | pulse-runtime                                                     |
| Following the lifecycle in services | Application policies over the snapshot and transitions: pausing and resuming work, refreshing on return, Query focus and what unknown means. | lifecycle-integrations                                            |
| Platform adapters                   | The browser and React Native adapters, and custom adapters over other hosts with the conformance suite.                                      | browser-adapter, react-native-adapter, write-adapter              |
| Testing lifecycle code              | Tests and attacks for code that follows the lifecycle, over the mock adapter and the manual clock.                                           | test-lifecycle                                                    |
| Adopting Pulse                      | Replacing direct AppState, visibility and focus listeners with one Pulse.                                                                    | migrate-to-pulse                                                  |
| Lifecycle in components             | The React, Vue, Solid and Svelte bindings over one Pulse.                                                                                    | react-lifecycle, vue-lifecycle, solid-lifecycle, svelte-lifecycle |

## Skill Inventory

| Skill                  | Type      | Domain             | Package         | Failure modes |
| ---------------------- | --------- | ------------------ | --------------- | ------------- |
| pulse-runtime          | core      | runtime            | packages/pulse  | 8             |
| lifecycle-integrations | core      | integrations       | packages/pulse  | 7             |
| browser-adapter        | core      | adapters           | packages/pulse  | 6             |
| react-native-adapter   | core      | adapters           | packages/pulse  | 5             |
| write-adapter          | core      | adapters           | packages/pulse  | 7             |
| test-lifecycle         | core      | testing            | packages/pulse  | 5             |
| migrate-to-pulse       | lifecycle | adoption           | packages/pulse  | 6             |
| react-lifecycle        | framework | framework-bindings | packages/react  | 6             |
| vue-lifecycle          | framework | framework-bindings | packages/vue    | 6             |
| solid-lifecycle        | framework | framework-bindings | packages/solid  | 6             |
| svelte-lifecycle       | framework | framework-bindings | packages/svelte | 5             |

## Failure Mode Inventory

### pulse-runtime (8 failure modes)

| #   | Mistake                                            | Priority | Source                                                     |
| --- | -------------------------------------------------- | -------- | ---------------------------------------------------------- |
| 1   | Copying the snapshot instead of subscribing        | HIGH     | src/types/ObservableValue.ts                               |
| 2   | Waiting for an event to learn the current state    | HIGH     | docs/states-and-transitions.md#what-counts-as-a-transition |
| 3   | Disposing on background, pagehide, blur or unmount | HIGH     | docs/getting-started.md#ownership                          |
| 4   | Treating unknown as background or as false         | HIGH     | docs/states-and-transitions.md#two-fields                  |
| 5   | Retrying `start()` on a failed instance            | HIGH     | src/utils/Pulse.ts                                         |
| 6   | Expecting `on` to report interaction changes       | MEDIUM   | docs/states-and-transitions.md#what-counts-as-a-transition |
| 7   | Unhandled promises from async listeners            | MEDIUM   | docs/getting-started.md#async-work-is-yours                |
| 8   | A Pulse per component, service or call             | MEDIUM   | docs/getting-started.md                                    |

### lifecycle-integrations (7 failure modes)

| #   | Mistake                                                              | Priority | Source                                                                    |
| --- | -------------------------------------------------------------------- | -------- | ------------------------------------------------------------------------- |
| 1   | `observedAway` as a session timeout, authorization or billing signal | CRITICAL | docs/states-and-transitions.md#observed-away-time                         |
| 2   | Starting work only from a transition                                 | HIGH     | docs/recipes.md#foreground-eligibility                                    |
| 3   | Treating unknown as background or offline                            | HIGH     | docs/recipes.md#other-services                                            |
| 4   | Refetching on every foreground event on top of Query focus           | HIGH     | docs/recipes.md#tanstack-query-focus                                      |
| 5   | Saving or flushing state only on background                          | HIGH     | src/types/BackgroundEvent.ts, docs/getting-started.md#async-work-is-yours |
| 6   | Importing the recipes from the package                               | MEDIUM   | docs/recipes.md                                                           |
| 7   | Installing the Query focus bridge more than once                     | MEDIUM   | examples/shared/recipes/installPulseQueryFocus.ts                         |

### browser-adapter (6 failure modes)

| #   | Mistake                                       | Priority | Source                                                                        |
| --- | --------------------------------------------- | -------- | ----------------------------------------------------------------------------- |
| 1   | Disposing or recreating the Pulse on pagehide | HIGH     | docs/browser.md#pagehide-and-pageshow                                         |
| 2   | Saving state on background or pagehide        | HIGH     | docs/getting-started.md#async-work-is-yours, docs/browser.md#limits           |
| 3   | Treating blur as leaving                      | HIGH     | docs/browser.md#mapping                                                       |
| 4   | Treating every foreground event as a return   | HIGH     | src/types/ForegroundEvent.ts, docs/browser.md#freeze-discard-and-prerendering |
| 5   | Guarding the Pulse behind `typeof window`     | MEDIUM   | src/adapters/browser/browser.ts                                               |
| 6   | Using `reactNative()` for the web build       | MEDIUM   | docs/decisions.md#adapters-left-out                                           |

### react-native-adapter (5 failure modes)

| #   | Mistake                                                      | Priority | Source                                                       |
| --- | ------------------------------------------------------------ | -------- | ------------------------------------------------------------ |
| 1   | Hiding sensitive content from the app switcher on background | HIGH     | docs/react-native.md#limits                                  |
| 2   | Treating iOS inactive as background                          | HIGH     | src/adapters/react-native/utils/constants/classifications.ts |
| 3   | Requiring `interaction === "available"` on Android           | HIGH     | docs/react-native.md#why-interaction-is-unknown-on-android   |
| 4   | Using `reactNative()` in the web build                       | HIGH     | src/adapters/react-native/reactNative.ts                     |
| 5   | Starting the Pulse in a component or headless task           | MEDIUM   | docs/react.md#it-only-observes                               |

### write-adapter (7 failure modes)

| #   | Mistake                                          | Priority | Source                                                             |
| --- | ------------------------------------------------ | -------- | ------------------------------------------------------------------ |
| 1   | Reading the baseline before subscribing          | HIGH     | docs/custom-adapters.md#the-contract                               |
| 2   | Background with interaction available or unknown | HIGH     | src/utils/internal/intake/readObservation.ts                       |
| 3   | Removing listeners the adapter did not add       | HIGH     | docs/custom-adapters.md#the-contract                               |
| 4   | Importing the platform at module scope           | HIGH     | docs/custom-adapters.md#the-contract                               |
| 5   | Throwing when the host is missing                | MEDIUM   | src/utils/Pulse.ts                                                 |
| 6   | Asynchronous registration or cleanup             | MEDIUM   | src/types/LifecycleAdapter.ts, docs/decisions.md#adapters-left-out |
| 7   | Sending the error before the unknown snapshot    | MEDIUM   | src/types/LifecycleObserver.ts                                     |

### test-lifecycle (5 failure modes)

| #   | Mistake                                             | Priority | Source                                                     |
| --- | --------------------------------------------------- | -------- | ---------------------------------------------------------- |
| 1   | Faking document visibility to test application code | HIGH     | docs/testing.md                                            |
| 2   | Sleeping or using fake timers for the away time     | HIGH     | src/testing/createTestClock.ts                             |
| 3   | Expecting the baseline to be an event               | HIGH     | docs/states-and-transitions.md#what-counts-as-a-transition |
| 4   | One Pulse shared across tests                       | MEDIUM   | docs/getting-started.md#ownership                          |
| 5   | Using the `unsafe` helpers in ordinary tests        | MEDIUM   | src/testing/types/MockLifecycleAdapter.ts                  |

### migrate-to-pulse (6 failure modes)

| #   | Mistake                                                           | Priority | Source                                                              |
| --- | ----------------------------------------------------------------- | -------- | ------------------------------------------------------------------- |
| 1   | Keeping the old listener beside Pulse                             | HIGH     | README.md#why-not-use-appstate-or-visibilitychange-directly         |
| 2   | Translating "not active" into `phase !== "foreground"` everywhere | HIGH     | docs/states-and-transitions.md#two-fields                           |
| 3   | Changing iOS inactive behavior silently                           | HIGH     | src/adapters/react-native/utils/constants/classifications.ts        |
| 4   | A new Pulse in every migrated component                           | HIGH     | docs/getting-started.md                                             |
| 5   | Migrating save-on-exit handlers into `on("background")`           | MEDIUM   | docs/getting-started.md#async-work-is-yours, docs/browser.md#limits |
| 6   | Keeping `typeof document` guards                                  | MEDIUM   | src/adapters/browser/browser.ts                                     |

### react-lifecycle (6 failure modes)

| #   | Mistake                                      | Priority | Source                                                     |
| --- | -------------------------------------------- | -------- | ---------------------------------------------------------- |
| 1   | Starting or disposing the Pulse in an effect | HIGH     | docs/react.md#it-only-observes                             |
| 2   | Mirroring the snapshot into `useState`       | HIGH     | src/hooks/useLifecycle.ts                                  |
| 3   | Deriving transitions from a re-render        | HIGH     | docs/states-and-transitions.md#what-counts-as-a-transition |
| 4   | Creating the Pulse in a component            | HIGH     | docs/getting-started.md                                    |
| 5   | Hooks outside a provider                     | MEDIUM   | src/hooks/usePulse.ts                                      |
| 6   | Disposing while components can still mount   | MEDIUM   | docs/react.md#teardown                                     |

### vue-lifecycle (6 failure modes)

| #   | Mistake                                                          | Priority | Source                                                     |
| --- | ---------------------------------------------------------------- | -------- | ---------------------------------------------------------- |
| 1   | Copying `.value` during setup                                    | HIGH     | src/composables/useLifecycle.ts                            |
| 2   | Subscribing to transitions during setup in a server-rendered app | HIGH     | src/composables/useLifecycle.ts                            |
| 3   | Starting or disposing the Pulse in a component                   | HIGH     | docs/vue.md#it-only-observes                               |
| 4   | Deriving transitions with `watch`                                | HIGH     | docs/states-and-transitions.md#what-counts-as-a-transition |
| 5   | Composables outside a provider                                   | MEDIUM   | src/composables/usePulse.ts                                |
| 6   | Expecting a passed source to change                              | MEDIUM   | src/composables/useLifecycle.ts                            |

### solid-lifecycle (6 failure modes)

| #   | Mistake                                          | Priority | Source                                                     |
| --- | ------------------------------------------------ | -------- | ---------------------------------------------------------- |
| 1   | Reading the accessor once in the component body  | HIGH     | src/primitives/useLifecycle.ts                             |
| 2   | Starting or disposing the Pulse in a component   | HIGH     | docs/solid.md#it-only-observes                             |
| 3   | Deriving transitions from an effect on the phase | HIGH     | docs/states-and-transitions.md#what-counts-as-a-transition |
| 4   | Subscribing in the component body                | MEDIUM   | src/primitives/usePulse.ts                                 |
| 5   | Primitives outside a provider                    | MEDIUM   | src/primitives/usePulse.ts                                 |
| 6   | Expecting a passed source to change              | MEDIUM   | src/primitives/useLifecycle.ts                             |

### svelte-lifecycle (5 failure modes)

| #   | Mistake                                                | Priority | Source                                                     |
| --- | ------------------------------------------------------ | -------- | ---------------------------------------------------------- |
| 1   | Destructuring `current`                                | HIGH     | src/utilities/useLifecycle.svelte.ts                       |
| 2   | Starting or disposing the Pulse in a component         | HIGH     | docs/svelte.md#it-only-observes                            |
| 3   | Deriving transitions from an effect on the phase       | HIGH     | docs/states-and-transitions.md#what-counts-as-a-transition |
| 4   | Calling the utilities outside component initialization | MEDIUM   | src/utilities/usePulse.ts                                  |
| 5   | Expecting a passed source to change                    | MEDIUM   | src/utilities/useLifecycle.svelte.ts                       |

## Tensions

| Tension                                                            | Skills                                                                                        | Agent implication                                                                                                                                                                                          |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| One application-owned Pulse, and embedded roots that own their own | pulse-runtime ↔ react-lifecycle ↔ vue-lifecycle ↔ solid-lifecycle ↔ svelte-lifecycle          | An agent that carries the mount-function pattern into a component starts and disposes the shared Pulse in an effect, and Strict Mode or a remount leaves a Pulse that throws DISPOSED.                     |
| Phase for leaving, interaction for interruptions                   | lifecycle-integrations ↔ react-native-adapter ↔ browser-adapter ↔ migrate-to-pulse            | An agent that gates work on interaction pauses it during Notification Center or keeps it off after an Android launch; one that migrates AppState code onto the phase silently drops the inactive behavior. |
| Services reconcile at once, bindings read unknown until mounted    | lifecycle-integrations ↔ react-lifecycle ↔ vue-lifecycle ↔ solid-lifecycle ↔ svelte-lifecycle | An agent that copies a binding's value during setup keeps unknown forever, and one that derives transitions from the first re-render treats hydration as a return.                                         |
| Edges versus position                                              | pulse-runtime ↔ lifecycle-integrations ↔ test-lifecycle                                       | An agent that builds state from transitions misses the baseline and late attachment; one that reacts to every commit treats interaction changes as leaving.                                                |

## Cross-References

| From                   | To                     | Reason                                                                                                           |
| ---------------------- | ---------------------- | ---------------------------------------------------------------------------------------------------------------- |
| pulse-runtime          | lifecycle-integrations | Services follow the snapshot with an explicit policy for unknown instead of copying it or waiting for an event.  |
| browser-adapter        | react-native-adapter   | Expo and React Native Web builds pick browser() for the web through platform files.                              |
| write-adapter          | test-lifecycle         | The conformance suite and the mock adapter share the testing entry; application tests never need a real adapter. |
| lifecycle-integrations | test-lifecycle         | Services that accept a LifecycleSource are tested with a per-test Pulse over the mock adapter.                   |
| migrate-to-pulse       | react-lifecycle        | Per-component AppState and visibility hooks become useLifecycle and usePulse.                                    |
| react-native-adapter   | react-lifecycle        | A React Native app reads its Pulse through the React binding.                                                    |

## Remaining Gaps

| Skill                | Question                                                                                | Status |
| -------------------- | --------------------------------------------------------------------------------------- | ------ |
| react-native-adapter | Confirm the lock screen, a credential picker and an iPad on physical devices.           | open   |
| browser-adapter      | Confirm tab switches, back/forward cache restores, freeze and discard in real browsers. | open   |
| solid-lifecycle      | Add a component test example.                                                           | open   |
| svelte-lifecycle     | Add a component test example.                                                           | open   |

## Recommended Skill File Structure

- **Core skills:** pulse-runtime, lifecycle-integrations, browser-adapter, react-native-adapter, write-adapter, test-lifecycle
- **Framework skills:** react-lifecycle, vue-lifecycle, solid-lifecycle, svelte-lifecycle
- **Lifecycle skills:** migrate-to-pulse
- **Reference files:** none; the longest skill is 302 lines, under the 500-line limit.

## Composition Opportunities

| Library               | Integration points                                              | Composition skill needed?             |
| --------------------- | --------------------------------------------------------------- | ------------------------------------- |
| TanStack Query        | focusManager driven by the phase through installPulseQueryFocus | no, covered by lifecycle-integrations |
| React Native and Expo | AppState and Platform.OS passed into reactNative()              | no, covered by react-native-adapter   |

## Coverage and batch history

### Batch 1, 2026-12-14, all packages 0.1.0, source revision 82890ec

- **Scope:** 11 skills, every package covered: seven in `@priemskiyyy/pulse` (pulse-runtime, lifecycle-integrations, browser-adapter, react-native-adapter, write-adapter, test-lifecycle, migrate-to-pulse) and one per binding (react-lifecycle, vue-lifecycle, solid-lifecycle, svelte-lifecycle). No package is left planned. Pulse has no devtools package and no type registry, so neither has a skill.
- **Sources:** every claim was read against the package sources and docs listed in each skill. Behaviour the skills lean on was confirmed in source: the seven interned snapshots and `readObservation` turning background with an interaction into unknown, the transition reducer that emits only for adjacent known phase changes, the `observedAway` pairing and `INVALID_CLOCK`, the ownership states and `START_FAILED`, `FAILED_INSTANCE` and `DISPOSED`, the browser adapter's pagehide latch and per-axis error handling, the React Native classification that reads unmapped statuses as unknown without an error, the eight conformance checks, and the bindings reading unknown on the server and before mount.
- **Decisions:**
  - Skills are organized around where agents misuse Pulse: copying the snapshot instead of following it with `state.subscribe()` or a binding, waiting for an event to learn the current state, disposing on background, pagehide, blur or unmount, starting or disposing from a component, treating unknown as background, and using `observedAway` for security decisions.
  - Prerequisites in another package use the consumer form `@priemskiyyy/pulse#pulse-runtime`, because `requires` resolves bare names within the owning package only.
  - Examples import application modules as `src/...` and share one `src/lifecycle.ts` that creates the Pulse with `browser()`; a fence headed `// src/<file>` is the module later fences import.
  - The recipes in `examples/shared/recipes` are application code, not package exports, so lifecycle-integrations copies `observeForegroundEligibility` and `installPulseQueryFocus` into the application instead of importing them.
  - The framework skills start the Pulse from client-only code (a client entry, Next.js `instrumentation-client.ts`, a Nuxt `.client` plugin, SolidStart `entry-client.tsx`, SvelteKit `hooks.client.ts`). Vue subscribes to transitions inside `onMounted`, because Vue's server renderer never disposes a component scope; Solid subscribes inside `createEffect`, which never runs on the server and follows a provider's new Pulse.
  - The iOS `inactive` and Android unknown-interaction behavior is taught in react-native-adapter and repeated as a behavior difference in migrate-to-pulse, because migrations silently change it.
  - Solid examples carry `/** @jsxImportSource solid-js */`; the skill says a Solid project sets this in tsconfig instead. No example is marked `no-check`.
- **Checks:**
  - `intent maintainer validate`: 11 skill files pass.
  - Every ts and tsx fence (81: 63 ts, 18 tsx) compiled under strict options (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`) against the workspace sources: 0 diagnostics. The 2 vue fences passed vue-tsc and the 5 svelte fences (with the skill's `.svelte.ts` and entry modules) passed svelte-check with 0 errors and 0 warnings. Mutations were reported by each checker: a misspelled member, entry point and option key, a missing Solid pragma, a broken import between examples, and misspelled snapshot fields and event names in Vue and Svelte script and template code.
  - The runnable examples ran under vitest: the write-adapter conformance test (8 checks passed), the test-lifecycle tests (6 pass; the Wrong baseline test fails as the skill says), and the React and Vue component tests. Separate probes confirmed the claims about disposal and failed starts, invalid observations, interaction-only commits, a background baseline giving `observedAway` `null`, clock rollbacks, unawaited listener promises, the React hook without a provider or with a disposed Pulse, Vue's server renderer never disposing a scope, Solid's server render disposing its root on a timer, and TanStack Query merging a foreground invalidation with the focus refetch while the invalidation ignores `staleTime`.
  - The packed core tarball (`pnpm test:package`) holds the seven skills: 28 files, after `scripts/verify-packages.mjs` was allowed to ship `skills/<name>/SKILL.md` and `references/*.md`.
  - An independent review of every claim against the sources reported 11 findings, all confirmed and corrected: an invalid observation changes the state to unknown; a late on()-only reader is wrong until the next transition, not forever; a React Native start can stay unknown without a diagnostic or error; a throwing `prerendering` getter leaves nothing unknown; the `unavailable` diagnostic needs a `start()` on the server; a foreground invalidation on top of Query focus is merged into one request but ignores `staleTime`; the conformance suite guarantees `disposeHost()` for each harness, not every observation; Pulse emits no background event after unknown; Solid's server render runs component cleanups after it finishes, so the body-subscription mistake is about following the provider, not a leak; the bindings support their framework's current major only; and a compiler-managed `await` keeps Svelte context in async mode. docs/svelte.md, docs/testing.md, the four binding READMEs and the conformance JSDoc were corrected with them, and docs/vue.md, the Vue README and the `usePulse` JSDoc now subscribe after mount.
- **Remaining work:** confirm the browser mapping in Safari, and the lock screen, a credential picker and an iPad for the React Native mapping (docs/verification.md lists them as open); add Solid and Svelte component test examples once the test setup for their compilers is settled.

### Batch 2, 2026-12-25, all packages 0.1.1, after revision 487f6ff

- **Scope:** three existing skills, pulse-runtime, lifecycle-integrations and write-adapter. No new one.
- **Decisions:**
  - pulse-runtime says that `dispose()` is final from every callback, `now` and the adapter's own probe included.
  - write-adapter says what the conformance suite now notices: a closed observation that takes another one with it, a second cleanup that does, and a first snapshot after the cleanup.
  - lifecycle-integrations says that unknown straight to foreground is no event. All four agents of the first round had to find that in the code.
  - write-adapter names the order inside the baseline: read first, then ask whether an event arrived. An agent with the skill had asked first.
- **Measured:** agents that had never seen this repository each got the app of `evals/app` with the installed package, one ticket and nobody to ask. `evals/run.mjs` graded them with eleven tests that they did not know. Half of them had the skills, and the other half only the README and the types of the package.

  | Agent                    | With the skills | Without them |
  | ------------------------ | --------------- | ------------ |
  | A small one, three times | 11, 11 and 10   | 10, 9 and 8  |
  | A larger one, once       | 11              | 11           |

  Everybody's own check was green, and nobody used `any`, `as`, `!` or a silenced error. Without the skills, all three small agents reported a fault before the state it explains, two let the old answer of the shell win over a newer event, and one took a return for the first sight. The one failure with the skills is the order inside the baseline.

- **What this does not say:** four agents on each side are few. The larger one read the compiled code of the package and needed no skill. The sentence about unknown was added between the first round and the second, and the one about the order after both, so no number here shows whether they help. One assertion was taken out after the first round, because the ticket never asked for it; every number is counted without it.
- **Checks:** `pnpm lint:skills`, `pnpm verify:snippets` and `pnpm test:evals`, which proves that the ticket can be solved and that the app alone does not solve it.
