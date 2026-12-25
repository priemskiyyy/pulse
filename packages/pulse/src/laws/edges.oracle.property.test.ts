import { oracleProperty, pass } from "@tanstack/oracles";
import fc from "fast-check";
import { changeTold } from "src/laws/checks/changeTold";
import { compareRest } from "src/laws/checks/compareRest";
import { compareTold } from "src/laws/checks/compareTold";
import { observeLife } from "src/laws/checks/observeLife";
import { observeArbitrary } from "src/laws/histories/actions";
import { createLife } from "src/laws/histories/createLife";
import { foldHistory } from "src/laws/truth/foldHistory";
import type { ObserveAction } from "src/laws/types/Action";

/*
 * Foreground and background are told only between two known phases that differ, and unknown stays
 * unknown until the source says something else.
 *
 *   foreground, background, foreground   // -> one `background`, one `foreground`
 *   unknown, foreground                  // -> a new snapshot, no event: a discovery is no return
 *   foreground, unknown, background      // -> three snapshots, no event: nobody saw the way
 *   foreground, foreground               // -> nothing
 *   background with an interaction       // -> unknown
 *
 * A page that comes back from the back/forward cache says pagehide, then unknown, then foreground.
 * An app that refetches on every `foreground` must not refetch for that, and an app that counts
 * returns must not count it. So the way across an unknown phase is no edge, in both directions.
 *
 * How the oracle knows: it folds the list of what the source said into a phase and an interaction,
 * with a loop, and looks at each pair of neighbours. It compares every snapshot, every event with
 * its `from`, `to` and `sequence`, and the snapshot at the end.
 *
 * Not here: times (away), calls from inside a callback (turns), an end (end).
 */
const LAWS = {
  edge: "an event comes only between two known phases that differ",
  snapshot: "every change is told once, and a repeat is not told",
  end: "the last snapshot is the last thing the source said",
};

const create = (
  phase: ObserveAction["phase"],
  interaction: ObserveAction["interaction"] = "unavailable",
): ObserveAction => ({ kind: "observe", phase, interaction, clock: 0 });

const isRefused = ({ phase, interaction }: ObserveAction) =>
  phase === "background" && interaction !== "unavailable";

const describePair = (from: ObserveAction | undefined, to: ObserveAction) => {
  if (isRefused(to)) {
    return "a background that claims an interaction";
  }

  const before = from !== undefined && isRefused(from) ? undefined : from;
  const phase = before?.phase ?? "unknown";

  if (phase !== to.phase) {
    return `${phase} to ${to.phase}`;
  }

  return (before?.interaction ?? "unknown") === to.interaction
    ? "a repeat"
    : "only the interaction";
};

const STATES = [
  "foreground to background",
  "background to foreground",
  "unknown to foreground",
  "unknown to background",
  "foreground to unknown",
  "background to unknown",
  "only the interaction",
  "a repeat",
  "a background that claims an interaction",
];

const HISTORY_LENGTH = 24;

const append =
  (...story: ObserveAction[]) =>
  (generated: ObserveAction[]) => [
    ...generated.slice(0, HISTORY_LENGTH - story.length),
    ...story,
  ];

oracleProperty({
  id: "pulse/edges",
  law: {
    statement:
      "For every list of observations, `background` comes exactly at foreground to background, `foreground` exactly at background to foreground, each with the snapshots before and after it, and every change of the snapshot is told once.",
    authority: "docs/states-and-transitions.md, What counts as a transition",
    limits:
      "One source that says one thing after the other, and nobody acts from inside a callback.",
  },
  owns: [
    "src/utils/internal/commit/reduceObservation.ts",
    "src/utils/internal/intake/readObservation.ts",
  ],
  histories: {
    arbitrary: fc.array(observeArbitrary, { maxLength: HISTORY_LENGTH }),
    runs: 200,
    fixedSeeds: [20_261_225],
    states: STATES,
    constructed: [
      {
        name: "there and back",
        enters: ["foreground to background", "background to foreground"],
        build: append(
          create("foreground"),
          create("background"),
          create("foreground", "available"),
        ),
      },
      {
        name: "across unknown, both ways",
        enters: [
          "foreground to unknown",
          "unknown to background",
          "background to unknown",
          "unknown to foreground",
        ],
        build: append(
          create("foreground"),
          create("unknown"),
          create("background"),
          create("unknown", "unknown"),
          create("foreground"),
        ),
      },
      {
        name: "said twice",
        enters: ["a repeat", "only the interaction"],
        build: append(
          create("foreground"),
          create("foreground"),
          create("foreground", "available"),
        ),
      },
      {
        name: "a background that cannot be",
        enters: ["a background that claims an interaction"],
        build: append(create("foreground"), create("background", "available")),
      },
    ],
  },
  resolve: (steps) => createLife({ steps }),
  model: foldHistory,
  reached: ({ steps }) => {
    const said = steps.filter((step) => step.kind === "observe");

    return said.map((step, at) => describePair(said[at - 1], step));
  },
  driver: observeLife,
  check: (_, trace, expected) =>
    compareTold(trace, expected.told, {
      law: LAWS.edge,
      who: ["background", "foreground"],
    }) ??
    compareTold(trace, expected.told, { law: LAWS.snapshot, who: ["state"] }) ??
    compareRest(trace, expected, LAWS.end) ??
    pass,
  calibrations: [
    {
      name: "a departure is lost",
      law: LAWS.edge,
      history: { constructed: "there and back" },
      corrupt: (trace) =>
        changeTold(trace, (entry) => (entry.who === "background" ? [] : null)),
    },
    {
      name: "the way across unknown counts as a departure",
      law: LAWS.edge,
      history: { constructed: "across unknown, both ways" },
      corrupt: (trace) =>
        changeTold(trace, (entry) => {
          if (entry.who !== "state" || entry.reads.phase !== "background") {
            return null;
          }

          return [
            entry,
            {
              who: "background",
              registration: 2,
              reads: entry.reads,
              sequence: 3,
              from: { phase: "foreground", interaction: "unavailable" },
              to: entry.reads,
              observedAt: 0,
            },
          ];
        }),
    },
    {
      name: "a repeat is told",
      law: LAWS.snapshot,
      history: { constructed: "said twice" },
      corrupt: (trace) =>
        changeTold(trace, (entry) =>
          entry.who === "state" ? [entry, entry] : null,
        ),
    },
    {
      name: "unknown becomes the last known state",
      law: LAWS.end,
      history: { constructed: "a background that cannot be" },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "state"
            ? {
                checkpoint: "state",
                value: { phase: "foreground", interaction: "unavailable" },
              }
            : observation,
        ),
    },
  ],
});
