import { oracleProperty, pass } from "@tanstack/oracles";
import fc from "fast-check";
import { changeTold } from "src/laws/checks/changeTold";
import { compareRest } from "src/laws/checks/compareRest";
import { compareTold } from "src/laws/checks/compareTold";
import { listMoments } from "src/laws/checks/listMoments";
import { observeLife } from "src/laws/checks/observeLife";
import { createReactions, livingArbitrary } from "src/laws/histories/actions";
import { createLife } from "src/laws/histories/createLife";
import { foldHistory } from "src/laws/truth/foldHistory";
import type { Action, ObserveAction } from "src/laws/types/Action";
import type { History } from "src/laws/types/History";
import { beforeEach, vi } from "vitest";

/*
 * What comes in while something is told waits for its turn. Nothing is lost, nothing is told twice,
 * and every callback of a commit reads that commit.
 *
 *   a state listener hears foreground, and makes the source say background
 *     // -> the other state listener still reads foreground
 *     // -> then the events, the errors and the diagnostic of foreground
 *     // -> then everything about background
 *   a listener that is added during a commit      // -> starts with the next one
 *   a listener that is removed before its turn    // -> is not called
 *   a listener throws                             // -> the others run, then the error is reported
 *   the source speaks during `observe()`          // -> told after `started`, in its order
 *   the source speaks while the clock is read     // -> told after the one the clock was read for
 *
 * The easy way is to tell each observation at once. Then the second listener reads background,
 * gets it again a moment later, and the event for foreground comes after the one for background.
 *
 * How the oracle knows: it keeps one list of what was said. What is said from inside a callback
 * goes to its end. It compares every callback of all four kinds in one order, with what each of
 * them reads when it starts and after what it did.
 *
 * The docs name the order of the groups, but not the order inside of one. The oracle expects
 * listeners in the order they were added and errors in the order they happened, because a listener
 * that removes another one can tell the difference.
 */
const LAWS = {
  turn: "what comes in while something is told waits for its turn, and nothing is lost or told twice",
  rest: "the last thing the source said is the last snapshot, and the source was asked once",
};

type Living = Pick<History, "setup" | "steps" | "reactions">;

const STEPS_LENGTH = 14;

const say = (phase: ObserveAction["phase"]): ObserveAction => ({
  kind: "observe",
  phase,
  interaction: "unavailable",
  clock: 1,
});

/** With the four listeners, callback 0 is `started`. Then follow 1 and 2 (state) and 3 (commit), 4 and 5 (state), 6 (background) and 7 (commit), 8 and 9 (state), 10 (foreground) and 11 (commit), and 12 (error). */
const STORY: Action[] = [
  say("foreground"),
  say("background"),
  say("foreground"),
  { kind: "report" },
];

const during =
  (at: number, action: Action) =>
  (generated: Living): Living => ({
    setup: { actions: [], answer: "cleanup" },
    steps: [...STORY, ...generated.steps.slice(0, STEPS_LENGTH - STORY.length)],
    reactions: [{ at, action }],
  });

const MOMENTS = [
  { name: "the source speaks inside a state listener", at: 1, who: "state" },
  { name: "the source speaks inside `background`", at: 6, who: "background" },
  { name: "the source speaks inside `foreground`", at: 10, who: "foreground" },
  { name: "the source speaks inside `onError`", at: 12, who: "error" },
  { name: "the source speaks inside `onDiagnostic`", at: 3, who: "diagnostic" },
  { name: "the source speaks inside `started`", at: 0, who: "diagnostic" },
];

const STATES = [
  ...new Set(MOMENTS.map(({ who }) => `observe inside ${who}`)),
  "observe inside the setup",
  "observe inside the clock",
  "join inside state",
  "leave inside state",
  "throw inside state",
  "throw inside foreground",
  "throw inside diagnostic",
  "throw inside error",
];

// An `onError` that throws is written to the console, which has its own test.
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

