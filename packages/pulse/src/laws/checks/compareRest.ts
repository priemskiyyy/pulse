import { differs, type Observation } from "@tanstack/oracles";
import type { Life } from "src/laws/types/Life";

/** What is left when all is over: the snapshot that stays readable, and what the adapter was asked. */
export const compareRest = (
  trace: Iterable<Observation, unknown, unknown>,
  { state, probed, observed, released }: Life,
  law: string,
) => {
  const observations = [...trace];

  const find = (name: string) =>
    observations.find(({ checkpoint }) => checkpoint === name)?.value;

  return (
    differs("state", law, find("state"), state) ??
    differs("adapter", law, find("adapter"), { probed, observed, released })
  );
};
