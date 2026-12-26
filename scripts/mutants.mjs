// Mistakes that somebody could make in this code. The tests have to notice each of them. See mutate.mjs.
// A survivor is either a missing test or dead code.

const source = "packages/pulse/src";

export const mutants = [
  {
    file: `${source}/utils/internal/commit/reduceObservation.ts`,
    find: "const usableTimestamp = wasRolledBack ? null : timestamp;",
    replace: "const usableTimestamp = timestamp;",
    describes: "a backward clock still timing an away interval",
  },
  {
    file: `${source}/utils/internal/commit/reduceObservation.ts`,
    find: "const departure = usableTimestamp === null ? null : timeline.departure;",
    replace: "const departure = timeline.departure;",
    describes: "a failed sample keeping an armed departure",
  },
  {
    file: `${source}/utils/internal/commit/reduceObservation.ts`,
    find: "  if (!Number.isFinite(away)) {",
    replace: "  if (false) {",
    describes: "an overflowing away time published as Infinity",
  },
  {
    file: `${source}/utils/internal/intake/readObservation.ts`,
    find: "  if (state === null) {",
    replace: "  if (state === undefined) {",
    describes: "background with interaction accepted as a state",
  },
  {
    file: `${source}/utils/internal/intake/sampleClock.ts`,
    find: "  if (!Number.isFinite(timestamp)) {",
    replace: "  if (false) {",
    describes: "a NaN clock sample published",
  },
  {
    file: `${source}/utils/Pulse.ts`,
    find: "    if (this.#draining) {",
    replace: "    if (false) {",
    describes: "a reentrant observation superseding the current commit",
  },
  {
    file: `${source}/utils/Pulse.ts`,
    find: "const registrations = [...registry];",
    replace: "const registrations = registry;",
    describes: "a listener added during a commit hearing that commit",
  },
  {
    file: `${source}/utils/Pulse.ts`,
    find: "    if (this.#isDisposed()) {\n      this.#runCleanup(host, cleanup);",
    replace: "    if (false) {\n      this.#runCleanup(host, cleanup);",
    describes: "a dispose during setup leaving the adapter observed",
  },
  {
    file: `${source}/utils/Pulse.ts`,
    find: "    if (!isAvailable) {",
    replace: "    if (false) {",
    describes: "an unavailable adapter observed anyway",
  },
  {
    file: `${source}/adapters/browser/browser.ts`,
    find: "so this sample and its errors are dropped.\n      if (sampled !== generation) {",
    replace: "\n      if (false) {",
    describes: "a stale document sample overwriting a newer event",
  },
  {
    file: `${source}/adapters/browser/browser.ts`,
    find: "      if (event.target !== targetWindow) {",
    replace: "      if (event.target === null) {",
    describes: "focus moving between controls resampling the page",
  },
  {
    file: `${source}/adapters/browser/browser.ts`,
    find: "      const { state, errors } = isLatched\n        ? { state: LIFECYCLE_STATES.background.unavailable, errors: [] }\n        : sampleDocument(targetDocument);",
    replace: "      const { state, errors } = sampleDocument(targetDocument);",
    describes: "resume or focus ending the pagehide latch",
  },
  {
    file: `${source}/adapters/browser/utils/sampleDocument.ts`,
    find: "  if (readPrerendering(targetDocument, errors)) {",
    replace: "  if (false) {",
    describes: "a prerendering page reported as foreground",
  },
  {
    file: `${source}/utils/internal/cleanup/removeAll.ts`,
    find: "    try {\n      remove();\n    } catch (error) {\n      failures.push(error);\n    }",
    replace: "    remove();",
    describes: "a throwing removal stopping the ones after it",
  },
  {
    file: `${source}/adapters/browser/browser.ts`,
    find: "      rollBack(removals, error);",
    replace: "      throw error;",
    describes: "a failed browser setup leaving its listeners attached",
  },
  {
    file: `${source}/adapters/react-native/reactNative.ts`,
    find: "      rollBack(removals, error);",
    replace: "      throw error;",
    describes: "a failed native setup leaving its subscriptions attached",
  },
  {
    file: `${source}/adapters/react-native/reactNative.ts`,
    find: "      Object.prototype.hasOwnProperty.call(classifications, status);",
    replace: "      true;",
    describes: "an unmapped AppState status crashing the adapter",
  },
  {
    file: `${source}/adapters/browser/browser.ts`,
    find: "        // A listener of the state above can publish newer evidence, which this report would then follow.\n        if (sampled !== generation) {",
    replace: "        if (false) {",
    describes: "a getter error reported after newer evidence",
  },
  {
    file: `${source}/utils/Pulse.ts`,
    find: "    try {\n      isAvailable = adapter.available();\n    } catch (error) {\n      throw this.#failStart(host, error);\n    }",
    replace: "    isAvailable = adapter.available();",
    describes: "a throwing availability probe escaping as a raw error",
  },
  {
    file: `${source}/adapters/react-native/reactNative.ts`,
    find: "      if (next === classification) {",
    replace: "      if (false) {",
    describes: "a duplicate background erasing focus for the next active",
  },
  {
    file: `${source}/adapters/react-native/reactNative.ts`,
    find: '      return next === "UNKNOWN";',
    replace: "      return false;",
    describes: "Android focus evidence crossing an unknown state",
  },
  {
    file: `${source}/adapters/react-native/reactNative.ts`,
    find: "      if (!hasChangedBeforeBaseline) {",
    replace: "      if (true) {",
    describes: "a stale AppState baseline overwriting a change",
  },
  {
    file: `${source}/adapters/react-native/reactNative.ts`,
    find: '      if (platform === "android") {\n        listen("focus"',
    replace: '      if (true) {\n        listen("focus"',
    describes: "iOS registering Android-only focus listeners",
  },
  {
    file: `${source}/adapters/react-native/utils/constants/classifications.ts`,
    find: '  inactive: "UNKNOWN",',
    replace: '  inactive: "INACTIVE",',
    describes: "Android inactive treated as the iOS interruption",
  },
  {
    file: "packages/react/src/hooks/useLifecycle.ts",
    find: "() => state.get(), getServerSnapshot)",
    replace: "() => state.get(), () => state.get())",
    describes: "hydration reading the live client state",
  },
  {
    file: `${source}/utils/Pulse.ts`,
    find: "    if (this.#isDisposed()) {\n      return;\n    }\n\n    // An unavailable host",
    replace: "    // An unavailable host",
    describes: "a dispose inside the probe starting the Pulse all the same",
  },
  {
    file: `${source}/utils/Pulse.ts`,
    find: '    this.#ownership = { state: "STARTING", token, host };\n\n    try {\n      isAvailable = adapter.available();',
    replace:
      '    try {\n      isAvailable = adapter.available();\n      this.#ownership = { state: "STARTING", token, host };',
    describes: "a second start inside the probe observing twice",
  },
  {
    file: `${source}/utils/Pulse.ts`,
    find: "    this.#draining = true;\n\n    const sample = ",
    replace: "    const sample = ",
    describes: "what the source says while the clock is read coming first",
  },
  {
    file: `${source}/utils/Pulse.ts`,
    find: "    if (this.#getLiveOwnership(token) === null) {\n      return;\n    }\n\n    const reports",
    replace: "    const reports",
    describes: "an observation kept although its clock ended the Pulse",
  },
  {
    file: `${source}/utils/Pulse.ts`,
    find: "const place = this.#queue.length;",
    replace: "const place = 0;",
    describes: "an observation overtaking the ones that wait",
  },
  {
    file: `${source}/utils/Pulse.ts`,
    find: '    this.#ownership = { state: "DISPOSED" };\n    this.#queue = [];',
    replace: '    this.#ownership = { state: "DISPOSED" };',
    describes: "what still waits at the end changing the last snapshot",
  },
  {
    file: `${source}/utils/Pulse.ts`,
    find: '    this.#ownership = { state: "DISPOSED" };\n    this.#queue = [];',
    replace:
      '    this.#ownership = { state: "DISPOSED" };\n    this.#timeline = INITIAL_TIMELINE;\n    this.#queue = [];',
    describes: "an end that forgets the last snapshot",
  },
  {
    file: `${source}/utils/Pulse.ts`,
    find: '    this.#queue = [];\n    this.#clearListeners();\n\n    if (ownership.state !== "RUNNING") {',
    replace:
      '    this.#queue = [];\n\n    if (ownership.state !== "RUNNING") {',
    describes: "the rest of a commit told after the end",
  },
  {
    file: `${source}/utils/Pulse.ts`,
    find: '    if (!this.#isDisposed()) {\n      this.#ownership = { state: "FAILED" };',
    replace: '    if (true) {\n      this.#ownership = { state: "FAILED" };',
    describes: "a start that fails taking the end of the Pulse back",
  },
  {
    file: `${source}/utils/Pulse.ts`,
    find: "    this.#runCleanup(ownership.host, ownership.cleanup);",
    replace: "",
    describes: "a dispose that never lets the source go",
  },
  {
    file: `${source}/utils/Pulse.ts`,
    find: "        if (!registry.has(registration)) {",
    replace: "        if (false) {",
    describes: "a listener called although it has left",
  },
  {
    file: `${source}/utils/Pulse.ts`,
    find: '    this.#draining = true;\n\n    try {\n      this.#diagnose(host, () => ({ type: "started"',
    replace: '    try {\n      this.#diagnose(host, () => ({ type: "started"',
    describes: "what the source says inside `started` told inside it",
  },
  {
    file: `${source}/utils/Pulse.ts`,
    find: "      if (!this.#isRunning()) {\n        return;\n      }\n\n      reportError(",
    replace: "      reportError(",
    describes: "an error told after the end",
  },
  {
    file: `${source}/utils/Pulse.ts`,
    find: "    if (!this.#isRunning()) {\n      return;\n    }\n\n    try {\n      onDiagnostic",
    replace: "    try {\n      onDiagnostic",
    describes: "a diagnostic told after the end",
  },
  {
    file: `${source}/utils/Pulse.ts`,
    find: "      if (this.#isRunning()) {\n        reportError(host, error",
    replace: "      if (true) {\n        reportError(host, error",
    describes:
      "a diagnostic that ends the Pulse and throws still being reported",
  },
  {
    file: `${source}/utils/Pulse.ts`,
    find: "    notifyState(reports);\n    notifyTransition(reports);",
    replace: "    notifyTransition(reports);\n    notifyState(reports);",
    describes: "the transition told before the state",
  },
  {
    file: `${source}/utils/Pulse.ts`,
    find: "    const notifyTransition = this.#captureTransition(event);\n\n    notifyState(reports);",
    replace:
      "    notifyState(reports);\n\n    const notifyTransition = this.#captureTransition(event);",
    describes:
      "a transition listener that a state listener adds hearing the same commit",
  },
  {
    file: `${source}/utils/Pulse.ts`,
    find: "    if (reduction.wasRolledBack) {",
    replace: "    if (false) {",
    describes: "a clock that went back without a report",
  },
  {
    file: `${source}/utils/Pulse.ts`,
    find: "    } finally {\n      this.#draining = false;\n    }\n  }",
    replace: "    } finally {\n      this.#draining = true;\n    }\n  }",
    describes: "a Pulse that tells one thing and then nothing",
  },
  {
    file: `${source}/utils/internal/commit/reduceObservation.ts`,
    find: "return timestamp < lastSample;",
    replace: "return timestamp <= lastSample;",
    describes:
      "two observations at the same time read as a clock that went back",
  },
  {
    file: `${source}/utils/internal/commit/reduceObservation.ts`,
    find: "const lastSample = timestamp ?? timeline.lastSample;",
    replace: "const lastSample = timestamp;",
    describes: "a failed sample hiding that the clock went back",
  },
  {
    file: `${source}/utils/internal/commit/reduceObservation.ts`,
    find: "{ ...timeline, lastSample, departure },",
    replace: "{ ...timeline, lastSample },",
    describes: "a duplicate that saw the clock go back keeping the departure",
  },
  {
    file: `${source}/utils/internal/commit/reduceObservation.ts`,
    find: "        departure: usableTimestamp,",
    replace: "        departure: timestamp,",
    describes: "a departure timed by a clock that had just gone back",
  },
  {
    file: `${source}/utils/internal/commit/reduceObservation.ts`,
    find: "isForegroundState(from) && isBackgroundState(state)",
    replace: "isBackgroundState(state)",
    describes: "a first background told as an event",
  },
  {
    file: `${source}/utils/internal/commit/reduceObservation.ts`,
    find: "isBackgroundState(from) && isForegroundState(state)",
    replace: "isForegroundState(state)",
    describes: "a first foreground told as an event",
  },
  {
    file: `${source}/utils/internal/commit/reduceObservation.ts`,
    find: "departure: null },\n    commit,\n    event: null,",
    replace: "departure },\n    commit,\n    event: null,",
    describes: "an absence timed across an unknown phase",
  },
  {
    file: `${source}/utils/internal/reporting/reportError.ts`,
    find: 'writeToConsole("Pulse: onError threw", failure, error);',
    replace: "onError(failure, context);",
    describes: "an onError that throws hearing about itself",
  },
  {
    file: `${source}/utils/internal/intake/sampleClock.ts`,
    find: '    return {\n      timestamp: null,\n      error: new PulseError({\n        code: "INVALID_CLOCK",\n        message: "The clock threw.",\n        cause: error,\n      }),\n    };',
    replace: "    throw error;",
    describes: "a clock that throws breaking the source",
  },
  {
    file: `${source}/utils/internal/cleanup/removeAll.ts`,
    find: "[error, rollbackError],",
    replace: "[rollbackError],",
    describes: "a failed rollback hiding why the setup threw",
  },
  {
    file: `${source}/utils/constants/states.ts`,
    find: '    available: Object.freeze({ phase: "foreground", interaction: "available" }),',
    replace:
      '    available: { phase: "foreground", interaction: "available" },',
    describes: "a snapshot that a listener can change for everybody",
  },
  {
    file: `${source}/adapters/browser/browser.ts`,
    find: "      if (!isLatched && targetWindow.document !== targetDocument) {",
    replace: "      if (false) {",
    describes: "a frame left behind when it loads its document",
  },
  {
    file: `${source}/adapters/browser/browser.ts`,
    find: "      removeAll(previous);",
    replace: "",
    describes: "listeners staying on the first document of a frame",
  },
  {
    file: `${source}/testing/testLifecycleAdapter.ts`,
    find: '        expectPhase(first.pulse, "background", "a second observation opened");',
    replace: "",
    describes: "an observation that takes over another one passing the suite",
  },
  {
    file: `${source}/testing/testLifecycleAdapter.ts`,
    find: '        assert(\n          harness.subscriptionCount() > before,\n          "A repeated',
    replace: '        assert(\n          true,\n          "A repeated',
    describes:
      "a repeated cleanup that closes another observation passing the suite",
  },
  {
    file: `${source}/testing/testLifecycleAdapter.ts`,
    find: '      assert(\n        lateCalls === 0,\n        "The adapter delivered a pending',
    replace:
      '      lateCalls = 0;\n      assert(\n        true,\n        "The adapter delivered a pending',
    describes: "a first snapshot after the cleanup passing the suite",
  },
  {
    file: `${source}/testing/testLifecycleAdapter.ts`,
    find: "    close(first);\n",
    replace: "",
    describes: "the first of two observations staying open in a failed check",
  },
  {
    file: `${source}/testing/testLifecycleAdapter.ts`,
    find: '        expectPhase(pulse, "background", "start in a background host");\n',
    replace: "",
    describes:
      "an adapter that is never right in the background passing the suite",
  },
  {
    file: `${source}/testing/testLifecycleAdapter.ts`,
    find: '        expectPhase(pulse, "background", "the host entered background again");\n',
    replace: "",
    describes: "an adapter that tells a departure only once passing the suite",
  },
  {
    file: `${source}/testing/testLifecycleAdapter.ts`,
    find: 'for (const start of ["Starting", "Starting again"])',
    replace: 'for (const start of ["Starting"])',
    describes: "an adapter that works only once passing the suite",
  },
  {
    file: `${source}/testing/createMockAdapter.ts`,
    find: "    waiting.push(...deliveries);",
    replace: "    waiting.unshift(...deliveries);",
    describes: "a mock that tells the newest state before the one in between",
  },
  {
    file: `${source}/testing/createMockAdapter.ts`,
    find: "      waiting = [];\n",
    replace: "",
    describes: "a mock that tells an old state after a listener threw",
  },
  {
    file: `${source}/testing/attack.ts`,
    find: "  { state: FOREGROUND, isAppFirst: true },\n",
    replace: "",
    describes: "no story with an app that is there before Pulse starts",
  },
  {
    file: `${source}/testing/attack.ts`,
    find: "if (!Number.isInteger(length) || length < 0)",
    replace: "if (length > 100)",
    describes: "an attack that tells no story and passes",
  },
  {
    file: `${source}/testing/attack/tellStory.ts`,
    find: "if (thrown.length > 0)",
    replace: "if (false)",
    describes: "an attack that is silent about a listener that throws",
  },
  {
    file: `${source}/testing/attack/tellStory.ts`,
    find: "    await answerAll();\n",
    replace: "",
    describes: "an app that is checked before its requests are answered",
  },
  {
    file: `${source}/testing/attack/tellStory.ts`,
    find: "await Promise.race([creation, asked]);",
    replace: "await creation;",
    describes: "an attack that waits for ever for an app that loads",
  },
  {
    file: `${source}/testing/attack/tellStory.ts`,
    find: "  } finally {\n    pulse.dispose();\n  }",
    replace: "  } finally {\n  }",
    describes: "an attack that leaves its Pulses open",
  },
  {
    file: `${source}/testing/attack/tellStory.ts`,
    find: "    isOver = true;\n",
    replace: "",
    describes: "a check that waits for ever for a request of its own",
  },
  {
    file: `${source}/testing/attack/tellStory.ts`,
    find: "=== false) {",
    replace: "=== null) {",
    describes: "a check that answers false and passes",
  },
  {
    file: `${source}/testing/attack/listSteps.ts`,
    find: "play: ({ waiting }) => waiting.pop()?.arrive(),",
    replace: "play: ({ waiting }) => waiting.shift()?.arrive(),",
    describes: "answers that always arrive in the order of the requests",
  },
  {
    file: `${source}/testing/attack/listSteps.ts`,
    find: "clock.set(clock.now() - wait)",
    replace: "clock.advance(wait)",
    describes: "a clock that is never set back",
  },
  {
    file: `${source}/utils/Pulse.ts`,
    find: "const registrations = [...registry];",
    replace: "const registrations = [...registry].reverse();",
    describes: "listeners that run in another order than they were added",
  },
  {
    file: "packages/react/src/hooks/useLifecycle.ts",
    find: "(listener: () => void) => state.subscribe(listener)",
    replace: "state.subscribe",
    describes: "a readable that is an instance of a class losing itself",
  },
  {
    file: "packages/solid/src/primitives/useLifecycle.ts",
    find: "    onCleanup(current.state.subscribe(() => setState(current.state.get())));\n    setState(current.state.get());",
    replace:
      "    setState(current.state.get());\n    onCleanup(current.state.subscribe(() => setState(current.state.get())));",
    describes: "Solid reading before it subscribes",
  },
  {
    file: "packages/solid/src/primitives/useLifecycle.ts",
    find: "onCleanup(current.state.subscribe(() => setState(current.state.get())));",
    replace: "current.state.subscribe(() => setState(current.state.get()));",
    describes: "Solid following a source that was replaced",
  },
  {
    file: "packages/vue/src/composables/useLifecycle.ts",
    find: "        state.value = current.state.get();\n      },",
    replace: "      },",
    describes: "Vue reading nothing when it is mounted",
  },
  {
    file: "packages/vue/src/composables/useLifecycle.ts",
    find: "        onWatcherCleanup(\n          current.state.subscribe(() => {\n            state.value = current.state.get();\n          }),\n        );\n        state.value = current.state.get();",
    replace:
      "        state.value = current.state.get();\n        onWatcherCleanup(\n          current.state.subscribe(() => {\n            state.value = current.state.get();\n          }),\n        );",
    describes: "Vue reading before it subscribes",
  },
  {
    file: "packages/svelte/src/utilities/useLifecycle.svelte.ts",
    find: "    return stop;",
    replace: "",
    describes: "Svelte following a source that was replaced",
  },
  {
    file: "packages/svelte/src/utilities/useLifecycle.svelte.ts",
    find: "    const stop = current.state.subscribe(() => {\n      snapshot = current.state.get();\n    });\n\n    snapshot = current.state.get();\n",
    replace:
      "    snapshot = current.state.get();\n\n    const stop = current.state.subscribe(() => {\n      snapshot = current.state.get();\n    });\n",
    describes: "Svelte reading before it subscribes",
  },
];
