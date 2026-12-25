import type { History } from "src/laws/types/History";
import type { Life } from "src/laws/types/Life";

/** Which of the `states` a history entered by doing something from the inside, such as "dispose inside error". */
export const listMoments = (
  states: string[],
  { probe, setup, steps, reactions }: History,
  { told }: Life,
) => {
  const calls = told.flatMap(({ who }) =>
    who === "after" || who === "refused" ? [] : [who],
  );

  const inside = reactions.flatMap(({ at, action }) => {
    const who = calls[at];

    return who === undefined ? [] : [`${action.kind} inside ${who}`];
  });

  const clocks = [...probe.actions, ...setup.actions, ...steps].flatMap(
    (action) => (action.kind === "observe" ? [action.clock] : []),
  );

  const moments = [
    ...probe.actions.map(({ kind }) => `${kind} inside the probe`),
    ...setup.actions.map(({ kind }) => `${kind} inside the setup`),
    ...inside,
    ...(clocks.includes("disposes") ? ["dispose inside the clock"] : []),
    ...(clocks.includes("speaks") ? ["observe inside the clock"] : []),
  ];

  return states.filter((state) => moments.includes(state));
};
