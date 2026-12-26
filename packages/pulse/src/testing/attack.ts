import { BACKGROUND, FOREGROUND } from "src/testing/attack/constants/states";
import { tellStory } from "src/testing/attack/tellStory";
import type { AttackBeginning } from "src/testing/attack/types/AttackBeginning";
import type { AttackStep } from "src/testing/attack/types/AttackStep";
import type { Attack } from "src/testing/types/Attack";
import { UNKNOWN_LIFECYCLE_STATE } from "src/utils/constants/states";

const BEGINNINGS: AttackBeginning[] = [
  { state: FOREGROUND, isAppFirst: false },
  { state: BACKGROUND, isAppFirst: false },
  { state: FOREGROUND, isAppFirst: true },
  { state: BACKGROUND, isAppFirst: true },
  // It also stands for a host that says nothing yet: an app sees the same.
  { state: UNKNOWN_LIFECYCLE_STATE, isAppFirst: false },
];

/**
 * Lets your app live through every short story that a lifecycle can tell: it
 * starts in the background, the host loses track, the clock is set back, an
 * answer comes late, comes in the wrong order or fails. The shortest stories
 * come first, and it fails with the first one in which `check` throws or
 * answers false, or in which a listener throws.
 *
 * It does not find what needs a longer story, a timer that nobody lets go on,
 * or a rule that `check` does not say.
 *
 * @example
 * ```ts
 * await attack({
 *   create: ({ pulse }) => createSocket(pulse),
 *   check: ({ app, pulse }) =>
 *     expect(app.isOpen).toBe(pulse.state.get().phase === "foreground"),
 * });
 * ```
 */
export const attack = async <App>(
  plan: Attack<App>,
): Promise<{ stories: number }> => {
  const { steps: length = 4, wait = 60_000 } = plan;

  if (!Number.isInteger(length) || length < 0) {
    throw new RangeError("`steps` is a whole number, 0 or more.");
  }

  if (!Number.isFinite(wait) || wait <= 0) {
    throw new RangeError("`wait` is a number of milliseconds above 0.");
  }

  // It grows while it is read, so every story comes before the longer ones.
  const stories: { beginning: AttackBeginning; steps: AttackStep[] }[] =
    BEGINNINGS.map((beginning) => ({ beginning, steps: [] }));

  for (const { beginning, steps } of stories) {
    const next = await tellStory({ ...plan, wait }, beginning, steps);

    if (steps.length < length) {
      stories.push(
        ...next.map((step) => ({ beginning, steps: [...steps, step] })),
      );
    }
  }

  return { stories: stories.length };
};
