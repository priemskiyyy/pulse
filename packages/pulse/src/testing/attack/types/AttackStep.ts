import type { AttackWorld } from "src/testing/attack/types/AttackWorld";

/** One thing that happens in a story, and its line. */
export type AttackStep = {
  line: string;
  /** Only the clock moves in it, so two of these in a row tell nothing new. */
  isTime: boolean;
  play: (world: AttackWorld) => void;
};
