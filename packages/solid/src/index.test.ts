import * as api from "src/index";
import { expect, test } from "vitest";

test("the entry exports the provider and the primitives, and nothing else", () => {
  expect(Object.keys(api).sort()).toEqual([
    "PulseProvider",
    "useLifecycle",
    "usePulse",
  ]);
});
