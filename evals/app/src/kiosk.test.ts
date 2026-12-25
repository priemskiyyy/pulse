import type { Kiosk } from "src/kiosk";
import { expect, test } from "vitest";

test("a tablet can be played by a plain object", () => {
  const kiosk: Kiosk = {
    isConnected: () => true,
    readScreen: () => "on",
    onScreen: () => () => {},
    onFault: () => () => {},
  };

  expect(kiosk.readScreen()).toBe("on");
});
