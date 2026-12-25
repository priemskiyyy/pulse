import type { LifecycleAdapter } from "src/types/LifecycleAdapter";
import type { PulseDiagnostic } from "src/types/PulseDiagnostic";
import { Pulse } from "src/utils/Pulse";
import {
  BACKGROUND,
  createCapturingAdapter,
  FOREGROUND,
  recordDelivery,
} from "src/utils/Pulse.fixture";
import { expect, test, vi } from "vitest";

test("a dispose from the availability probe is final: nothing is observed and nothing is told", () => {
  for (const isAvailable of [true, false]) {
    const observe = vi.fn(() => () => {});
    const onDiagnostic = vi.fn<(diagnostic: PulseDiagnostic) => void>();

    const adapter: LifecycleAdapter = {
      name: "probe",
      available: () => {
        pulse.dispose();

        return isAvailable;
      },
      observe,
    };

    const pulse = new Pulse({ adapter, onDiagnostic });

    pulse.start();

    expect(observe).not.toHaveBeenCalled();
    expect(onDiagnostic).not.toHaveBeenCalled();
    expect(() => pulse.start()).toThrow(
      expect.objectContaining({ code: "DISPOSED" }),
    );
  }
});

test("a start from the availability probe is a repeat, so the host is probed and observed once", () => {
  const observe = vi.fn(() => () => {});

  const available = vi.fn(() => {
    if (available.mock.calls.length < 3) {
      pulse.start();
    }

    return true;
  });

  const pulse = new Pulse({ adapter: { name: "probe", available, observe } });

  pulse.start();

  expect(available).toHaveBeenCalledTimes(1);
  expect(observe).toHaveBeenCalledTimes(1);
});

test("a dispose from the clock drops the observation being sampled", () => {
  const { adapter, getObserver } = createCapturingAdapter();
  const told: string[] = [];
  let isDisposing = false;

  const pulse = new Pulse({
    adapter,
    now: () => {
      if (isDisposing) {
        pulse.dispose();
      }

      return 0;
    },
    onDiagnostic: ({ type }) => told.push(type),
  });

  pulse.start();

  const observer = getObserver();

  pulse.on("background", () => {});
  pulse.state.subscribe(() => {
    if (pulse.state.get().phase !== "foreground") {
      return;
    }

    isDisposing = true;
    observer.next(BACKGROUND);
  });
  observer.next(FOREGROUND);

  expect(pulse.state.get()).toEqual(FOREGROUND);
  expect(told).toEqual(["started"]);
});

test("what the source says while the clock is read waits behind the observation it was read for", () => {
  const { adapter, getObserver } = createCapturingAdapter();
  let isSpeaking = false;

  const pulse = new Pulse({
    adapter,
    now: () => {
      if (isSpeaking) {
        isSpeaking = false;
        getObserver().next(FOREGROUND);
      }

      return 0;
    },
  });

  const log = recordDelivery(pulse);

  pulse.start();
  getObserver().next(FOREGROUND);
  isSpeaking = true;
  getObserver().next(BACKGROUND);

  expect(log).toEqual([
    "state foreground/available",
    "state background/unavailable",
    "background #2",
    "state foreground/available",
    "foreground #3",
  ]);
});
