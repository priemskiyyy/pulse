import { oracleProperty, pass } from "@tanstack/oracles";
import fc from "fast-check";
import { changeTold } from "src/laws/checks/changeTold";
import { compareTold } from "src/laws/checks/compareTold";
import { observeLife } from "src/laws/checks/observeLife";
import { timedObserveArbitrary } from "src/laws/histories/actions";
import { createLife } from "src/laws/histories/createLife";
import { foldHistory } from "src/laws/truth/foldHistory";
import type { ObserveAction } from "src/laws/types/Action";

/*
 * `observedAway` is the time between a departure that was seen and the next entry, or `null` when
 * nobody can know it.
 *
 *   foreground 1, background 2, foreground 5     // -> 3
 *   foreground 1, background 2, foreground 2     // -> 0, which is not null
 *   background 2, foreground 5                   // -> null: a baseline is no departure
 *   background 2, again 1, foreground 5          // -> null: the clock went back in between
 *   background 2, again "throws", foreground 5   // -> null: the clock failed in between
 *   background, 7 then 5, foreground 9           // -> null: the departure itself went back
 *
 * A step back can hide in an observation that changes nothing. A phone that corrects its clock
 * while the app is away, and then repeats the state it is in, must not lead to a time that is
 * negative or an hour too long. So every sample counts, also the one of a repeat.
 *
 * How the oracle knows: it keeps the last time it saw and the time of the last departure, and
 * forgets the departure at each sample that failed or went back. It compares every event with its
 * times, and every report about the clock.
 *
 * Not here: a difference that is too large for a number (reduceObservation.test.ts).
 */
const LAWS = {
  away: "the away time is entry minus departure, or null when a sample between them cannot be trusted",
  report: "each bad sample is reported once, and never stops an event",
};

const create = (
  phase: ObserveAction["phase"],
  clock: ObserveAction["clock"],
): ObserveAction => ({
  kind: "observe",
  phase,
  interaction: "unavailable",
  clock,
});

const HISTORY_LENGTH = 24;

const append =
  (...story: ObserveAction[]) =>
  (generated: ObserveAction[]) => [
    // The story starts its own clock, so what came before may not be later than its first sample.
    ...generated
      .slice(0, HISTORY_LENGTH - story.length)
      .map((action) => ({ ...action, clock: 0 })),
    ...story,
  ];

oracleProperty({
  id: "pulse/away",
  law: {
    statement:
      "For every `foreground` event, `observedAway` is its time minus the time of the departure before it, if the departure was seen and every sample from the departure to the entry was finite and not earlier than the one before. Else it is null. A bad sample is reported once, and the event comes anyway.",
    authority: "docs/states-and-transitions.md, Observed away time",
    limits:
      "The clock is asked once for each observation. How far it runs while nobody asks is not known to Pulse, and not to the oracle.",
  },
  owns: [
    "src/utils/internal/commit/reduceObservation.ts",
    "src/utils/internal/intake/sampleClock.ts",
  ],
  histories: {
    arbitrary: fc.array(timedObserveArbitrary, { maxLength: HISTORY_LENGTH }),
    runs: 200,
    fixedSeeds: [20_261_225],
    states: ["a time", "zero", "no time", "a bad sample"],
    constructed: [
      {
        name: "an ordinary absence",
        enters: ["a time"],
        build: append(
          create("foreground", 1),
          create("background", 2),
          create("foreground", 5),
        ),
      },
      {
        name: "back in the same millisecond",
        enters: ["zero"],
        build: append(
          create("foreground", 1),
          create("background", 2),
          create("foreground", 2),
        ),
      },
      {
        name: "found in the background",
        enters: ["no time"],
        build: append(
          create("unknown", 1),
          create("background", 2),
          create("foreground", 5),
        ),
      },
      {
        name: "the clock goes back while away",
        enters: ["no time", "a bad sample"],
        build: append(
          create("foreground", 1),
          create("background", 5),
          create("background", 3),
          create("foreground", 9),
        ),
      },
      {
        name: "the clock fails while away",
        enters: ["no time", "a bad sample"],
        build: append(
          create("foreground", 1),
          create("background", 2),
          create("background", "throws"),
          create("foreground", 5),
        ),
      },
      {
        name: "the departure goes back",
        enters: ["no time", "a bad sample"],
        build: append(
          create("foreground", 7),
          create("background", 5),
          create("foreground", 9),
        ),
      },
    ],
  },
  resolve: (steps) => createLife({ steps }),
  model: foldHistory,
  reached: (_life, _trace, { told }) =>
    told.flatMap((entry) => {
      if (entry.who === "error") {
        return ["a bad sample"];
      }

      if (entry.who !== "foreground") {
        return [];
      }

      if (entry.observedAway === null) {
        return ["no time"];
      }

      return [entry.observedAway === 0 ? "zero" : "a time"];
    }),
  driver: observeLife,
  check: (_life, trace, { told }) =>
    compareTold(trace, told, {
      law: LAWS.away,
      who: ["background", "foreground"],
    }) ??
    compareTold(trace, told, { law: LAWS.report, who: ["error"] }) ??
    pass,
  calibrations: [
    {
      name: "zero is taken for unknown",
      law: LAWS.away,
      history: { constructed: "back in the same millisecond" },
      corrupt: (trace) =>
        changeTold(trace, (entry) =>
          entry.who === "foreground" && entry.observedAway === 0
            ? [{ ...entry, observedAway: null }]
            : null,
        ),
    },
    {
      name: "a time across a clock that went back",
      law: LAWS.away,
      history: { constructed: "the clock goes back while away" },
      corrupt: (trace) =>
        changeTold(trace, (entry) =>
          entry.who === "foreground" && entry.observedAt === 9
            ? [{ ...entry, observedAway: 4 }]
            : null,
        ),
    },
    {
      name: "a clock that failed is not reported",
      law: LAWS.report,
      history: { constructed: "the clock fails while away" },
      corrupt: (trace) =>
        changeTold(trace, (entry) => (entry.who === "error" ? [] : null)),
    },
  ],
});
