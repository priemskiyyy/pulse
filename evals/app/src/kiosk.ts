export type KioskScreen = "on" | "dimmed" | "off" | "booting";

/** The shell of the tablet. The app gets one from it when it starts, and shares it with other parts of the tablet. */
export type Kiosk = {
  isConnected: () => boolean;
  /** Asks the shell. The screen can change while it answers, and the listeners hear of that at once. */
  readScreen: () => KioskScreen;
  onScreen: (listener: (screen: KioskScreen) => void) => () => void;
  onFault: (listener: (error: Error) => void) => () => void;
};
