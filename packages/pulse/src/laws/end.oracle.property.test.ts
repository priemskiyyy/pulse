import { oracleProperty, pass } from "@tanstack/oracles";
import fc from "fast-check";
import { changeTold } from "src/laws/checks/changeTold";
import { compareRest } from "src/laws/checks/compareRest";
import { compareTold } from "src/laws/checks/compareTold";
import { listMoments } from "src/laws/checks/listMoments";
import { observeLife } from "src/laws/checks/observeLife";
import { actionArbitrary, createReactions } from "src/laws/histories/actions";
import { LISTENERS } from "src/laws/histories/createLife";
import { foldHistory } from "src/laws/truth/foldHistory";
import type { Action } from "src/laws/types/Action";
import type { History } from "src/laws/types/History";
import { beforeEach, vi } from "vitest";

/*
 * An end is an end. After `dispose()`, or after a start that failed, nothing is told any more, and
 * the source is let go exactly once.
 *
 *   dispose() inside a listener, while two more observations wait   // -> nobody hears about them
 *   dispose() inside `observe()`          // -> the cleanup runs once, as soon as there is one
 *   dispose() inside `available()`        // -> `observe()` is never called
 *   dispose() inside `now()`              // -> the observation that asked for the time is dropped
 *   `available()` or `observe()` throws   // -> START_FAILED, and the instance cannot be used again
 *   dispose(), dispose()                  // -> the second one does nothing
 *
 * There are nine places where Pulse calls somebody else. Each of them can call `dispose()`, and
 * code that goes on after the call with what it read before brings the dead instance back to life.
 *
 * How the oracle knows: an end empties the list of what waits and switches off every listener. It
 * compares everything that is told in its order, every answer to a call that comes too late, the
 * snapshot that stays readable, and how often the source was asked and let go.
 *
 * Not here: a cleanup that throws (Pulse.test.ts), and one that takes time, which the contract
 * does not allow.
 */
const LAWS = {
  silence: "after the end nothing is told, and before it nothing is missing",
  release:
    "the source is asked once and let go once, and the last snapshot stays",
};

const STEPS_LENGTH = 14;

const say = (phase: "foreground" | "background" | "unknown"): Action => ({
  kind: "observe",
  phase,
  interaction: "unavailable",
  clock: 1,
});

/** The same callbacks as in turns.oracle.property.test.ts: 1 is a state listener, 3 the diagnostic of a commit, 6 `background`, 10 `foreground` and 12 `onError`. */
const STORY: Action[] = [
  { kind: "start" },
  say("foreground"),
  say("background"),
  say("foreground"),
  { kind: "report" },
];

const createStory =
  (change: Partial<History>) =>
  (generated: History): History => ({
    probe: { actions: [], answer: true },
    setup: { actions: [], answer: "cleanup" },
    steps: [...STORY, ...generated.steps.slice(0, STEPS_LENGTH - STORY.length)],
    reactions: [],
    ...change,
  });

const MOMENTS = [
  { at: 1, who: "state" },
  { at: 6, who: "background" },
  { at: 10, who: "foreground" },
  { at: 12, who: "error" },
  { at: 3, who: "diagnostic" },
];

const DISPOSE: Action = { kind: "dispose" };

const PLACES = [
  ...MOMENTS.map(({ who }) => `dispose inside ${who}`),
  "dispose inside the probe",
  "dispose inside the setup",
  "dispose inside the clock",
  "start inside the probe",
];

// An `onError` that throws is written to the console, which has its own test.
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

