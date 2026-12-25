import type { Action, ObserveAction } from "src/laws/types/Action";
import type { Life } from "src/laws/types/Life";
import type { Told } from "src/laws/types/Told";
import type { LifecycleState } from "src/types/LifecycleState";
import type { PulseDiagnostic } from "src/types/PulseDiagnostic";

/** Every list of these values with exactly this many of them. */
export function* listOrders<TValue>(
  values: TValue[],
  length: number,
): Generator<TValue[]> {
  if (length === 0) {
    yield [];

    return;
  }

  for (const order of listOrders(values, length - 1)) {
    for (const value of values) {
      yield [...order, value];
    }
  }
}

export const say = (
  phase: ObserveAction["phase"],
  {
    interaction = "unavailable",
    clock = 0,
  }: Partial<Pick<ObserveAction, "interaction" | "clock">> = {},
): ObserveAction => ({ kind: "observe", phase, interaction, clock });

const PHASES: ObserveAction["phase"][] = [
  "foreground",
  "background",
  "unknown",
];

const INTERACTIONS: ObserveAction["interaction"][] = [
  "available",
  "unavailable",
  "unknown",
];

/** The seven snapshots that are valid, and the two that are not. */
export const EVERY_SNAPSHOT = PHASES.flatMap((phase) =>
  INTERACTIONS.map((interaction) => say(phase, { interaction })),
);

export const EVERY_MOMENT = PHASES.flatMap((phase) =>
  [0, 1, 2].map((clock) => say(phase, { clock })),
).concat(PHASES.map((phase) => say(phase, { clock: "throws" })));

export const EVERY_ACTION: Action[] = [
  ...PHASES.map((phase) => say(phase)),
  say("background", { interaction: "available" }),
  say("foreground", { clock: "throws" }),
  say("background", { clock: "disposes" }),
  say("background", { clock: "speaks" }),
  { kind: "report" },
  { kind: "join", group: "state" },
  { kind: "join", group: "background" },
  { kind: "join", group: "foreground" },
  { kind: "leave", registration: 0 },
  { kind: "leave", registration: 1 },
  { kind: "leave", registration: 2 },
  { kind: "leave", registration: 3 },
  { kind: "throw" },
  { kind: "start" },
  { kind: "dispose" },
];

export const isSame = (one: LifecycleState, other: LifecycleState) =>
  one.phase === other.phase && one.interaction === other.interaction;

const isKnown = ({ phase }: LifecycleState) => phase !== "unknown";

const getSequence = (entry: Told) => {
  if (entry.who === "diagnostic") {
    return "sequence" in entry.diagnostic ? entry.diagnostic.sequence : null;
  }

  return "sequence" in entry ? entry.sequence : null;
};

export const listDiagnostics = <TType extends PulseDiagnostic["type"]>(
  { told }: Life,
  type: TType,
) =>
  told.flatMap((entry) => {
    if (entry.who !== "diagnostic") {
      return [];
    }

    const { diagnostic } = entry;

    const isMeant = (
      value: PulseDiagnostic,
    ): value is Extract<PulseDiagnostic, { type: TType }> =>
      value.type === type;

    return isMeant(diagnostic) ? [diagnostic] : [];
  });

const listCrossings = (life: Life) =>
  listDiagnostics(life, "commit").filter(
    ({ from, to }) => isKnown(from) && isKnown(to) && from.phase !== to.phase,
  );

const listEvents = ({ told }: Life) =>
  told.flatMap((entry) =>
    entry.who === "background" || entry.who === "foreground" ? [entry] : [],
  );

/** Every event is a commit between two known phases that differ, and no listener hears it twice. Law 1. */
export const findWrongEdge = (life: Life) => {
  const crossings = listCrossings(life);
  const heard = new Set<string>();

  for (const { who, registration, sequence, from, to } of listEvents(life)) {
    const name = `${who} ${sequence} for listener ${registration}`;

    const isCrossing = crossings.some(
      (crossing) =>
        crossing.sequence === sequence &&
        crossing.to.phase === who &&
        isSame(crossing.from, from) &&
        isSame(crossing.to, to),
    );

    if (!isCrossing) {
      return `${name} is no crossing`;
    }

    if (heard.has(name)) {
      return `${name} came twice`;
    }

    heard.add(name);
  }

  return null;
};

