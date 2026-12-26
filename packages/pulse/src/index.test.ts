import * as browser from "src/browser";
import * as api from "src/index";
import * as reactNative from "src/react-native";
import * as testing from "src/testing";
import { expect, test } from "vitest";

test("every entry exports exactly its public runtime names", () => {
  expect(Object.keys(api).sort()).toEqual([
    "Pulse",
    "PulseError",
    "UNKNOWN_LIFECYCLE_STATE",
  ]);
  expect(Object.keys(browser).sort()).toEqual(["browser"]);
  expect(Object.keys(reactNative).sort()).toEqual(["reactNative"]);
  expect(Object.keys(testing).sort()).toEqual([
    "attack",
    "createMockAdapter",
    "createTestClock",
    "testLifecycleAdapter",
  ]);
});
