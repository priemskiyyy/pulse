import type { Pulse } from "@priemskiyyy/pulse";

type RefreshOptions = { staleAfter: number; refresh: () => void };

export const refreshOnReturn = (
  pulse: Pulse,
  { staleAfter, refresh }: RefreshOptions,
) =>
  pulse.on("foreground", ({ observedAway }) => {
    if (observedAway === null || observedAway >= staleAfter) {
      refresh();
    }
  });
