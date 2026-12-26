import { STATES } from "src/testing/attack/constants/states";
import type { AttackStep } from "src/testing/attack/types/AttackStep";
import type { AttackWorld } from "src/testing/attack/types/AttackWorld";
import type { LifecycleState } from "src/types/LifecycleState";

const say = (state: LifecycleState): AttackStep => ({
  line: `the host says ${state.phase}, ${state.interaction}`,
  isTime: false,
  play: (world) => {
    world.said = state;
    world.mock.emit(state);
  },
});

const listTimes = (wait: number): AttackStep[] => [
  {
    line: `${wait} ms go by`,
    isTime: true,
    play: ({ clock }) => clock.advance(wait),
  },
  {
    line: `the clock is set back by ${wait} ms`,
    isTime: true,
    play: ({ clock }) => clock.set(clock.now() - wait),
  },
];

const listAnswers = (count: number): AttackStep[] => {
  if (count === 0) {
    return [];
  }

  const oldest = count === 1 ? "the answer" : `the oldest of ${count} answers`;

  const steps: AttackStep[] = [
    {
      line: `${oldest} arrives`,
      isTime: false,
      play: ({ waiting }) => waiting.shift()?.arrive(),
    },
    {
      line: `${oldest} fails`,
      isTime: false,
      play: ({ waiting }) => waiting.shift()?.fail(),
    },
  ];

  if (count === 1) {
    return steps;
  }

  return [
    ...steps,
    {
      line: `the newest of ${count} answers arrives`,
      isTime: false,
      play: ({ waiting }) => waiting.pop()?.arrive(),
    },
  ];
};

/** All that can happen next. What changes nothing is left out. */
export const listSteps = (
  { said, waiting }: AttackWorld,
  { last, wait }: { last: AttackStep | undefined; wait: number },
) => [
  ...STATES.filter((state) => state !== said).map(say),
  ...listAnswers(waiting.length),
  ...(last?.isTime === true ? [] : listTimes(wait)),
];