/** No crossing without its event, as long as somebody listens. The other half of law 1. */
export const findMissedEdge = (life: Life) => {
  const heard = new Set(listEvents(life).map(({ sequence }) => sequence));

  const missed = listCrossings(life).find(
    ({ sequence }) => !heard.has(sequence),
  );

  return missed === undefined ? null : `nobody heard of ${missed.sequence}`;
};

/** Each commit starts where the one before ended, and says what the source said. Law 2. */
export const findWrongSnapshot = (life: Life, said: ObserveAction[]) => {
  const unknown: LifecycleState = { phase: "unknown", interaction: "unknown" };

  const changes = said
    .map(({ phase, interaction }) =>
      phase === "background" && interaction !== "unavailable"
        ? unknown
        : { phase, interaction },
    )
    .filter((state, at, states) => !isSame(state, states[at - 1] ?? unknown));

  const commits = listDiagnostics(life, "commit");

  if (commits.length !== changes.length) {
    return `${commits.length} commits for ${changes.length} changes`;
  }

  const isChain = commits.every(({ sequence, from, to }, at) => {
    const change = changes[at];

    return (
      sequence === at + 1 &&
      isSame(from, commits[at - 1]?.to ?? unknown) &&
      change !== undefined &&
      isSame(to, change)
    );
  });

  if (!isChain) {
    return "a commit that the source did not say";
  }

  return isSame(life.state, changes.at(-1) ?? unknown)
    ? null
    : "another snapshot at the end";
};

/** The away time of each entry, straight from the sentence in the docs: from the last departure to the entry, unless a sample in between is missing or steps back. */
export const findWrongAway = ({ told }: Life, said: ObserveAction[]) => {
  const entries = told.filter((entry) => entry.who === "foreground");
  const phases = said.map(({ phase }) => phase);
  let count = 0;

  for (const [at, { phase, clock }] of said.entries()) {
    if (phase !== "foreground" || phases[at - 1] !== "background") {
      continue;
    }

    const left = phases.lastIndexOf("foreground", at - 1) + 1;
    const isSeen = left > 0 && !phases.slice(left, at).includes("unknown");
    const past = said.slice(0, left).map((step) => step.clock);
    const before = past.filter((time) => typeof time === "number").at(-1) ?? 0;
    const samples = said.slice(left, at + 1).map((step) => step.clock);

    const isGood = samples.every(
      (time, index) =>
        typeof time === "number" &&
        time >= Math.max(...[before, ...samples.slice(0, index)].map(Number)),
    );

    const away = isSeen && isGood ? Number(clock) - Number(samples[0]) : null;
    const entry = entries[count];

    count += 1;

    if (entry?.observedAway !== away) {
      return `away ${entry?.observedAway} and not ${away}`;
    }
  }

  return entries.length === count ? null : "another number of entries";
};

/** The callbacks of one commit come together, all of them read it, and each thing the source said is answered once. Law 3. */
export const findWrongTurn = (life: Life) => {
  const callbacks = life.told.filter((entry) => entry.who !== "refused");
  let sequence = 0;

  for (const [at, entry] of callbacks.entries()) {
    const before = callbacks[at - 1];
    const now = getSequence(entry) ?? sequence;

    if (now < sequence) {
      return `callback ${at} is late`;
    }

    sequence = now;

    if (before === undefined || isSame(before.reads, entry.reads)) {
      continue;
    }

    // Something new is first read by a state listener, or by a diagnostic when nobody listens.
    if (before.who === "state" || entry.who === "after") {
      return `callback ${at} reads another commit`;
    }
  }

  return null;
};

/** After the end nobody is called, and the source is let go as often as it was asked. Law 4. */
export const findLifeAfterEnd = ({ told, observed, released }: Life) => {
  if (observed > 1) {
    return `asked the source ${observed} times`;
  }

  if (released !== observed) {
    return `let the source go ${released} times`;
  }

  // The callback that ended it still answers what it reads. After that there is only a call that was refused.
  const end = told.map(({ who }) => who).lastIndexOf("after");
  const late = told.slice(end + 1).filter(({ who }) => who !== "refused");

  return end === -1 || late.length === 0
    ? null
    : `${late.length} callbacks after the end`;
};
