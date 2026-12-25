import { differs, type Observation } from "@tanstack/oracles";
import { isTold } from "src/laws/checks/isTold";
import type { Told } from "src/laws/types/Told";

type CompareOptions = {
  law: string;
  /** The entries this law speaks about. The others belong to another law. */
  who: Told["who"][];
};

/** The first place where what was told is not what should have been told. */
export const compareTold = (
  trace: Iterable<Observation>,
  expected: Told[],
  { law, who }: CompareOptions,
) => {
  const isMeant = (entry: Told) => who.includes(entry.who);

  const actual = [...trace]
    .map(({ value }) => value)
    .filter(isTold)
    .filter(isMeant);

  const owed = expected.filter(isMeant);
  const count = Math.max(actual.length, owed.length);

  for (let at = 0; at < count; at += 1) {
    const verdict = differs(
      `told ${at}`,
      law,
      actual[at] ?? "nothing",
      owed[at] ?? "nothing",
    );

    if (verdict !== undefined) {
      return verdict;
    }
  }

  return undefined;
};
