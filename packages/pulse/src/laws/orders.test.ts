import { createLife, say } from "src/laws/histories/createLife";
import {
  EVERY_ACTION,
  EVERY_MOMENT,
  EVERY_SNAPSHOT,
  findLifeAfterEnd,
  findMissedEdge,
  findWrongAway,
  findWrongEdge,
  findWrongSnapshot,
  findWrongTurn,
  listDiagnostics,
  listOrders,
} from "src/laws/orders.fixture";
import { runHistory } from "src/laws/runHistory";
import type { Action } from "src/laws/types/Action";
import type { History } from "src/laws/types/History";
import { expect, test, vi } from "vitest";

/*
 * Every short order, and not only the ones that a generator likes. The laws are checked on what
 * Pulse told, without the fold of the oracles, so a mistake in one of the two does not hide here.
 *
 * PULSE_DEPTH says how long the orders are. Each step more takes about ten times longer.
 */
const DEPTH = Number.parseInt(process.env.PULSE_DEPTH ?? "4", 10);

/** The orders of the night take a minute each, and longer on a slow machine. */
const PATIENCE = { timeout: 600_000 };

const expectLaws = (
  history: History,
  findBroken: (life: ReturnType<typeof runHistory>) => string | null,
) => {
  const broken = findBroken(runHistory(history));

  if (broken !== null) {
    expect.fail(`${broken}: ${JSON.stringify(history)}`);
  }
};

test(
  "every order of the nine snapshots keeps the edges and the snapshots",
  PATIENCE,
  () => {
    for (const steps of listOrders(EVERY_SNAPSHOT, DEPTH)) {
      expectLaws(
        createLife({ steps }),
        (life) =>
          findWrongEdge(life) ??
          findMissedEdge(life) ??
          findWrongSnapshot(life, life.said) ??
          findWrongTurn(life),
      );
    }
  },
);

test(
  "every order of phases and times gives an away time that is right or null",
  PATIENCE,
  () => {
    for (const steps of listOrders(EVERY_MOMENT, DEPTH)) {
      expectLaws(createLife({ steps }), (life) =>
        findWrongAway(life, life.said),
      );
    }
  },
);

const STORIES = [
  ...listOrders([say("foreground"), say("background"), say("unknown")], 3),
];

const listReactions = (steps: Action[]) => {
  const calls = runHistory(createLife({ steps })).told.length;

  return Array.from({ length: calls }, (_, at) => at).flatMap((at) =>
    EVERY_ACTION.map((action) => ({ at, action })),
  );
};

test("whatever is done inside any callback, every commit stays whole and nothing is lost", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});

  for (const story of STORIES) {
    const steps: Action[] = [...story, { kind: "report" }];

    for (const reaction of listReactions(steps)) {
      const { action } = reaction;

      if (action.kind === "dispose") {
        continue;
      }

      if (action.kind === "observe" && action.clock === "disposes") {
        continue;
      }

      expectLaws(createLife({ steps, reactions: [reaction] }), (life) => {
        const answers =
          listDiagnostics(life, "commit").length +
          listDiagnostics(life, "duplicate").length;

        if (answers !== life.said.length) {
          return `${answers} answers to ${life.said.length} observations`;
        }

        // The only listener of an event can be the one that has just left.
        const missed = action.kind === "leave" ? null : findMissedEdge(life);

        return (
          findWrongEdge(life) ??
          missed ??
          findWrongSnapshot(life, life.said) ??
          findWrongTurn(life)
        );
      });
    }
  }
});

const ENDS: Action[] = [
  { kind: "dispose" },
  say("background", { clock: "disposes" }),
];

test("an end inside any callback is final, whatever else is done there", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});

  for (const story of STORIES) {
    const steps: Action[] = [...story, { kind: "report" }];

    for (const { at, action } of listReactions(steps)) {
      for (const end of ENDS) {
        const other = { at, action };
        const last = { at, action: end };

        expectLaws(
          createLife({ steps, reactions: [other, last] }),
          findLifeAfterEnd,
        );
        expectLaws(
          createLife({ steps, reactions: [last, other] }),
          findLifeAfterEnd,
        );
      }
    }
  }
});

test("an end inside the probe or the setup is final, wherever it comes", () => {
  for (const actions of listOrders(EVERY_ACTION, 2)) {
    for (const end of ENDS) {
      const inside = [
        [end, ...actions],
        [...actions.slice(0, 1), end, ...actions.slice(1)],
        [...actions, end],
      ];

      for (const moment of inside) {
        expectLaws(
          createLife({
            setup: { actions: moment, answer: "cleanup" },
            steps: [say("foreground"), { kind: "start" }],
          }),
          ({ told, ...life }) =>
            told.some(({ who }) => who !== "refused")
              ? "a callback after the end"
              : findLifeAfterEnd({ told, ...life }),
        );
      }
    }

    expectLaws(
      createLife({
        probe: { actions: [...actions, { kind: "dispose" }], answer: true },
        steps: [say("foreground"), { kind: "start" }],
      }),
      ({ told, observed }) =>
        observed === 0 && told.every(({ who }) => who === "refused")
          ? null
          : "it lives after the end",
    );
  }
});
