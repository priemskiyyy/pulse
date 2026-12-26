import { describeError } from "src/testing/describeError";
import type { AdapterConformanceHarness } from "src/testing/types/AdapterConformanceHarness";
import type { AdapterConformanceReport } from "src/testing/types/AdapterConformanceReport";
import type { BackgroundEvent } from "src/types/BackgroundEvent";
import type { ForegroundEvent } from "src/types/ForegroundEvent";
import type { LifecycleAdapter } from "src/types/LifecycleAdapter";
import type { LifecycleObserver } from "src/types/LifecycleObserver";
import type { LifecyclePhase } from "src/types/LifecyclePhase";
import { readObservation } from "src/utils/internal/intake/readObservation";
import { Pulse } from "src/utils/Pulse";

type Check = {
  name: string;
  run: (harness: AdapterConformanceHarness) => void | Promise<void>;
};

const assert = (isMet: boolean, message: string) => {
  if (!isMet) {
    throw new Error(message);
  }
};

// Every snapshot the adapter reports is checked on its way to the core.
const inspect = (adapter: LifecycleAdapter) => {
  const invalid: string[] = [];

  const inspected: LifecycleAdapter = {
    name: adapter.name,
    available: () => adapter.available(),
    observe: (observer) =>
      adapter.observe({
        next: (state) => {
          const read = readObservation(state);

          if (read.error !== null) {
            invalid.push(read.error.message);
          }

          observer.next(state);
        },
        error: (error) => observer.error(error),
      }),
  };

  return { adapter: inspected, invalid };
};

// Every report reaches `errors`, so the checks that start a Pulse can fail a noisy adapter or a throwing cleanup.
const startPulse = (adapter: LifecycleAdapter) => {
  const errors: string[] = [];

  const pulse = new Pulse({
    adapter,
    onError: (error, { origin }) =>
      errors.push(`${origin}: ${describeError(error)}`),
  });

  const events: (ForegroundEvent | BackgroundEvent)[] = [];

  pulse.on("foreground", (event) => events.push(event));
  pulse.on("background", (event) => events.push(event));
  pulse.start();

  return { pulse, events, errors };
};

// One for each observation, as the core does: a host keeps a function that is added twice only once.
const createDeafObserver = (): LifecycleObserver => ({
  next: () => {},
  error: () => {},
});

/** Two at once. When the second cannot open, the first is closed, so a failed check leaves nothing in the host. */
const openTwo = <Observation>(
  open: () => Observation,
  close: (observation: Observation) => void,
) => {
  const first = open();

  try {
    return { first, second: open() };
  } catch (error) {
    close(first);

    throw error;
  }
};

const expectNoErrors = (errors: string[]) => {
  assert(errors.length === 0, `The adapter reported: ${errors.join(" ")}`);
};

const expectPhase = (pulse: Pulse, expected: LifecyclePhase, when: string) => {
  const { phase, interaction } = pulse.state.get();

  assert(
    phase === expected,
    `After ${when}, the adapter reported ${phase}/${interaction} instead of a ${expected} phase.`,
  );
};

const expectTransitions = (events: { type: string }[], expected: string[]) => {
  const told = events.map(({ type }) => type).join(", ");

  if (expected.length === 0) {
    assert(told === "", "The baseline produced a transition.");

    return;
  }

  assert(
    told === expected.join(", "),
    `The transitions were [${told}] instead of [${expected.join(", ")}].`,
  );
};

/** One Pulse on the adapter for as long as `use` takes. No snapshot may be invalid, and no error may be reported. */
const withPulse = async (
  harness: AdapterConformanceHarness,
  use: (started: ReturnType<typeof startPulse>) => Promise<void>,
) => {
  const { adapter, invalid } = inspect(harness.adapter);
  const started = startPulse(adapter);

  try {
    await use(started);
    assert(invalid.length === 0, `Invalid snapshot: ${invalid.join(" ")}`);
    expectNoErrors(started.errors);
  } finally {
    started.pulse.dispose();
  }
};

