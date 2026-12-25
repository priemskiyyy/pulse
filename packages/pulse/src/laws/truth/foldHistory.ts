import { SPOKEN } from "src/laws/histories/SPOKEN";
import { foldObservation, NOTHING_SAID } from "src/laws/truth/foldObservation";
import type { Action, ObserveAction } from "src/laws/types/Action";
import type { Failure } from "src/laws/types/Failure";
import type { History } from "src/laws/types/History";
import type { Life } from "src/laws/types/Life";
import type { Told } from "src/laws/types/Told";
import type { PulseDiagnostic } from "src/types/PulseDiagnostic";

type Heard = ObserveAction | { kind: "report" };

type Listener = {
  group: Extract<Action, { kind: "join" }>["group"];
  isActive: boolean;
};

const SOURCE = { name: "scripted" };

/**
 * The simple truth: what the docs say that one history looks like, worked out
 * over one list and without any code of Pulse. What is heard while something is
 * told goes to the end of the list, and that is the whole rule for turns.
 */
export const foldHistory = ({
  probe,
  setup,
  steps,
  reactions,
}: History): Life => {
  const told: Told[] = [];
  const heard: Heard[] = [];
  const listeners: Listener[] = [];
  const adapter = { probed: 0, observed: 0, released: 0 };
  let life: "new" | "starting" | "running" | "failed" | "disposed" = "new";
  let isTelling = false;
  let past = NOTHING_SAID;
  let calls = 0;

  const is = (...lives: (typeof life)[]) => lives.includes(life);

  const refuse = (what: "start" | "join", reason: string) => {
    told.push({ who: "refused", what, reason });
  };

  const end = (how: "failed" | "disposed") => {
    life = how;
    heard.length = 0;

    for (const listener of listeners) {
      listener.isActive = false;
    }
  };

  // One callback, and everything that is done inside it. It answers what the callback threw.
  const call = (entry: Told) => {
    const at = calls;
    const now = reactions.filter((reaction) => reaction.at === at);

    calls += 1;
    told.push(entry);

    for (const { action } of now) {
      perform(action);
    }

    if (now.length > 0) {
      told.push({ who: "after", reads: past.state });
    }

    if (now.some(({ action }) => action.kind === "throw")) {
      return `callback ${at}`;
    }

    return null;
  };

  const report = (failures: Failure[]) => {
    for (const failure of failures) {
      if (is("running")) {
        const { state: reads, sequence } = past;

        call({ who: "error", reads, sequence, ...failure });
      }
    }
  };

  const diagnose = (diagnostic: PulseDiagnostic) => {
    if (!is("running")) {
      return;
    }

    const reason = call({ who: "diagnostic", reads: past.state, diagnostic });

    if (reason !== null) {
      report([{ origin: "diagnostic", reason }]);
    }
  };

  const tellObservation = (observation: ObserveAction) => {
    const { from, isChange, transition, observedAt, observedAway, ...now } =
      foldObservation(past, observation);

    const { failures } = now;

    ({ past } = now);

    const { state: to, sequence } = past;

    if (!isChange) {
      report(failures);
      diagnose({ type: "duplicate", sequence, state: to });

      return;
    }

    const event = { sequence, from, to, observedAt };
    const present = [...listeners.entries()];

    for (const [registration, listener] of present) {
      if (listener.group === "state" && listener.isActive) {
        const reason = call({ who: "state", registration, reads: to });

        if (reason !== null) {
          failures.push({ origin: "state-listener", reason });
        }
      }
    }

    for (const [registration, listener] of present) {
      if (
        transition !== null &&
        listener.group === transition &&
        listener.isActive
      ) {
        const reason = call(
          transition === "background"
            ? { who: transition, registration, reads: to, ...event }
            : {
                who: transition,
                registration,
                reads: to,
                ...event,
                observedAway,
              },
        );

        if (reason !== null) {
          failures.push({ origin: "transition-listener", reason });
        }
      }
    }

    report(failures);
    diagnose({ type: "commit", ...event, transition });
  };

  const tell = () => {
    if (isTelling || !is("running")) {
      return;
    }

    isTelling = true;

    for (const input of heard) {
      if (input.kind === "report") {
        report([{ origin: "adapter", reason: "report" }]);
      } else {
        tellObservation(input);
      }
    }

    heard.length = 0;
    isTelling = false;
  };

  const hear = (input: Heard) => {
    if (adapter.observed === 0 || is("failed", "disposed")) {
      return;
    }

    if (input.kind === "observe" && input.clock === "disposes") {
      dispose();

      return;
    }

    if (input.kind === "observe" && input.clock === "speaks") {
      heard.push({ ...input, clock: 1 });
      hear(SPOKEN);

      return;
    }

    heard.push(input);
    tell();
  };

  const fail = () => {
    if (!is("disposed")) {
      end("failed");
    }

    refuse("start", "START_FAILED");
  };

  const start = () => {
    if (is("disposed")) {
      refuse("start", "DISPOSED");

      return;
    }

    if (is("failed")) {
      refuse("start", "FAILED_INSTANCE");

      return;
    }

    if (!is("new")) {
      return;
    }

    life = "starting";
    adapter.probed += 1;
    probe.actions.forEach(perform);

    if (probe.answer === "throws") {
      fail();

      return;
    }

    if (is("disposed")) {
      return;
    }

    if (!probe.answer) {
      life = "running";
      diagnose({ type: "unavailable", adapter: SOURCE });

      return;
    }

    adapter.observed += 1;
    setup.actions.forEach(perform);

    if (setup.answer === "throws") {
      fail();

      return;
    }

    if (is("disposed")) {
      adapter.released += 1;

      return;
    }

    life = "running";
    isTelling = true;
    diagnose({ type: "started", adapter: SOURCE });
    isTelling = false;
    tell();
  };

  const dispose = () => {
    if (is("running")) {
      adapter.released = adapter.observed;
    }

    if (!is("disposed")) {
      end("disposed");
    }
  };

  const join = (group: Listener["group"]) => {
    if (is("disposed")) {
      refuse("join", "DISPOSED");

      return;
    }

    if (is("failed")) {
      refuse("join", "FAILED_INSTANCE");

      return;
    }

    listeners.push({ group, isActive: true });
  };

  const perform = (action: Action) => {
    if (action.kind === "observe" || action.kind === "report") {
      hear(action);
    }

    if (action.kind === "join") {
      join(action.group);
    }

    if (action.kind === "leave") {
      const listener = listeners[action.registration];

      if (listener !== undefined) {
        listener.isActive = false;
      }
    }

    if (action.kind === "start") {
      start();
    }

    if (action.kind === "dispose") {
      dispose();
    }
  };

  steps.forEach(perform);

  return { told, state: past.state, ...adapter };
};
