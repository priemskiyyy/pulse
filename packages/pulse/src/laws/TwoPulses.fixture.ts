import type {
  Ambush,
  HostEvent,
  Moment,
  Move,
  Seat,
  Transition,
  Who,
} from "src/laws/types/TwoPulses";
import type { LifecycleAdapter } from "src/types/LifecycleAdapter";
import { Pulse } from "src/utils/Pulse";
import { PulseError } from "src/utils/PulseError";

type Tenant = Pick<Seat, "life" | "startedAt" | "toldPhase" | "lastState"> & {
  pulse: Pulse;
  commits: number;
};

const describe = (error: unknown) =>
  error instanceof Error ? error.message : "something that is no error";

const TRANSITIONS: Transition[] = ["background", "foreground"];

export const WHO: Who[] = ["first", "second"];

export const MOMENTS: Moment[] = [
  "state",
  "background",
  "foreground",
  "diagnostic",
];

export const MOVES = WHO.flatMap((who): Move[] => [
  { op: "start", who },
  { op: "dispose", who },
  { op: "renew", who },
]);

/** Two Pulses on one adapter, and so on one host. It writes down whatever may never happen, no matter what the host does. */
export class TwoPulses<TEvent> {
  problems: string[] = [];
  // Counts everything that is done, so what came first can be told.
  time = 0;
  #adapter: LifecycleAdapter;
  #happen: (event: TEvent) => void;
  #tenants: Record<Who, Tenant>;
  #ambushes: Ambush<HostEvent<TEvent> | Move>[] = [];

  constructor(adapter: LifecycleAdapter, happen: (event: TEvent) => void) {
    this.#adapter = adapter;
    this.#happen = happen;
    this.#tenants = {
      first: this.#open("first"),
      second: this.#open("second"),
    };
  }

  #open(who: Who) {
    const tenant: Tenant = {
      life: "new",
      startedAt: 0,
      toldPhase: "unknown",
      lastState: null,
      commits: 0,
      pulse: new Pulse({
        adapter: this.#adapter,
        onError: (error, { origin }) => {
          this.problems.push(`${who}: ${origin} reported ${describe(error)}`);
        },
        onDiagnostic: (diagnostic) => {
          if (diagnostic.type === "commit") {
            tenant.commits += 1;

            if (diagnostic.sequence !== tenant.commits) {
              this.problems.push(`${who}: a commit is missing`);
            }
          }

          this.#hear(tenant, who, "diagnostic");
        },
      }),
    };

    tenant.pulse.state.subscribe(() => {
      const { phase } = tenant.pulse.state.get();

      if (phase === "unknown" || tenant.toldPhase === "unknown") {
        tenant.toldPhase = phase;
      }

      this.#hear(tenant, who, "state");
    });

    for (const transition of TRANSITIONS) {
      tenant.pulse.on(transition, ({ to }) => {
        if (tenant.toldPhase === transition) {
          this.problems.push(
            `${who}: ${transition} came although it was there already`,
          );
        }

        if (to !== tenant.pulse.state.get()) {
          this.problems.push(`${who}: ${transition} and the state disagree`);
        }

        tenant.toldPhase = transition;
        this.#hear(tenant, who, transition);
      });
    }

    return tenant;
  }

  #hear(tenant: Tenant, who: Who, at: Moment) {
    if (tenant.life === "over") {
      this.problems.push(`${who}: ${at} was told after the end`);
    }

    const ambush = this.#ambushes.find(
      (other) => other.who === who && other.at === at,
    );

    if (ambush === undefined) {
      return;
    }

    this.#ambushes = this.#ambushes.filter((other) => other !== ambush);
    this.perform(ambush.then);
  }

  #moves: Record<Move["op"], (who: Who) => void> = {
    start: (who) => {
      const tenant = this.#tenants[who];

      if (tenant.life === "over") {
        this.#startAgain(who, tenant.pulse);

        return;
      }

      if (tenant.life === "new") {
        tenant.life = "running";
        tenant.startedAt = this.time;
      }

      tenant.pulse.start();
    },
    dispose: (who) => {
      const tenant = this.#tenants[who];

      tenant.life = "over";

      if (tenant.lastState === null) {
        tenant.lastState = tenant.pulse.state.get();
      }

      tenant.pulse.dispose();
    },
    renew: (who) => {
      if (this.#tenants[who].life === "over") {
        this.#tenants[who] = this.#open(who);
      }
    },
  };

  #startAgain(who: Who, pulse: Pulse) {
    try {
      pulse.start();
      this.problems.push(`${who}: started again after its end`);
    } catch (error) {
      if (!(error instanceof PulseError) || error.code !== "DISPOSED") {
        this.problems.push(
          `${who}: a start after the end threw ${describe(error)}`,
        );
      }
    }
  }

  perform(act: Ambush<HostEvent<TEvent> | Move> | HostEvent<TEvent> | Move) {
    this.time += 1;

    if ("at" in act) {
      this.#ambushes.push(act);

      return;
    }

    if ("event" in act) {
      this.#happen(act.event);

      return;
    }

    this.#moves[act.op](act.who);
  }

  read() {
    return [this.#read("first"), this.#read("second")];
  }

  #read(who: Who) {
    const { life, startedAt, toldPhase, lastState, pulse } = this.#tenants[who];

    const seat: Seat = {
      life,
      startedAt,
      toldPhase,
      lastState,
      ...pulse.state.get(),
    };

    return seat;
  }

  end() {
    this.#ambushes = [];
    this.perform({ op: "dispose", who: "first" });
    this.perform({ op: "dispose", who: "second" });
  }
}