const CHECKS: Check[] = [
  {
    name: "is available in a working host",
    run: (harness) => {
      assert(
        harness.adapter.available(),
        "available() answered false in a host that should support it.",
      );
    },
  },
  {
    name: "creates no host subscription before start",
    run: async (harness) => {
      assert(
        harness.subscriptionCount() === 0,
        "Creating the adapter installed a host subscription.",
      );

      let observed = 0;

      const pulse = new Pulse({
        adapter: {
          name: harness.adapter.name,
          available: () => harness.adapter.available(),
          observe: (observer) => {
            observed += 1;

            return harness.adapter.observe(observer);
          },
        },
      });

      pulse.state.subscribe(() => {});
      pulse.on("foreground", () => {});
      harness.adapter.available();
      await harness.settle();
      pulse.dispose();

      assert(observed === 0, "Subscribing observed the adapter.");
      assert(
        harness.subscriptionCount() === 0,
        "Probing, constructing or subscribing installed a host subscription.",
      );
    },
  },
  {
    name: "reports a valid foreground baseline",
    run: (harness) =>
      withPulse(harness, async ({ pulse, events }) => {
        await harness.settle();
        expectPhase(pulse, "foreground", "start in a foreground host");
        expectTransitions(events, []);
      }),
  },
  {
    name: "maps background and foreground",
    run: async (harness) => {
      await withPulse(harness, async ({ pulse, events }) => {
        await harness.settle();
        await harness.background();
        await harness.settle();
        expectPhase(pulse, "background", "the host entered background");
        await harness.foreground();
        await harness.settle();
        expectPhase(pulse, "foreground", "the host returned to foreground");
        expectTransitions(events, ["background", "foreground"]);

        await harness.background();
        await harness.settle();
        expectPhase(pulse, "background", "the host entered background again");
        await harness.foreground();
        await harness.settle();
        expectPhase(
          pulse,
          "foreground",
          "the host returned to foreground again",
        );
      });

      // What the adapter has read at the start is old by the time it can deliver it later.
      await withPulse(harness, async ({ pulse }) => {
        await harness.background();
        await harness.settle();
        expectPhase(
          pulse,
          "background",
          "the host entered background right after the start",
        );
      });

      // A push or a new tab starts an application that nobody looks at yet.
      await withPulse(harness, async ({ pulse, events }) => {
        await harness.settle();
        expectPhase(pulse, "background", "start in a background host");
        expectTransitions(events, []);
      });
    },
  },
  {
    name: "removes every subscription when cleanup returns",
    run: async (harness) => {
      const before = harness.subscriptionCount();

      for (const start of ["Starting", "Starting again"]) {
        const { pulse, errors } = startPulse(harness.adapter);

        try {
          await harness.settle();
          assert(
            harness.subscriptionCount() > before,
            `${start} installed no host subscription the harness can count.`,
          );
        } finally {
          pulse.dispose();
        }

        assert(
          harness.subscriptionCount() === before,
          "A host subscription remained once cleanup returned.",
        );
        expectNoErrors(errors);
      }
    },
  },
  {
    name: "keeps observations independent",
    run: async (harness) => {
      const before = harness.subscriptionCount();
      const { adapter, invalid } = inspect(harness.adapter);

      const { first, second } = openTwo(
        () => startPulse(adapter),
        ({ pulse }) => pulse.dispose(),
      );

      try {
        await harness.settle();
        await harness.background();
        await harness.settle();
        expectPhase(first.pulse, "background", "a second observation opened");
        expectPhase(second.pulse, "background", "the host entered background");
        await harness.foreground();
        await harness.settle();
        first.pulse.dispose();
        assert(
          harness.subscriptionCount() > before,
          "Disposing one observation removed the other's subscriptions.",
        );
        await harness.background();
        await harness.settle();
        expectPhase(second.pulse, "background", "the first observation closed");
      } finally {
        first.pulse.dispose();
        second.pulse.dispose();
      }

      assert(
        harness.subscriptionCount() === before,
        "A host subscription remained once both observations closed.",
      );
      assert(invalid.length === 0, `Invalid snapshot: ${invalid.join(" ")}`);
      expectNoErrors([...first.errors, ...second.errors]);
    },
  },
  {
    name: "cleans up idempotently",
    run: async (harness) => {
      const before = harness.subscriptionCount();

      const { first: cleanup, second: cleanupOther } = openTwo(
        () => harness.adapter.observe(createDeafObserver()),
        (close) => close(),
      );

      try {
        cleanup();
        cleanup();
        await harness.settle();
        assert(
          harness.subscriptionCount() > before,
          "A repeated cleanup removed the subscriptions of another observation.",
        );
      } finally {
        cleanupOther();
      }

      await harness.settle();
      assert(
        harness.subscriptionCount() === before,
        "A repeated cleanup left or reinstalled a host subscription.",
      );
    },
  },
  {
    name: "stays silent after cleanup",
    run: async (harness) => {
      let lateCalls = 0;
      let isClosed = false;

      const handleCall = () => {
        if (isClosed) {
          lateCalls += 1;
        }
      };

      const observer: LifecycleObserver = {
        next: handleCall,
        error: handleCall,
      };

      // Closed at once, so whatever it still had to deliver comes too late.
      harness.adapter.observe(observer)();
      isClosed = true;
      await harness.settle();
      assert(
        lateCalls === 0,
        "The adapter delivered a pending snapshot after cleanup.",
      );

      isClosed = false;

      const cleanup = harness.adapter.observe(observer);

      try {
        await harness.settle();
      } finally {
        cleanup();
        isClosed = true;
      }

      await harness.background();
      await harness.foreground();
      await harness.settle();
      assert(lateCalls === 0, "The adapter called its observer after cleanup.");
    },
  },
];

/**
 * Runs the lifecycle adapter conformance checks against fresh harnesses, one
 * per check, and disposes every host even when a check fails.
 * It needs no test runner: a failure throws one error naming every failed check.
 *
 * @example
 * ```ts
 * test("the custom adapter conforms", async () => {
 *   const report = await testLifecycleAdapter(() => createHostHarness());
 *
 *   expect(report.passed).toHaveLength(8);
 * });
 * ```
 */
export const testLifecycleAdapter = async (
  createHarness: () =>
    AdapterConformanceHarness | Promise<AdapterConformanceHarness>,
): Promise<AdapterConformanceReport> => {
  const passed: string[] = [];
  const failures: { name: string; error: unknown }[] = [];

  for (const { name, run } of CHECKS) {
    let harness: AdapterConformanceHarness | null = null;

    try {
      harness = await createHarness();
      await run(harness);
      passed.push(name);
    } catch (error) {
      failures.push({ name, error });
    } finally {
      try {
        await harness?.disposeHost();
      } catch (error) {
        failures.push({ name: `${name}: disposing the host`, error });
      }
    }
  }

  if (failures.length > 0) {
    const details = failures.map(
      ({ name, error }) => `- ${name}: ${describeError(error)}`,
    );

    throw new Error(
      `Lifecycle adapter conformance failed:\n${details.join("\n")}`,
      { cause: failures[0]?.error },
    );
  }

  return Object.freeze({ passed });
};
