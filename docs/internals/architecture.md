---
description: "How a Pulse turns adapter observations into commits and transitions: ownership states, intake, the reducer, delivery order and the invariants each test guards."
---

# Architecture

```text
adapter.observe ─► intake (copy, validate, sample clock) ─► FIFO queue
                                                           │
            ┌──────────────────────────────────────────────┘
            ▼
reduceObservation ─► commit snapshot ─► state listeners ─► transition listeners
                                         ─► reported errors ─► commit diagnostic
```

## Ownership

```text
CREATED ─► STARTING ─► RUNNING ─► DISPOSED
   │           └──► FAILED ──────► DISPOSED
   └─ unavailable ─► RUNNING, observing nothing
CREATED, STARTING ───────────────► DISPOSED
```

`Pulse` holds its ownership as a discriminated union. Only `STARTING` and `RUNNING` carry the observation token; an observer callback whose token is not the current one is ignored, so a failed or disposed observation can never publish. `start()` takes the ownership and then calls `available()`, so a `start()` or a `dispose()` from inside the probe meets a start that is under way. When the answer is false, the instance runs with no observation. During setup, observations are only queued: nothing is delivered before the adapter's cleanup is owned. A dispose during setup runs that cleanup once, as soon as setup returns.

## Intake and the reducer

`#accept` reads the snapshot once into its interned state (`readObservation`) and samples the clock once (`sampleClock`), then queues the record at the place it had before the clock was called. `now` is a function of the application, and what the source says while it runs came later. A `dispose()` from inside `now` drops the record. `reduceObservation` is pure: the previous timeline and one observation in, the next timeline, an optional commit, an optional frozen event and whether the clock rolled back out. The clock is checked before duplicates, because a duplicate can reveal a discontinuity.

## Delivery

The queue drains while running and not already draining, so an observation made from any callback waits behind the current commit. Both listener groups are copied before the first callback; a registration removed before its turn is skipped; disposal clears the registries, which silences the rest of the commit, and empties the queue.

## The laws

`packages/pulse/src/laws` checks the core and both adapters against what the documentation says, not against the code. Nothing in it ships.

| Law                                                                                                                                            | Checked by                      |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `foreground` and `background` come only between two known phases that differ, and each of these crossings is told once                         | `edges.oracle.property.test.ts` |
| Unknown never becomes a known value by itself, and an absence is timed only when both ends of it were observed                                 | `away.oracle.property.test.ts`  |
| What comes in while something is told waits for its turn: nothing is lost, nothing is told twice, and the order stays                          | `turns.oracle.property.test.ts` |
| After `dispose()` nothing is told, wherever it was called from, and the source is let go exactly once                                          | `end.oracle.property.test.ts`   |
| Two Pulses on one page or one phone both say what the host says, and an ended one leaves no listener, says nothing and keeps its last snapshot | `page.tear.ts`, `phone.tear.ts` |

The first four compare the real Pulse with `truth/foldHistory.ts`: a plain loop over the list of what the source said, written from the documentation, that uses no code of Pulse. It is short enough to be read at once, and it is the first place to look at when the two disagree: the checker can be wrong too. `orders.test.ts` needs no such fold. It plays every order of a few steps and checks the laws on what was told.

`pnpm test:oracles` runs the four, `pnpm test:orders` every order of four steps, and `PULSE_DEPTH=6 pnpm test:orders` every order of six. `pnpm test:tear` runs the two models, which need Bun; `PULSE_RUNS` says how many stories. A failure prints the shortest story it found and how to play it again. `pnpm attack` runs the long versions one after the other, and so does CI at night.

## Invariants and their tests

| Invariant                                              | Guarded in                                     |
| ------------------------------------------------------ | ---------------------------------------------- |
| Construction and subscription observe nothing          | `Pulse.test.ts` C-001, C-005                   |
| Setup cannot publish before its cleanup is owned       | `Pulse.test.ts` C-009, C-010, C-013            |
| Equal state keeps identity and sequence                | `transitions.test.ts` C-029, reducer pairs     |
| Only adjacent known phase changes are transitions      | `reduceObservation.test.ts`, `oracle.test.ts`  |
| An unknown phase breaks edges and timing               | C-032, C-033, C-034, the oracle                |
| Reentrant input waits behind the current commit        | `delivery.test.ts` C-058, C-063, C-064         |
| Listener membership is fixed before the first callback | C-059, C-060, C-061                            |
| Timing is sampled at intake; anomalies void the pair   | C-050 to C-057                                 |
| Disposal stops every later callback                    | C-068, C-070, the disposal property            |
| No entry reaches another platform                      | `verify-lint-rules.mjs`, `verify-packages.mjs` |