oracleProperty({
  id: "pulse/turns",
  law: {
    statement:
      "For every history without an end, and whatever is done from inside a callback or inside `observe()`, the callbacks come one commit after the other: the state listeners, the transition listeners, the errors, the diagnostic. Each of them reads its own commit.",
    authority:
      "docs/states-and-transitions.md, Delivery order; docs/custom-adapters.md, The contract",
    limits:
      "Listeners in the order they were added, and errors in the order they happened, are what Pulse does. The docs do not say it.",
  },
  owns: ["src/utils/Pulse.ts", "src/utils/internal/reporting/reportError.ts"],
  histories: {
    arbitrary: fc.record<Living>({
      setup: fc.record({
        actions: fc.array(livingArbitrary, { maxLength: 3 }),
        answer: fc.constant("cleanup"),
      }),
      steps: fc.array(livingArbitrary, { maxLength: STEPS_LENGTH }),
      reactions: createReactions(livingArbitrary),
    }),
    runs: 300,
    fixedSeeds: [20_261_225],
    states: STATES,
    constructed: [
      ...MOMENTS.map(({ name, at, who }) => ({
        name,
        enters: [`observe inside ${who}`],
        build: during(at, say("unknown")),
      })),
      {
        name: "the source speaks during the setup",
        enters: ["observe inside the setup"],
        build: (generated) => ({
          ...generated,
          setup: {
            actions: [say("foreground"), say("background")],
            answer: "cleanup",
          },
        }),
      },
      {
        name: "the source speaks inside `now()`",
        enters: ["observe inside the clock"],
        build: (generated) => ({
          ...during(1, { ...say("background"), clock: "speaks" })(generated),
          steps: [
            say("foreground"),
            { ...say("background"), clock: "speaks" },
            say("unknown"),
          ],
        }),
      },
      {
        name: "a listener is added during a commit",
        enters: ["join inside state"],
        build: during(1, { kind: "join", group: "state" }),
      },
      {
        name: "a listener is removed before its turn",
        enters: ["leave inside state"],
        build: during(1, { kind: "leave", registration: 1 }),
      },
      {
        name: "a state listener throws",
        enters: ["throw inside state"],
        build: during(1, { kind: "throw" }),
      },
      {
        name: "a transition listener throws",
        enters: ["throw inside foreground"],
        build: during(10, { kind: "throw" }),
      },
      {
        name: "`onDiagnostic` throws",
        enters: ["throw inside diagnostic"],
        build: during(3, { kind: "throw" }),
      },
      {
        name: "`onError` throws",
        enters: ["throw inside error"],
        build: during(12, { kind: "throw" }),
      },
    ],
  },
  resolve: createLife,
  model: foldHistory,
  reached: (life, _trace, expected) => listMoments(STATES, life, expected),
  driver: observeLife,
  check: (_life, trace, expected) =>
    compareTold(trace, expected.told, {
      law: LAWS.turn,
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
    compareRest(trace, expected, LAWS.rest) ??
    pass,
  calibrations: [
    {
      name: "the second listener reads the next commit",
      law: LAWS.turn,
      history: { constructed: "the source speaks inside a state listener" },
      corrupt: (trace) =>
        changeTold(trace, (entry) =>
          entry.who === "state" && entry.registration === 1
            ? [
                {
                  ...entry,
                  reads: { phase: "unknown", interaction: "unavailable" },
                },
              ]
            : null,
        ),
    },
    {
      name: "a diagnostic comes twice",
      law: LAWS.turn,
      history: { constructed: "the source speaks inside `onDiagnostic`" },
      corrupt: (trace) =>
        changeTold(trace, (entry) =>
          entry.who === "diagnostic" ? [entry, entry] : null,
        ),
    },
    {
      name: "the error of a listener is lost",
      law: LAWS.turn,
      history: { constructed: "a state listener throws" },
      corrupt: (trace) =>
        changeTold(trace, (entry) => (entry.who === "error" ? [] : null)),
    },
    {
      name: "the source is asked twice",
      law: LAWS.rest,
      history: { constructed: "the source speaks during the setup" },
      corrupt: (trace) =>
        trace.map((observation) =>
          observation.checkpoint === "adapter"
            ? {
                checkpoint: "adapter",
                value: { probed: 1, observed: 2, released: 0 },
              }
            : observation,
        ),
    },
  ],
});
