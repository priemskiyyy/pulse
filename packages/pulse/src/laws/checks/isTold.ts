import type { Told } from "src/laws/types/Told";

/** An observation is `unknown` to Oracles. Only the driver writes them, and it writes nothing else that has a `who`. */
export const isTold = (value: unknown): value is Told =>
  typeof value === "object" && value !== null && "who" in value;
