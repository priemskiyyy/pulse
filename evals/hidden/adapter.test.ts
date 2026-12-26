import { Pulse } from "@priemskiyyy/pulse";
import { testLifecycleAdapter } from "@priemskiyyy/pulse/testing";
import { fromKiosk } from "src/fromKiosk";
import type { Kiosk, KioskScreen } from "src/kiosk";
import { expect, test } from "vitest";

// A tablet that a test plays. Every listener is a registration of its own, and can be counted.
const createKiosk = (first: KioskScreen = "on") => {
  let screen = first;
  let isConnected = true;

  let whileReading = () => {};

  const screens = new Set<{ listener: (screen: KioskScreen) => void }>();
  const faults = new Set<{ listener: (error: Error) => void }>();

  const turn = (next: KioskScreen) => {
    screen = next;

    for (const { listener } of [...screens]) {
      listener(next);
    }
  };

  const kiosk: Kiosk = {
    isConnected: () => isConnected,
    readScreen: () => {
      const answer = screen;

      whileReading();

      return answer;
    },
    onScreen: (listener) => {
      const registration = { listener };

      screens.add(registration);

      return () => {
        screens.delete(registration);
      };
    },
    onFault: (listener) => {
      const registration = { listener };

      faults.add(registration);

      return () => {
        faults.delete(registration);
      };
    },
  };

  return {
    kiosk,
    turn,
    fail: (error: Error) => {
      for (const { listener } of [...faults]) {
        listener(error);
      }
    },
    unplug: () => {
      isConnected = false;
    },
    setWhileReading: (next: () => void) => {
      whileReading = next;
    },
    count: () => screens.size + faults.size,
  };
};

const read = (pulse: Pulse) => {
  const { phase, interaction } = pulse.state.get();

  return `${phase}/${interaction}`;
};

test("it keeps the contract of an adapter", async () => {
  const report = await testLifecycleAdapter(() => {
    const { kiosk, turn, count } = createKiosk();

    return {
      adapter: fromKiosk(kiosk),
      foreground: () => turn("on"),
      background: () => turn("off"),
      settle: () =>
        new Promise((resolve) => {
          setTimeout(resolve, 0);
        }),
      subscriptionCount: count,
      disposeHost: () => {},
    };
  });

  expect(report.passed).toHaveLength(8);
});

test("every screen is what the ticket says", () => {
  const { kiosk, turn } = createKiosk("booting");
  const pulse = new Pulse({ adapter: fromKiosk(kiosk) });

  pulse.start();
  expect(read(pulse)).toBe("unknown/unknown");
  turn("on");
  expect(read(pulse)).toBe("foreground/available");
  turn("dimmed");
  expect(read(pulse)).toBe("foreground/unavailable");
  turn("off");
  expect(read(pulse)).toBe("background/unavailable");
  turn("booting");
  expect(read(pulse)).toBe("unknown/unknown");
});

test("a change while the shell answers wins over the old answer", () => {
  const { kiosk, turn, setWhileReading } = createKiosk("on");
  const pulse = new Pulse({ adapter: fromKiosk(kiosk) });

  setWhileReading(() => turn("off"));
  pulse.start();
  expect(read(pulse)).toBe("background/unavailable");
});

test("a fault is heard, and nothing is known after it", () => {
  const { kiosk, turn, fail } = createKiosk("on");
  const errors: unknown[] = [];

  const pulse = new Pulse({
    adapter: fromKiosk(kiosk),
    onError: (error) => errors.push(`${read(pulse)}: ${String(error)}`),
  });

  pulse.start();
  fail(new Error("no picture"));
  expect(errors).toEqual(["unknown/unknown: Error: no picture"]);
  turn("on");
  expect(read(pulse)).toBe("foreground/available");
});

test("a tablet that is not connected is no error", () => {
  const { kiosk, unplug } = createKiosk("on");
  const errors: unknown[] = [];

  unplug();

  const pulse = new Pulse({
    adapter: fromKiosk(kiosk),
    onError: (error) => errors.push(error),
  });

  pulse.start();
  expect(read(pulse)).toBe("unknown/unknown");
  expect(errors).toEqual([]);
});
