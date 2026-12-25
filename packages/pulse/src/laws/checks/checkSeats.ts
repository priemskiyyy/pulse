import { expect } from "@anomaly/tear/mbt";
import type { Seat } from "src/laws/types/TwoPulses";
import type { LifecycleState } from "src/types/LifecycleState";

type Rest = {
  problems: string[];
  seats: Seat[];
  before: Seat[];
  listeners: number;
  listenersOfOne: number;
  getTruth: (seat: Seat) => LifecycleState;
};

/** What has to be true for two Pulses on one host whenever nothing is happening. */
export const checkSeats = ({
  problems,
  seats,
  before,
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
    const { phase, interaction, lastEvent } = seat;

    expect({ phase, interaction }, "says-what-the-host-says").toEqual(
      getTruth(seat),
    );

    if (phase !== "unknown" && lastEvent !== null) {
      expect(lastEvent, "the-last-event-is-the-phase").toEqual(phase);
    }
  }

  for (const seat of seats) {
    const past = before.find(
      ({ who, round }) => who === seat.who && round === seat.round,
    );

    if (past === undefined) {
      continue;
    }

    if (past.life === "over") {
      expect(seat, "an-ended-one-stays-as-it-was").toEqual(past);
      continue;
    }

    // One that ended from inside its own state listener has crossed, and tells it to nobody anymore.
    if (seat.life === "over") {
      continue;
    }

    if (past.phase === "unknown" || seat.phase === "unknown") {
      continue;
    }

    if (past.phase !== seat.phase) {
      expect(seat.lastEvent, "a-crossing-is-told").toEqual(seat.phase);
    }
  }
};
