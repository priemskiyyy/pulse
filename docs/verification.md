---
description: "What the automated tests prove about Pulse, what they cannot, and which platform exercises are still unverified."
---

# Verification

A green test run proves the core's rules, the adapters' mappings against fakes, and what Chromium, Firefox and WebKitGTK really do on Linux. It does not prove what Safari or a device delivers.

## Evidence tiers

| Tier                          | Status                           | What it establishes                                                                                                                                                                                                   |
| ----------------------------- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Core and model tests          | automated                        | Snapshots, transitions, timing, ordering, reentrancy, ownership, error containment                                                                                                                                    |
| Generated traces              | automated, fixed seeds           | The runtime agrees with an independent oracle; metamorphic properties hold                                                                                                                                            |
| The laws of the core          | automated, any seed              | Whole lives of a Pulse agree with a fold of what the source said, in every order                                                                                                                                      |
| Two Pulses on one host        | automated, any seed              | Both agree with a page or a phone while each starts or ends inside the other                                                                                                                                          |
| Mutation tests                | automated                        | Every silent rule is defended by a test that goes red when it is weakened                                                                                                                                             |
| Browser adapter on jsdom      | automated                        | Mapping, listener registration and cleanup, the pagehide latch, sampling races                                                                                                                                        |
| Native adapter on a fake      | automated                        | iOS and Android mapping, Android focus evidence, baseline races, cleanup                                                                                                                                              |
| React on jsdom and a server   | automated                        | Passive subscriptions, Strict Mode, source replacement, server render, hydration                                                                                                                                      |
| Packed tarball consumer       | automated                        | Exports, declarations without DOM or Node types, platform isolation, Node smoke run                                                                                                                                   |
| Browser lab in Chromium       | automated                        | A real page load, ordinary back navigation, disposal, the Expo web build                                                                                                                                              |
| Expo native bundles           | automated                        | Metro resolves the React Native entry for iOS and Android                                                                                                                                                             |
| Tab switch                    | automated, all three             | Visibility and focus as the browser changes them, one pair of events for each trip                                                                                                                                    |
| Minimizing a window           | automated, all three             | The same, for a window that goes down and comes back                                                                                                                                                                  |
| Back/forward cache            | automated, all three             | A persisted restore: the same document and Pulse, live listeners, one foreground                                                                                                                                      |
| Freeze and resume             | automated, Chromium              | In the cache, and in a hidden tab through the DevTools protocol                                                                                                                                                       |
| Another window in front       | automated, Firefox and WebKitGTK | Interaction goes and comes back, phase stays, no event. Chromium 159 did the same once, by script                                                                                                                     |
| A frame that is still loading | automated, all three             | The adapter follows the frame to its real document                                                                                                                                                                    |
| Discarding a tab              | run once, by script              | Chromium 159: the page starts over with a new Pulse, foreground and without an event                                                                                                                                  |
| Safari                        | not yet verified                 | Every row above that names a browser. WebKitGTK has its engine, not its windows                                                                                                                                       |
| Physical iOS and Android      | run once, by script              | An iPhone 12 Pro (iOS 18.3) and a Galaxy A14 (Android 15): the order of AppState and focus, the notifications, and two apps side by side on the Galaxy. [What it showed, and what is open](#ten-minutes-with-a-phone) |

An unverified tier is unverified, never a passing mock test. Playwright keeps every page visible and switches the back/forward cache off, so `examples/host.spec.ts` starts a Chromium with the cache on and only connects to it. It counts as a restore only because `pageshow.persisted` is true and the document token is the same; a `page.goBack()` that loads the page again is no evidence.

"All three" are Chromium, Firefox and WebKitGTK. `examples/engines.spec.ts` drives the last two through their own drivers, because the builds that Playwright brings keep every page visible too. The tabs and the windows change as they do for a person: by the keyboard and by the window manager.

## Scenario catalog

The specification names 200 scenarios. The tests carry their IDs:

- `C-001` to `C-072`, the core: `src/utils/*.test.ts` and `src/utils/internal/**`.
- `B-001` to `B-046`, the browser adapter: `src/adapters/browser/**`. `B-047`, a real back/forward cache restore, is in `examples/host.spec.ts`.
- `N-001` to `N-030`, the native adapter: `src/adapters/react-native/**`. `N-031`, device multi-window and credential picker traces, is a host exercise: two apps side by side ran once on Android, a credential picker never.
- `R-001` to `R-021`, the framework bindings: `packages/{react,solid,vue,svelte}/src/**`, each rendered on the server and hydrated.
- `I-001` to `I-011` and `I-017`, integrations: `examples/shared/recipes/**`.
- `P-001` to `P-015`, packaging: `scripts/verify-packages.mjs`, `scripts/measure-size.mjs` and `scripts/verify-release.mjs`.

Malformed snapshots and options are ruled out by the types and the `*.contracts.ts` files instead of runtime checks; see [decisions](decisions.md). Host failures are not type errors: a throwing document getter leaves only its own axis unknown and is reported after that state, and a setup that throws removes every listener it had installed.

## Running a platform exercise

The [browser lab](https://github.com/priemskiyyy/pulse/tree/main/examples/react) and the [Expo lab](https://github.com/priemskiyyy/pulse/tree/main/examples/expo) list their manual exercises and record the raw host signals next to the Pulse commits. The browser lab exports both as JSON.

## Ten minutes with a phone

Start the Expo lab with `pnpm --filter example-expo dev`, open it on the phone, and compare its timeline with this list. Each line says all that may happen: one event more or less is a finding.

On 29 December 2026 the list ran on an iPhone 12 Pro (iOS 18.3) and a Samsung Galaxy A14 (Android 15), as release builds of the lab at `88f7758` with Hermes and React Native 0.86.3. The copies on the phones also wrote every row of the timeline to the device's log, and the one on the iPhone had another bundle identifier. A script sent the gestures, opened the lab again and ended its process, so nobody touched its card in the app switcher. A line that did not run says so, and then what it should show.

| Do this                                                | iOS                                                                                                                            | Android                                                                                                                                            |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Open the lab                                        | It began with `inactive`: foreground, interaction unavailable, and available 0.3 s later. No event                             | Foreground, interaction unknown. No event                                                                                                          |
| 2. Pull the notifications down, and push them up again | Two pairs: interaction was unavailable, available, unavailable again 9 ms later, and available when they were closed. No event | One pair, from `blur` and `focus`: unavailable, then available. No event                                                                           |
| 3. Open the app switcher, and go back to the lab       | Only interaction changed. No event                                                                                             | `blur`, and `background` half a second later: one background, one foreground, away 3.8 s. Interaction was unknown until `focus`, 0.1 s later       |
| 4. Go to the home screen, count to ten, and come back  | One background, one foreground, away 10.4 s                                                                                    | One background, one foreground, away 10.1 s. `background` came before `blur`, so interaction was unavailable until `focus`, 0.2 s after the return |
| 5. Lock the phone, count to ten, and unlock it         | Did not run. It should be one background, one foreground, away about ten seconds                                               | Did not run. It should be the same                                                                                                                 |
| 6. End the lab, and open it again                      | It started at unknown, and nothing was told about the time before                                                              | The same                                                                                                                                           |
| 7. Put two apps side by side, and touch the other one  | Did not run, it takes an iPad. Write down what the lab says                                                                    | With the other app in front the phase stayed foreground and interaction was unavailable. No event                                                  |

After 33 seconds on the home screen the lab refreshed its stale data once, on both phones.

Still open: the lock screen, a credential picker, an iPad, and other versions of iOS and Android. When you run one of them, change the row "Physical iOS and Android" above to what really ran, with the device, the version of its system, and whether it was a development or a release build. A simulator does not count for this row.

## Reporting a platform exercise

Record the package revision, the exact browser or device and runtime versions, the build and launch configuration, the scenario IDs exercised, the raw signals next to the Pulse commits, the result, and any discrepancy. Label simulator evidence as simulator evidence.
