import type { PulseErrorOrigin } from "src/types/PulseErrorOrigin";

/** Something `onError` has to hear about: where it went wrong, and the code or the message of the error. */
export type Failure = { origin: PulseErrorOrigin; reason: string };
