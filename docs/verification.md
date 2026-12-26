---
description: "What the automated tests prove about Pulse, what they cannot, and which platform exercises are still unverified."
---

# Verification

A green test run proves the core's rules, the adapters' mappings against fakes, and what Chromium, Firefox and WebKitGTK really do on Linux. It does not prove what Safari or a device delivers.

## Evidence tiers

| Tier                          | Status                           | What it establishes                                                                               |
| ----------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------- |
| Core and model tests          | automated                        | Snapshots, transitions, timing, ordering, reentrancy, ownership, error containment                |
| Generated traces              | automated, fixed seeds           | The runtime agrees with an independent oracle; metamorphic properties hold                        |
| The laws of the core          | automated, any seed              | Whole lives of a Pulse agree with a fold of what the source said, in every order                  |
| Two Pulses on one host        | automated, any seed              | Both agree with a page or a phone while each starts or ends inside the other                      |
| Mutation tests                | automated                        | Every silent rule is defended by a test that goes red when it is weakened                         |
| Browser adapter on jsdom      | automated                        | Mapping, listener registration and cleanup, the pagehide latch, sampling races                    |
| Native adapter on a fake      | automated                        | iOS and Android mapping, Android focus evidence, baseline races, cleanup                          |
| React on jsdom and a server   | automated                        | Passive subscriptions, Strict Mode, source replacement, server render, hydration                  |
| Packed tarball consumer       | automated                        | Exports, declarations without DOM or Node types, platform isolation, Node smoke run               |
| Browser lab in Chromium       | automated                        | A real page load, ordinary back navigation, disposal, the Expo web build                          |
| Expo native bundles           | automated                        | Metro resolves the React Native entry for iOS and Android                                         |
| Tab switch                    | automated, all three             | Visibility and focus as the browser changes them, one pair of events for each trip                |
| Minimizing a window           | automated, all three             | The same, for a window that goes down and comes back                                              |
| Back/forward cache            | automated, all three             | A persisted restore: the same document and Pulse, live listeners, one foreground                  |
| Freeze and resume             | automated, Chromium              | In the cache, and in a hidden tab through the DevTools protocol                                   |
| Another window in front       | automated, Firefox and WebKitGTK | Interaction goes and comes back, phase stays, no event. Chromium 159 did the same once, by script |
| A frame that is still loading | automated, all three             | The adapter follows the frame to its real document                                                |
| Discarding a tab              | run once, by script              | Chromium 159: the page starts over with a new Pulse, foreground and without an event              |
| Safari                        | not yet verified                 | Every row above that names a browser. WebKitGTK has its engine, not its windows                   |
| Physical iOS and Android      | not yet verified                 | AppState and focus order on real devices, interruptions, multi-window                             |

An unverified tier is unverified, never a passing mock test. Playwright keeps every page visible and switches the back/forward cache off, so `examples/host.spec.ts` starts a Chromium with the cache on and only connects to it. It counts as a restore only because `pageshow.persisted` is true and the document token is the same; a `page.goBack()` that loads the page again is no evidence.

"All three" are Chromium, Firefox and WebKitGTK. `examples/engines.spec.ts` drives the last two through their own drivers, because the builds that Playwright brings keep every page visible too. The tabs and the windows change as they do for a person: by the keyboard and by the window manager.

## Scenario catalog

The specification names 200 scenarios. The tests carry their IDs:

- `C-001` to `C-072`, the core: `src/utils/*.test.ts` and `src/utils/internal/**`.
- `B-001` to `B-046`, the browser adapter: `src/adapters/browser/**`. `B-047`, a real back/forward cache restore, is in `examples/host.spec.ts`.
- `N-001` to `N-030`, the native adapter: `src/adapters/react-native/**`. `N-031`, device multi-window and credential picker traces, is a host exercise.
- `R-001` to `R-021`, the framework bindings: `packages/{react,solid,vue,svelte}/src/**`, each rendered on the server and hydrated.
- `I-001` to `I-011` and `I-017`, integrations: `examples/shared/recipes/**`.
- `P-001` to `P-015`, packaging: `scripts/verify-packages.mjs`, `scripts/measure-size.mjs` and `scripts/verify-release.mjs`.

Malformed snapshots and options are ruled out by the types and the `*.contracts.ts` files instead of runtime checks; see [decisions](decisions.md). Host failures are not type errors: a throwing document getter leaves only its own axis unknown and is reported after that state, and a setup that throws removes every listener it had installed.

## Running a platform exercise

The [browser lab](https://github.com/priemskiyyy/pulse/tree/main/examples/react) and the [Expo lab](https://github.com/priemskiyyy/pulse/tree/main/examples/expo) list their manual exercises and record the raw host signals next to the Pulse commits. The browser lab exports both as JSON.

## Ten minutes with a phone

Nobody has done this yet. Start the Expo lab with `pnpm --filter example-expo dev`, open it on the phone, and compare its timeline with this list, once on iOS and once on Android. Each line says all that may happen: one event more or less is a finding.

| Do this                                                 | iOS                                                                     | Android                                                           |
| ------------------------------------------------------- | ----------------------------------------------------------------------- | ----------------------------------------------------------------- |
| 1. Open the lab                                         | Foreground, and no event                                                | Foreground, and no event; interaction may be unknown              |
| 2. Pull the notifications down, and push them up again  | Interaction is unavailable, then available; no event                    | The same, from `blur` and `focus`                                 |
| 3. Open the app switcher, and go back to the lab        | One of two: only interaction changes, or one background, one foreground | The same choice; write down which one                             |
| 4. Go to the home screen, count to ten, and come back   | One background, one foreground, away about ten seconds                  | The same; interaction is unknown until the next `focus` or `blur` |
| 5. Lock the phone, count to ten, and unlock it          | One background, one foreground, away about ten seconds                  | The same                                                          |
| 6. Close the lab in the app switcher, and open it again | It starts at unknown; nothing is told about the time before             | The same                                                          |
| 7. Put two apps side by side, and touch the other one   | Only on an iPad; write down what the lab says                           | Write down what the lab says; the phase should stay foreground    |

Then change the row "Physical iOS and Android" above to what really ran, with the device, the version of its system, and whether it was a development or a release build. A simulator does not count for this row.

## Reporting a platform exercise

Record the package revision, the exact browser or device and runtime versions, the build and launch configuration, the scenario IDs exercised, the raw signals next to the Pulse commits, the result, and any discrepancy. Label simulator evidence as simulator evidence.
