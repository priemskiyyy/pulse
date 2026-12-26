# Contributing

Use Node 22.18, 24.11 or 26, or a later one of these lines, and the pnpm version pinned in `package.json`.

```sh
pnpm install --frozen-lockfile
pnpm check
```

`pnpm check` runs these side by side, prints one line for each and ends with one that counts them. After `pnpm build`, each also runs alone.

| Command                | Fails when                                                                                                              |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `pnpm lint:typescript` | something does not compile on TypeScript 6 or 7, the core also without DOM or Node types                                |
| `pnpm lint:eslint`     | a rule of [AGENTS.md](AGENTS.md) is broken                                                                              |
| `pnpm test:lint`       | a lint rule stopped working                                                                                             |
| `pnpm test:any`        | a name, a written type or the answer of a function is `any`, also when nobody wrote it                                  |
| `pnpm test:unit`       | a test fails                                                                                                            |
| `pnpm test:oracles`    | the core breaks one of the [laws](docs/internals/architecture.md#the-laws)                                              |
| `pnpm verify:snippets` | an example in the documentation or in a skill does not compile                                                          |
| `pnpm lint:prettier`   | a file is not formatted; `pnpm format` does it                                                                          |
| `pnpm lint:skills`     | a skill is not valid                                                                                                    |
| `pnpm test:package`    | a package cannot be packed, installed and used, or an entry reaches another platform. It installs from the npm registry |
| `pnpm test:size`       | an entry is over its budget                                                                                             |
| `pnpm build:docs`      | a link inside the documentation leads nowhere                                                                           |
| `pnpm verify:docs`     | a page breaks a rule of the prose, or a link in any page leads nowhere                                                  |
| `pnpm verify:release`  | a version, a peer range or the changelog does not fit the release                                                       |

`pnpm check:release` adds `pnpm test:mutation`: it plants the mistakes of `scripts/mutants.mjs` one at a time, and the tests have to notice each. A mistake exists only in what Vitest loads, so no file changes, and `pnpm test:mutation browser` plants only those that name the browser. `pnpm test:browser` runs both labs in Chromium with Playwright. `xvfb-run -a sh -c "openbox & pnpm test:engines"` runs the browser lab in Firefox and WebKitGTK on Linux, and needs `xdotool`, `openbox` and both browsers with their drivers: `geckodriver` and `WebKitWebDriver`. `pnpm test:tear` plays stories of two Pulses on one page and on one phone, and needs [Bun](https://bun.sh). `pnpm attack` runs what takes minutes: the orders two steps longer, 5,000 stories, the planted mistakes and the ticket of the eval. `pnpm attack orders` runs only that one, and CI runs all of them at night.

`pnpm lint:canon` runs the shared rules of Canon from a built checkout, named by `ASSAY_CANON`. It is not part of `pnpm check`, because Canon is private. Read what `--fix` did: two of its rewrites are switched off in `scripts/lint-canon.mjs`, because one would break older Hermes engines.

TypeScript 7 lives in `tools/typescript-7`, beside the 6 that ESLint and the build need. It sees a `.svelte` file only through the content mapper that `packages/svelte/tsconfig.json` names.

## Layout

- `packages/pulse/src/index.ts`, `browser.ts`, `react-native.ts` and `testing.ts` are the core entry points. They only re-export, and `src/index.test.ts` pins what each one exports.
- `src/types/` holds one public type per file; `src/types/internal/` the ones no entry exports.
- `src/utils/` holds the core: `Pulse.ts`, `PulseError.ts`, `constants/` and `internal/` for the intake, the reducer and error reporting.
- `src/adapters/<name>/` holds one adapter: its factory, its tests and fixture, and its own `types/`, `utils/` and `utils/constants/`.
- `packages/react` is `@priemskiyyy/pulse-react`, `packages/solid` is `@priemskiyyy/pulse-solid` and `packages/vue` is `@priemskiyyy/pulse-vue` and `packages/svelte` is `@priemskiyyy/pulse-svelte`: `context/` holds the provider, `hooks/`, `primitives/`, `composables/` or `utilities/` the rest. The Svelte binding imports by relative path, since `svelte-package` rewrites no aliases. `src/testing/` the mock adapter, the test clock and the conformance suite.
- `*.contracts.ts` files are type checked and never run: they pin the public types, with `@ts-expect-error` negatives.
- `examples/shared` holds the lab both example apps share and the compiled integration recipes; `examples/react` and `examples/expo` the apps for exercising real hosts.

## Code

The rules are in [AGENTS.md](AGENTS.md) and enforced by `eslint.config.js`. In short: types before runtime checks, guard clauses instead of compound conditions, a helper with one caller inlined unless it names a whole stage, no `interface`, `enum`, `switch`, `any`, `as`, `!`, `void`, `readonly` or relative imports, and no import across platforms: the core imports no React, React Native, DOM global or test runner, and nothing schedules a timer.

## Adapters

An adapter is a plain `{ name, available, observe }` that never imports its platform. The contract and the conformance suite are in [custom adapters](docs/custom-adapters.md).

## Testing

Tests sit beside the source as `<Source>.test.ts`, as flat `test()` calls named for the invariant, with the spec's scenario ID (`C-`, `B-`, `N-`, `R-`) when there is one. Watch a new test fail before trusting it: break the code on purpose. Interleavings are driven by reentrancy and a manual clock, never by sleeping.

The laws live in `packages/pulse/src/laws`: what has to be true for every story, checked against a simple truth that is written from the documentation. A change of what Pulse tells changes the documentation first, then `truth/`, and the code last. Never make a law weaker to get a green run.

## Documentation

Pages under `docs/` start with a small working example, qualify every guarantee with the condition that breaks it, and use relative links. No em dashes, no agent names, no generated-by footers.

## Skills

Each package's `skills/` folder ships in its npm package and teaches coding agents to use it, through [TanStack Intent](https://tanstack.com/intent). `pnpm check` validates the skills, and `verify-snippets.mjs` compiles their examples against the built packages, as it does the documentation's. A change to an API or behavior a skill describes updates that skill in the same commit. Record the outcome with `pnpm exec intent maintainer review --updated "<what changed>"`, or `--unchanged "<why>"` when no skill needed a change, so `pnpm exec intent maintainer check` passes.

`evals/` measures whether the skills help. `node evals/run.mjs prepare <folder>` makes a small app with the package of today and one ticket, for an agent that has never seen this repository; `--without-skills` makes the same one without them. `node evals/run.mjs grade <folder>` grades the work with tests that the agent does not know, and `pnpm test:evals` proves that the ticket can be solved and that the app does not solve it by itself. The results are in `_artifacts/skill_spec.md`.
