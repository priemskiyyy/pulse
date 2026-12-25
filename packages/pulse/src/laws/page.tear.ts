import { choice, host, test } from "@anomaly/tear/mbt";
import type { Choice } from "@anomaly/tear/mbt";
import { browser } from "src/adapters/browser/browser";
import { createPage } from "src/adapters/browser/browser.fixture";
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
import type { LifecycleState } from "src/types/LifecycleState";

type PageEvent =
  | "hide"
  | "show"
  | "focus"
  | "blur"
  | "leave"
  | "come back"
  | "freeze"
  | "resume"
  | "prerender"
  | "activate";

type Inside = HostEvent<"hide" | "show" | "focus" | "blur"> | Move;

type Act = HostEvent<PageEvent> | Move | Ambush<Inside>;

type App = {
  page: ReturnType<typeof createPage>;
  pulses: TwoPulses<PageEvent>;
  leftAt: number | null;
};

const LISTENERS = 8;

const createApp = () => {
  const page = createPage();

  const app: App = {
    page,
    leftAt: null,
    pulses: new TwoPulses(browser({ target: page.window }), (event) => {
      const happen: Record<PageEvent, () => void> = {
        hide: page.hide,
        show: page.show,
        focus: page.focus,
        blur: page.blur,
        leave: () => {
          app.leftAt = app.pulses.time;
          page.pageHide(true);
        },
        "come back": () => {
          app.leftAt = null;
          page.pageShow(true);
        },
        freeze: () => page.fire(page.document, "freeze"),
        resume: () => page.fire(page.document, "resume"),
        prerender: () => {
          page.page.prerendering = true;
          page.fire(page.document, "prerenderingchange");
        },
        activate: () => {
          page.page.prerendering = false;
          page.fire(page.document, "prerenderingchange");
        },
      };

      happen[event]();
    }),
  };

  return app;
};

const page = host<
  App,
  Act,
  null,
  {
    problems: string[];
    seats: Seat[];
    listeners: number;
    isVisible: boolean;
    isFocused: boolean;
    leftAt: number | null;
  }
>({
  open: () => createApp(),
  act: ({ pulses }, act) => {
    pulses.perform(act);

    return null;
  },
  observe: ({ page: { page: seen, registrations }, pulses, leftAt }) => ({
    problems: [...pulses.problems],
    seats: pulses.read(),
    listeners: registrations.length,
    isVisible: seen.visibility === "visible" && seen.prerendering !== true,
    isFocused: seen.focused,
    leftAt,
  }),
  close: ({ pulses, page: { window } }) => {
    pulses.end();
    window.close();
  },
});

const WHO: Who[] = ["first", "second"];

const MOMENTS: Moment[] = ["state", "background", "foreground", "diagnostic"];

const MOVES = WHO.flatMap((who): Move[] => [
  { op: "start", who },
  { op: "dispose", who },
  { op: "renew", who },
]);

const INSIDE: Inside[] = [
  { op: "host", event: "hide" },
  { op: "host", event: "show" },
  { op: "host", event: "focus" },
  { op: "host", event: "blur" },
  ...MOVES,
];

const CHOICES: Choice<Act>[] = [
  choice<Act>({ op: "host", event: "hide" }, 12),
  choice<Act>({ op: "host", event: "show" }, 12),
  choice<Act>({ op: "host", event: "focus" }, 8),
  choice<Act>({ op: "host", event: "blur" }, 8),
  choice<Act>({ op: "host", event: "leave" }, 6),
  choice<Act>({ op: "host", event: "come back" }, 10),
  choice<Act>({ op: "host", event: "freeze" }, 2),
  choice<Act>({ op: "host", event: "resume" }, 2),
  choice<Act>({ op: "host", event: "prerender" }, 2),
  choice<Act>({ op: "host", event: "activate" }, 6),
  ...MOVES.map((move) => choice<Act>(move, move.op === "start" ? 12 : 3)),
  ...WHO.flatMap((who) =>
    MOMENTS.flatMap((at) =>
      INSIDE.map((then) => choice<Act>({ op: "arm", who, at, then })),
    ),
  ),
];

const BACKGROUND: LifecycleState = {
  phase: "background",
  interaction: "unavailable",
};

export default test<Act, { before: Seat[] }, { page: typeof page }>({
  id: "two-on-a-page",
  description:
    "Two Pulses on one page, while it hides, leaves, freezes and comes back, and while each ends or starts from inside a callback of the other: both say what the page says, an ended one says nothing, and no listener stays.",
  maxSteps: 40,
  hosts: { page },
  cover: { "one ends while the other runs": 5, "both hold after a leave": 1 },
  state: () => ({ before: [] }),
  choices: () => CHOICES,
  act: ({ hosts, state, snapshots }, act) => {
    state.before = [...snapshots.page.seats];
    hosts.page.send(act);
  },
  check: (world) => {
    const { snapshots, state } = world;

    const { problems, seats, listeners, isVisible, isFocused, leftAt } =
      snapshots.page;

    const isHeld = ({ startedAt }: Seat) =>
      leftAt !== null && startedAt < leftAt;

    const lives = seats.map(({ life }) => life);

    if (lives.includes("over") && lives.includes("running")) {
      world.collect("one ends while the other runs");
    }

    if (seats.every((seat) => seat.life === "running" && isHeld(seat))) {
      world.collect("both hold after a leave");
    }

    checkSeats({
      problems,
      seats,
      before: [...state.before],
      listeners,
      listenersOfOne: LISTENERS,
      getTruth: (seat) => {
        if (isHeld(seat) || !isVisible) {
          return BACKGROUND;
        }

        return {
          phase: "foreground",
          interaction: isFocused ? "available" : "unavailable",
        };
      },
    });
  },
});
