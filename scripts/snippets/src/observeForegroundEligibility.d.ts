import type { LifecycleSource } from "@priemskiyyy/pulse";

/** The lifecycle-integrations recipe, copied into the application. */
export declare const observeForegroundEligibility: (
  source: LifecycleSource,
  apply: (eligible: boolean) => void,
) => () => void;
