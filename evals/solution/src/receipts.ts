import type { Pulse } from "@priemskiyyy/pulse";

export const canCountAsSeen = (pulse: Pulse) => {
  const { phase, interaction } = pulse.state.get();

  return phase === "foreground" && interaction === "available";
};
