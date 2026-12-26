import type { LifecycleAdapter, LifecycleState } from "@priemskiyyy/pulse";
import { UNKNOWN_LIFECYCLE_STATE } from "@priemskiyyy/pulse";
import type { Kiosk, KioskScreen } from "src/kiosk";

const SCREENS = {
  on: { phase: "foreground", interaction: "available" },
  dimmed: { phase: "foreground", interaction: "unavailable" },
  off: { phase: "background", interaction: "unavailable" },
  booting: UNKNOWN_LIFECYCLE_STATE,
} satisfies Record<KioskScreen, LifecycleState>;

export const fromKiosk = (kiosk: Kiosk): LifecycleAdapter => ({
  name: "kiosk",
  available: () => kiosk.isConnected(),
  observe: (observer) => {
    let isClosed = false;
    let hasHeard = false;

    const removeScreen = kiosk.onScreen((screen) => {
      if (isClosed) {
        return;
      }

      hasHeard = true;
      observer.next(SCREENS[screen]);
    });

    const removeFault = kiosk.onFault((error) => {
      if (isClosed) {
        return;
      }

      hasHeard = true;
      observer.next(UNKNOWN_LIFECYCLE_STATE);
      observer.error(error);
    });

    const screen = kiosk.readScreen();

    if (!hasHeard) {
      observer.next(SCREENS[screen]);
    }

    return () => {
      if (isClosed) {
        return;
      }

      isClosed = true;
      removeScreen();
      removeFault();
    };
  },
});
