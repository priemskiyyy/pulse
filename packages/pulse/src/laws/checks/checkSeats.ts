import { expect } from "@anomaly/tear/mbt";
import type { Seat } from "src/laws/types/TwoPulses";
import type { LifecycleState } from "src/types/LifecycleState";

type Rest = {
  problems: string[];
  seats: Seat[];
  listeners: number;
  listenersOfOne: number;
  getTruth: (seat: Seat) => LifecycleState;
};

/** What has to be true for two Pulses on one host whenever nothing is happening. */
export const checkSeats = ({
  problems,
  seats,
  listeners,
  listenersOfOne,
  getTruth,
}: Rest) => {
  expect(problems, "nothing-that-may-never-happen").toEqual([]);

  const running = seats.filter(({ life }) => life === "running");

  expect(listeners, "one-set-of-listeners-for-each-that-runs").toEqual(
    running.length * listenersOfOne,
  );

  for (const seat of running) {
    const { phase, interaction, toldPhase } = seat;

    expect({ phase, interaction }, "says-what-the-host-says").toEqual(
      getTruth(seat),
    );

    expect(toldPhase, "a-crossing-is-told").toEqual(phase);
  }

  for (const { life, phase, interaction, lastState } of seats) {
    if (life === "over") {
      expect(lastState, "an-ended-one-stays-as-it-was").toEqual({
        phase,
        interaction,
      });
    }
  }
};
