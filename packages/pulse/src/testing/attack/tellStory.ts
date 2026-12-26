import { listSteps } from "src/testing/attack/listSteps";
import { settlePromises } from "src/testing/attack/settlePromises";
import type { AttackBeginning } from "src/testing/attack/types/AttackBeginning";
import type { AttackStep } from "src/testing/attack/types/AttackStep";
import type { AttackWorld } from "src/testing/attack/types/AttackWorld";
import { createMockAdapter } from "src/testing/createMockAdapter";
import { createTestClock } from "src/testing/createTestClock";
import { describeError } from "src/testing/describeError";
import type { Attack } from "src/testing/types/Attack";
import type { AttackTools } from "src/testing/types/AttackTools";
import type { PulseErrorContext } from "src/types/PulseErrorContext";
import { Pulse } from "src/utils/Pulse";

/** Somewhere in September 2001, so that no time of an app is zero or below. */
const START = 1_000_000_000_000;

/** An app that still asks after so many rounds never stops. */
const ROUNDS = 100;

/** The reason first, and then the story, one step on each line. */
const formatStory = (reason: string, lines: string[]) =>
  [reason, "", ...lines.map((line, at) => `  ${at + 1}. ${line}`)].join("\n");

type Creation<App> =
  { isCreated: true; app: App } | { isCreated: false; error: unknown };

/** Lets one app live from its beginning to the check, and answers what could happen next. */
export const tellStory = async <App>(
  {
    create,
    check,
    wait,
    settle = settlePromises,
  }: Attack<App> & { wait: number },
  { state, isAppFirst }: AttackBeginning,
  steps: AttackStep[],
) => {
  const lines: string[] = [];
  const thrown: unknown[] = [];
  const failures: unknown[] = [];

  let isOver = false;

  let tellAsked = () => {};

  const asked = new Promise<void>((resolve) => {
    tellAsked = resolve;
  });

  const world: AttackWorld = {
    mock: createMockAdapter({ initial: state }),
    clock: createTestClock(START),
    said: state,
    waiting: [],
  };

  const pulse = new Pulse({
    adapter: world.mock.adapter,
    now: world.clock.now,
    onError: (error: unknown, { origin }: PulseErrorContext) => {
      if (origin === "state-listener" || origin === "transition-listener") {
        thrown.push(error);
      }
    },
  });

  const tools: AttackTools = {
    pulse,
    adapter: world.mock.adapter,
    clock: world.clock,
    answer: () =>
      new Promise((resolve, reject) => {
        // Only `check` can ask now, and no step comes any more that could answer it.
        if (isOver) {
          resolve();

          return;
        }

        world.waiting.push({
          arrive: resolve,
          fail: () => {
            const failure = new Error(
              formatStory("The attack let this request fail.", lines),
            );

            failures.push(failure);
            reject(failure);
          },
        });
        tellAsked();
      }),
  };

  const start = () => {
    lines.push(
      `Pulse starts, and the host says ${state.phase}, ${state.interaction}`,
    );
    pulse.start();
  };

  const answerAll = async () => {
    const count = world.waiting.length;

    if (count > 0) {
      lines.push(
        count === 1
          ? "in the end, the last answer arrives"
          : `in the end, the last ${count} answers arrive`,
      );
    }

    for (let round = 0; world.waiting.length > 0; round += 1) {
      if (round === ROUNDS) {
        throw new Error(
          `Your app still asks after ${ROUNDS} rounds of answers. Something asks again as soon as it is answered.`,
        );
      }

      const answers = world.waiting;

      world.waiting = [];

      for (const { arrive } of answers) {
        arrive();
      }

      await settle();
    }
  };

  try {
    if (!isAppFirst) {
      start();
    }

    lines.push("your app is created");

    const creation = new Promise<App>((resolve) => {
      resolve(create(tools));
    }).then(
      (app) => ({ isCreated: true, app }) satisfies Creation<App>,
      (error: unknown) => ({ isCreated: false, error }) satisfies Creation<App>,
    );

    // An app that waits for an answer is there later, and the story goes on while it loads.
    await Promise.race([creation, asked]);
    await settle();

    if (isAppFirst) {
      start();
      await settle();
    }

    for (const { line, play } of steps) {
      lines.push(line);
      play(world);
      await settle();
    }

    const next = listSteps(world, { last: steps.at(-1), wait });

    await answerAll();
    isOver = true;

    const created = await creation;

    if (!created.isCreated) {
      throw created.error;
    }

    if (thrown.length > 0) {
      throw new Error(
        `A listener of your app threw: ${describeError(thrown[0])}`,
        { cause: thrown[0] },
      );
    }

    if ((await check({ app: created.app, ...tools })) === false) {
      throw new Error("`check` answered false.");
    }

    return next;
  } catch (error) {
    // The error of a failed request carries its story already.
    if (failures.includes(error)) {
      throw error;
    }

    throw new Error(formatStory(describeError(error), lines), {
      cause: error,
    });
  } finally {
    pulse.dispose();
  }
};
