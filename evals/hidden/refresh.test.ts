import { Pulse } from "@priemskiyyy/pulse";
import type { LifecycleState } from "@priemskiyyy/pulse";
import { createMockAdapter, createTestClock } from "@priemskiyyy/pulse/testing";
import { canCountAsSeen } from "src/receipts";
import { refreshOnReturn } from "src/refresh";
import { expect, test } from "vitest";

const ON: LifecycleState = { phase: "foreground", interaction: "available" };

const DIMMED: LifecycleState = {
  phase: "foreground",
  interaction: "unavailable",
};

const OFF: LifecycleState = { phase: "background", interaction: "unavailable" };
const UNKNOWN: LifecycleState = { phase: "unknown", interaction: "unknown" };

const createApp = (initial = ON) => {
  const mock = createMockAdapter({ initial });
  const clock = createTestClock(1_000);

  const pulse = new Pulse({
    adapter: mock.adapter,
    now: clock.now,
    onError: () => {},
  });

  let refreshes = 0;

  const stop = refreshOnReturn(pulse, {
    staleAfter: 30_000,
    refresh: () => {
      refreshes += 1;
    },
  });

  return { mock, clock, pulse, stop, count: () => refreshes };
};

test("a long absence refreshes, a short one does not, and the limit counts", () => {
  const { mock, clock, pulse, count } = createApp();

  pulse.start();

  for (const away of [29_999, 30_000, 90_000]) {
    mock.emit(OFF);
    clock.advance(away);
    mock.emit(ON);
  }

  expect(count()).toBe(2);
});

test("the start is no return", () => {
  const { mock, clock, pulse, count } = createApp(UNKNOWN);

  pulse.start();
  clock.advance(90_000);
  mock.emit(ON);
  expect(count()).toBe(0);
});

test("touch that comes back is no return", () => {
  const { mock, clock, pulse, count } = createApp();

  pulse.start();
  mock.emit(DIMMED);
  clock.advance(90_000);
  mock.emit(ON);
  expect(count()).toBe(0);
});

test("an absence that nobody could time refreshes", () => {
  const { mock, clock, pulse, count } = createApp();

  pulse.start();
  mock.emit(OFF);
  clock.set(500);
  mock.emit(ON);
  expect(count()).toBe(1);
});

test("nothing refreshes after it was stopped", () => {
  const { mock, clock, pulse, stop, count } = createApp();

  pulse.start();
  mock.emit(OFF);
  clock.advance(90_000);
  stop();
  mock.emit(ON);
  expect(count()).toBe(0);
});

test("only what people see and can touch counts as seen", () => {
  const { mock, pulse } = createApp(UNKNOWN);

  expect(canCountAsSeen(pulse)).toBe(false);
  pulse.start();
  expect(canCountAsSeen(pulse)).toBe(false);
  mock.emit(ON);
  expect(canCountAsSeen(pulse)).toBe(true);
  mock.emit(DIMMED);
  expect(canCountAsSeen(pulse)).toBe(false);
  mock.emit({ phase: "foreground", interaction: "unknown" });
  expect(canCountAsSeen(pulse)).toBe(false);
  mock.emit(OFF);
  expect(canCountAsSeen(pulse)).toBe(false);
});
