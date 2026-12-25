import { SPOKEN } from "src/laws/histories/SPOKEN";
import type { Action, ObserveAction } from "src/laws/types/Action";
import type { History } from "src/laws/types/History";
import type { Life } from "src/laws/types/Life";
import type { Told } from "src/laws/types/Told";
import type { LifecycleObserver } from "src/types/LifecycleObserver";
import { Pulse } from "src/utils/Pulse";
import { PulseError } from "src/utils/PulseError";

type Group = Extract<Action, { kind: "join" }>["group"];

const getReason = (error: unknown) => {
  if (error instanceof PulseError) {
    return error.code;
  }

  return error instanceof Error ? error.message : "not an error";
};

/** Lives one history through the public API of the real Pulse. Writes down everything it tells, and in which order the source spoke. */
export const runHistory = ({
  probe,
  setup,
  steps,
  reactions,
}: History): Life & { said: ObserveAction[] } => {
  const said: ObserveAction[] = [];
  const told: Told[] = [];
  const leave: (() => void)[] = [];
  let observer: LifecycleObserver | null = null;
  let clock: ObserveAction["clock"] = 0;
  let calls = 0;
  let probed = 0;
  let observed = 0;
  let released = 0;

  const pulse = new Pulse({
    adapter: {
      name: "scripted",
      available: () => {
        probed += 1;
        probe.actions.forEach(perform);

        if (probe.answer === "throws") {
          throw new Error("probe");
        }

        return probe.answer;
      },
      observe: (next) => {
        observed += 1;
        observer = next;
        setup.actions.forEach(perform);

        if (setup.answer === "throws") {
          throw new Error("setup");
        }

        return () => {
          released += 1;
        };
      },
    },
    now: () => {
      if (clock === "throws") {
        throw new Error("clock");
      }

      if (clock === "disposes") {
        pulse.dispose();

        return 0;
      }

      if (clock === "speaks") {
        perform(SPOKEN);

        return 1;
      }

      return clock;
    },
    onError: (error, { origin, sequence }) => {
      callBack({
        who: "error",
        reads: read(),
        origin,
        reason: getReason(error),
        sequence,
      });
    },
    onDiagnostic: (diagnostic) => {
      callBack({
        who: "diagnostic",
        reads: read(),
        diagnostic: { ...diagnostic },
      });
    },
  });

  const read = () => ({ ...pulse.state.get() });

  const callBack = (entry: Told) => {
    const at = calls;

    calls += 1;
    told.push(entry);

    const now = reactions.filter((reaction) => reaction.at === at);

    for (const { action } of now) {
      perform(action);
    }

    if (now.length > 0) {
      told.push({ who: "after", reads: read() });
    }

    if (now.some(({ action }) => action.kind === "throw")) {
      throw new Error(`callback ${at}`);
    }
  };

  const listen = {
    state: (registration) =>
      pulse.state.subscribe(() => {
        callBack({ who: "state", registration, reads: read() });
      }),
    background: (registration) =>
      pulse.on("background", ({ type, ...event }) => {
        callBack({ who: type, registration, reads: read(), ...event });
      }),
    foreground: (registration) =>
      pulse.on("foreground", ({ type, ...event }) => {
        callBack({ who: type, registration, reads: read(), ...event });
      }),
  } satisfies Record<Group, (registration: number) => () => void>;

  const attempt = (what: "start" | "join", run: () => void) => {
    try {
      run();
    } catch (error) {
      told.push({ who: "refused", what, reason: getReason(error) });
    }
  };

  const perform = (action: Action) => {
    if (action.kind === "observe") {
      const { phase, interaction } = action;

      ({ clock } = action);

      if (observer !== null) {
        said.push(action);
        observer.next({ phase, interaction });
      }
    }

    if (action.kind === "report") {
      observer?.error(new Error("report"));
    }

    if (action.kind === "join") {
      attempt("join", () => {
        leave.push(listen[action.group](leave.length));
      });
    }

    if (action.kind === "leave") {
      leave[action.registration]?.();
    }

    if (action.kind === "start") {
      attempt("start", pulse.start);
    }

    if (action.kind === "dispose") {
      pulse.dispose();
    }
  };

  steps.forEach(perform);

  return { said, told, state: read(), probed, observed, released };
};
