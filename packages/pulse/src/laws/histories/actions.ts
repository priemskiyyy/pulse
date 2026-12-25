import fc from "fast-check";
import type { Action, ObserveAction } from "src/laws/types/Action";
import type { History } from "src/laws/types/History";

type Clock = ObserveAction["clock"];

type Reaction = History["reactions"][number];

const createObserve = (clock: fc.Arbitrary<Clock>) =>
  fc.record<ObserveAction>({
    kind: fc.constant("observe"),
    phase: fc.constantFrom("foreground", "background", "unknown"),
    // Weighted to the only one that a background may carry, or every second background would be a refused one.
    interaction: fc.constantFrom(
      "unavailable",
      "unavailable",
      "available",
      "unknown",
    ),
    clock,
  });

/** What the source says, while the clock stands still. */
export const observeArbitrary = createObserve(fc.constant(0));

/** The same with a clock of few values, so that equal times and steps back are common. */
export const timedObserveArbitrary = createObserve(
  fc.constantFrom<Clock[]>(0, 1, 2, 3, 5, 7, 9, -2, Number.NaN, "throws"),
);

/** Everything except an end, so that a long history stays alive. */
export const livingArbitrary = fc.oneof<fc.WeightedArbitrary<Action>[]>(
  { weight: 6, arbitrary: timedObserveArbitrary },
  { weight: 1, arbitrary: createObserve(fc.constant("speaks")) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant("report") }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant("throw") }) },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant("start") }) },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("join"),
      group: fc.constantFrom("state", "background", "foreground"),
    }),
  },
  {
    weight: 1,
    arbitrary: fc.record({
      kind: fc.constant("leave"),
      registration: fc.nat(5),
    }),
  },
);

/** Everything, with an end from a caller or from the clock. */
export const actionArbitrary = fc.oneof<fc.WeightedArbitrary<Action>[]>(
  { weight: 10, arbitrary: livingArbitrary },
  { weight: 1, arbitrary: fc.record({ kind: fc.constant("dispose") }) },
  { weight: 1, arbitrary: createObserve(fc.constant("disposes")) },
);

export const createReactions = (action: fc.Arbitrary<Action>) =>
  fc.array(fc.record<Reaction>({ at: fc.nat(20), action }), { maxLength: 4 });
