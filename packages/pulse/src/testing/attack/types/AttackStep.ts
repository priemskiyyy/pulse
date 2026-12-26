import type { AttackWorld } from "src/testing/attack/types/AttackWorld";

/** One thing that happens in a story, and its line. */
export type AttackStep = {
  line: string;
  /** Two of these in a row are one. */
  isTime: boolean;
  play: (world: AttackWorld) => void;
};
