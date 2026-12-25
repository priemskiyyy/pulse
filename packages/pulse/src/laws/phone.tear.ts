import { choice, host, test } from "@anomaly/tear/mbt";
import type { Choice } from "@anomaly/tear/mbt";
import { reactNative } from "src/adapters/react-native/reactNative";
import { createAppState } from "src/adapters/react-native/reactNative.fixture";
import type { AppStateStatus } from "src/adapters/react-native/types/AppStateStatus";
import { checkSeats } from "src/laws/checks/checkSeats";
import { TwoPulses } from "src/laws/TwoPulses.fixture";
import type {
  Ambush,
  HostEvent,
  Moment,
  Move,
  Seat,
  Who,
} from "src/laws/types/TwoPulses";
import type { InteractionState } from "src/types/InteractionState";
import type { LifecycleState } from "src/types/LifecycleState";
import { UNKNOWN_LIFECYCLE_STATE } from "src/utils/constants/states";

type Platform = "ios" | "android";

type PhoneEvent = AppStateStatus | "focus" | "blur";

type Act =
  | { op: "take a phone"; platform: Platform }
  | HostEvent<PhoneEvent>
  | Move
  // React Native tells one event after the other, so nothing of the phone happens inside a callback.
  | Ambush<Move>;

type Phone = {
  platform: Platform;
  status: AppStateStatus;
  // The last focus or blur, and when Android last left the foreground.
  focus: { value: InteractionState; at: number };
  awayAt: number;
};

type App = {
  running: {
    phone: Phone;
    appState: ReturnType<typeof createAppState>;
    pulses: TwoPulses<PhoneEvent>;
  } | null;
};

const getAway = (status: AppStateStatus) => {
  if (status === "active" || status === "background") {
    return status;
  }

  return "unknown";
};

const createRunning = (platform: Platform) => {
  const appState = createAppState("active");

  const phone: Phone = {
    platform,
    status: "active",
    focus: { value: "unknown", at: 0 },
    awayAt: 0,
  };

  const pulses = new TwoPulses<PhoneEvent>(
    reactNative({ appState: appState.appState, platform }),
    (event) => {
      if (event === "focus") {
        phone.focus = { value: "available", at: pulses.time };
        appState.focus();

        return;
      }

      if (event === "blur") {
        phone.focus = { value: "unavailable", at: pulses.time };
        appState.blur();

        return;
      }

      // A repeat keeps the focus that came for the next active. All that Android does not document is one and the same to it.
      if (event !== "active" && getAway(event) !== getAway(phone.status)) {
        phone.awayAt = pulses.time;
      }

      phone.status = event;
      appState.change(event);
    },
  );

  return { phone, appState, pulses };
};

const phone = host<
  App,
  Act,
  null,
  { problems: string[]; seats: Seat[]; listeners: number; phone: Phone | null }
>({
  open: () => ({ running: null }),
  act: (app, act) => {
    if (act.op === "take a phone") {
      app.running = createRunning(act.platform);
    } else {
      app.running?.pulses.perform(act);
    }

    return null;
  },
  observe: ({ running }) => {
    if (running === null) {
      return { problems: [], seats: [], listeners: 0, phone: null };
    }

    return {
      problems: [...running.pulses.problems],
      seats: running.pulses.read(),
      listeners: running.appState.subscriptionCount(),
      phone: { ...running.phone },
    };
  },
  close: ({ running }) => running?.pulses.end(),
});

const WHO: Who[] = ["first", "second"];

const MOMENTS: Moment[] = ["state", "background", "foreground", "diagnostic"];

const MOVES = WHO.flatMap((who): Move[] => [
  { op: "start", who },
  { op: "dispose", who },
  { op: "renew", who },
]);

const CHOICES: Choice<Act>[] = [
  choice<Act>({ op: "host", event: "active" }, 12),
  choice<Act>({ op: "host", event: "background" }, 10),
  choice<Act>({ op: "host", event: "inactive" }, 5),
  choice<Act>({ op: "host", event: "unknown" }, 2),
  choice<Act>({ op: "host", event: "extension" }),
  choice<Act>({ op: "host", event: "focus" }, 8),
  choice<Act>({ op: "host", event: "blur" }, 8),
  ...MOVES.map((move) => choice<Act>(move, move.op === "start" ? 10 : 3)),
  ...WHO.flatMap((who) =>
    MOMENTS.flatMap((at) =>
      MOVES.map((then) => choice<Act>({ op: "arm", who, at, then })),
    ),
  ),
];

const PHONES: Choice<Act>[] = [
  choice<Act>({ op: "take a phone", platform: "ios" }),
  choice<Act>({ op: "take a phone", platform: "android" }),
];

const getTruth = (
  { platform, status, focus, awayAt }: Phone,
  { startedAt }: Seat,
): LifecycleState => {
  if (status === "background") {
    return { phase: "background", interaction: "unavailable" };
  }

  if (status === "inactive" && platform === "ios") {
    return { phase: "foreground", interaction: "unavailable" };
  }

  if (status !== "active") {
    return UNKNOWN_LIFECYCLE_STATE;
  }

  if (platform === "ios") {
    return { phase: "foreground", interaction: "available" };
  }

  // Android says nothing about focus, so only what this one has heard since then counts.
  const isHeard = focus.at > startedAt && focus.at > awayAt;

  return {
    phase: "foreground",
    interaction: isHeard ? focus.value : "unknown",
  };
};

export default test<Act, { before: Seat[] }, { phone: typeof phone }>({
  id: "two-on-a-phone",
  description:
    "Two Pulses on one AppState of iOS or Android, while each ends or starts from inside a callback of the other: both say what the phone has told them, an ended one says nothing, and no subscription stays.",
  maxSteps: 40,
  hosts: { phone },
  cover: {
    "one ends while the other runs": 5,
    "they have heard different things": 5,
  },
  state: () => ({ before: [] }),
  choices: ({ snapshots }) =>
    snapshots.phone.phone === null ? PHONES : CHOICES,
  act: ({ hosts, state, snapshots }, act) => {
    state.before = [...snapshots.phone.seats];
    hosts.phone.send(act);
  },
  check: (world) => {
    const { snapshots, state } = world;

    const { problems, seats, listeners, phone: seen } = snapshots.phone;

    if (seen === null) {
      return;
    }

    const lives = seats.map(({ life }) => life);

    if (lives.includes("over") && lives.includes("running")) {
      world.collect("one ends while the other runs");
    }

    const truths = new Set(
      seats
        .filter(({ life }) => life === "running")
        .map((seat) => getTruth(seen, seat).interaction),
    );

    if (truths.size > 1) {
      world.collect("they have heard different things");
    }

    checkSeats({
      problems,
      seats,
      before: [...state.before],
      listeners,
      listenersOfOne: seen.platform === "ios" ? 1 : 3,
      getTruth: (seat) => getTruth(seen, seat),
    });
  },
});
