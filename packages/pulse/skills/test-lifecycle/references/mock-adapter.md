# Mock adapter

`createMockAdapter({ initial?, deferInitial? })` answers:

| Member                     | What it does                                                                           |
| -------------------------- | -------------------------------------------------------------------------------------- |
| `adapter`                  | The `LifecycleAdapter` to pass to `new Pulse`                                          |
| `emit(state)`              | Sets the source snapshot and reports it to every open observation, duplicates included |
| `error(error)`             | Reports an error to every open observation; the state does not change                  |
| `resolveInitial()`         | With `deferInitial: true`, reports each held baseline that no later `emit` replaced    |
| `stats()`                  | A frozen copy of the observations started, closed and active                           |
| `unsafe.emitAfterCleanup`  | Calls the latest observation after its cleanup, for hostile tests                      |
| `unsafe.errorAfterCleanup` | Reports an error to the latest observation after its cleanup, for hostile tests        |

- `emit` before `start()` changes the snapshot that `start()` will report as its baseline.
- `emit`, `error` and `resolveInitial` from inside a callback come after what is still being told.
- A duplicate `emit` reaches Pulse, which commits nothing: no notification and no new sequence.
- `stats()` answers `{ observationsStarted, observationsClosed, activeObservations }`.
