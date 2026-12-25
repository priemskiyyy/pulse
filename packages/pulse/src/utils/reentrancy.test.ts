import type { LifecycleAdapter } from "src/types/LifecycleAdapter";
import type { PulseDiagnostic } from "src/types/PulseDiagnostic";
import { Pulse } from "src/utils/Pulse";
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
