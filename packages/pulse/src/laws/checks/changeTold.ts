import type { Observation } from "@tanstack/oracles";
import { isTold } from "src/laws/checks/isTold";
import type { Told } from "src/laws/types/Told";

/** A wrong answer for a calibration: `change` replaces the first entry that it answers a list for. An empty list takes the entry away. */
export const changeTold = (
  trace: Iterable<Observation, unknown, unknown>,
  change: (entry: Told) => Told[] | null,
) => {
  const observations = [...trace];

  for (const [at, { checkpoint, value }] of observations.entries()) {
    const entries = isTold(value) ? change(value) : null;

    if (entries === null) {
      continue;
    }

    return [
      ...observations.slice(0, at),
      ...entries.map((entry) => ({ checkpoint, value: entry })),
      ...observations.slice(at + 1),
    ];
  }

  return undefined;
};