oracleProperty({
  id: "pulse/end",
  law: {
    statement:
      "For every history and every place where Pulse calls somebody else, an end there is final: what waits is dropped, no callback runs afterwards, every later call is refused or does nothing, and the cleanup of the source runs exactly once if there is one.",
    authority:
      "The JSDoc of `start` and `dispose`; docs/internals/architecture.md, Ownership",
    limits:
      "The adapter answers a cleanup that works. One that throws is reported even after the end, and has its own test.",
  },
  owns: ["src/utils/Pulse.ts"],
  histories: {
    arbitrary: fc.record<History>({
      probe: fc.record({
        actions: fc.array(actionArbitrary, { maxLength: 2 }),
        answer: fc.constantFrom<(boolean | "throws")[]>(
          true,
          true,
          true,
          true,
          false,
          "throws",
        ),
      }),
      setup: fc.record({
        actions: fc.array(actionArbitrary, { maxLength: 3 }),
        answer: fc.constantFrom("cleanup", "cleanup", "cleanup", "throws"),
      }),
      steps: fc.array(actionArbitrary, { maxLength: STEPS_LENGTH }),
      reactions: createReactions(actionArbitrary),
    }),
    runs: 400,
    fixedSeeds: [20_261_225],
    states: [
      ...PLACES,
      "a start that failed",
      "a call after the end",
      "no source",
    ],
    constructed: [
      ...MOMENTS.map(({ at, who }) => ({
        name: `the end inside ${who}, while more waits`,
        enters: [`dispose inside ${who}`],
        build: createStory({
          reactions: [
            { at, action: say("unknown") },
            { at, action: say("foreground") },
            { at, action: DISPOSE },
          ],
        }),
      })),
      {
        name: "the end inside `available()`",
        enters: ["dispose inside the probe"],
        build: createStory({ probe: { actions: [DISPOSE], answer: true } }),
      },
      {
        name: "the end inside `available()`, which has no source",
        enters: ["dispose inside the probe"],
        build: createStory({ probe: { actions: [DISPOSE], answer: false } }),
      },
      {
        name: "the end inside `observe()`",
        enters: ["dispose inside the setup"],
        build: createStory({
          setup: { actions: [say("foreground"), DISPOSE], answer: "cleanup" },
        }),
      },
      {
        name: "the end inside `now()`, while something is told",
        enters: ["dispose inside the clock"],
        build: (generated) => ({
          ...createStory({
            reactions: [
              {
                at: 1,
                action: {
                  kind: "observe",
                  phase: "background",
                  interaction: "unavailable",
                  clock: "disposes",
                },
              },
            ],
          })(generated),
          steps: [
            ...STORY,
            {
              kind: "observe",
              phase: "background",
              interaction: "unavailable",
              clock: "disposes",
            },
          ],
        }),
      },
      {
        name: "a second start inside `available()`",
        enters: ["start inside the probe"],
        build: createStory({
          probe: { actions: [{ kind: "start" }], answer: true },
        }),
      },
      {
        name: "a source that throws",
        enters: ["a start that failed", "a call after the end"],
        build: createStory({
          setup: { actions: [say("foreground")], answer: "throws" },
          steps: [
            ...STORY,
            { kind: "start" },
            { kind: "join", group: "state" },
          ],
        }),
      },
      {
        name: "a host without a source",
        enters: ["no source"],
        build: createStory({ probe: { actions: [], answer: false } }),
      },
    ],
  },
  resolve: ({ steps, ...life }) => ({
    ...life,
    steps: [...LISTENERS, ...steps],
  }),
  model: foldHistory,
  reached: (life, _trace, expected) => [
    ...listMoments(PLACES, life, expected),
    ...expected.told.flatMap((entry) => {
      if (entry.who === "diagnostic") {
        return entry.diagnostic.type === "unavailable" ? ["no source"] : [];
      }

      if (entry.who !== "refused") {
        return [];
      }

      return [
        entry.reason === "START_FAILED"
          ? "a start that failed"
          : "a call after the end",
      ];
    }),
  ],
  driver: observeLife,
  check: (_life, trace, expected) =>
    compareTold(trace, expected.told, {
      law: LAWS.silence,
      who: [
        "state",
        "background",
        "foreground",
        "error",
        "diagnostic",
        "after",
        "refused",
      ],
    }) ??
    compareRest(trace, expected, LAWS.release) ??
    pass,
  calibrations: [
    {
      name: "one more callback after the end",
      law: LAWS.silence,
      history: { constructed: "the end inside state, while more waits" },
      corrupt: (trace) =>
        changeTold(trace, (entry) =>
          entry.who === "after"
            ? [entry, { who: "state", registration: 1, reads: entry.reads }]
            : null,
        ),
    },
    {
      name: "a start after the end is accepted",
      law: LAWS.silence,
      history: { constructed: "a source that throws" },
      corrupt: (trace) =>
        changeTold(trace, (entry) =>
          entry.who === "refused" && entry.reason === "FAILED_INSTANCE"
            ? []
            : null,
        ),
    },
    {
      name: "the source is never let go",
      law: LAWS.release,
      history: { constructed: "the end inside `observe()`" },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "adapter"
            ? {
                checkpoint: "adapter",
                value: { probed: 1, observed: 1, released: 0 },
              }
            : observation,
        ),
    },
  ],
});
