import { testLifecycleAdapter } from "src/testing/testLifecycleAdapter";
import {
  BACKGROUND,
  createHostAdapter,
  createHostHarness,
  FOREGROUND,
} from "src/testing/testLifecycleAdapter.fixture";
import type { Host } from "src/testing/testLifecycleAdapter.fixture";
import type { LifecycleAdapter } from "src/types/LifecycleAdapter";
import type { LifecycleObserver } from "src/types/LifecycleObserver";
import type { LifecycleState } from "src/types/LifecycleState";
import { expect, test } from "vitest";

const INVALID: LifecycleState = {
  phase: "background",
  interaction: "available",
};

const later = (run: () => void) => {
  setTimeout(run, 0);
};

type Observe = LifecycleAdapter["observe"];

const createAdapter =
  (createObserve: (host: Host) => Observe) =>
  (host: Host): LifecycleAdapter => ({
    name: "mistaken",
    available: () => true,
    observe: createObserve(host),
  });

/** Follows the host for good or until the returned function is called, as a plain listener does. */
const follow = ({ listeners }: Host, hear: (state: LifecycleState) => void) => {
  listeners.add(hear);

  return () => {
    listeners.delete(hear);
  };
};

type Mistake = {
  mistake: string;
  /** What the author of the adapter reads: the check, and what it saw. */
  lines: string[];
  create: (host: Host) => LifecycleAdapter;
};

// One for each thing that the suite looks at. Without its adapter here, an assertion could vanish and nobody would notice.
const MISTAKES: Mistake[] = [
  {
    mistake: "says that a working host is not there",
    lines: [
      "is available in a working host: available() answered false in a host that should support it.",
    ],
    create: (host) => ({ ...createHostAdapter(host), available: () => false }),
  },
  {
    mistake: "subscribes when it is created",
    lines: [
      "creates no host subscription before start: Creating the adapter installed a host subscription.",
    ],
    create: (host) => {
      follow(host, () => {});

      return createHostAdapter(host);
    },
  },
  {
    mistake: "subscribes a moment after it was asked whether the host is there",
    lines: [
      "creates no host subscription before start: Probing, constructing or subscribing installed a host subscription.",
    ],
    create: (host) => ({
      ...createHostAdapter(host),
      available: () => {
        later(() => follow(host, () => {}));

        return true;
      },
    }),
  },
  {
    mistake: "starts in the background and corrects itself",
    lines: [
      "reports a valid foreground baseline: The baseline produced a transition.",
    ],
    create: createAdapter((host) => (observer) => {
      const stop = follow(host, observer.next);

      observer.next(BACKGROUND);
      observer.next(host.read());

      return stop;
    }),
  },
  {
    mistake: "starts with a snapshot that cannot be",
    lines: [
      "reports a valid foreground baseline: Invalid snapshot: The adapter reported background with an interaction other than unavailable.",
    ],
    create: createAdapter((host) => (observer) => {
      const stop = follow(host, observer.next);

      observer.next(INVALID);
      observer.next(host.read());

      return stop;
    }),
  },
  {
    mistake: "says something that cannot be on the way back",
    lines: [
      "maps background and foreground: Invalid snapshot: The adapter reported background with an interaction other than unavailable.",
      "keeps observations independent: Invalid snapshot: The adapter reported background with an interaction other than unavailable.",
    ],
    create: (host) =>
      createHostAdapter(host, (observer, state) => {
        observer.next(state);

        if (state === FOREGROUND) {
          observer.next(INVALID);
          observer.next(state);
        }
      }),
  },
  {
    mistake: "says foreground at the start, wherever the app is",
    lines: [
      "maps background and foreground: After start in a background host, the adapter reported foreground/available instead of a background phase.",
    ],
    create: createAdapter((host) => (observer) => {
      const stop = follow(host, observer.next);

      observer.next(FOREGROUND);

      return stop;
    }),
  },
  {
    mistake: "starts with what the host was when the adapter was created",
    lines: [
      "maps background and foreground: After start in a background host, the adapter reported foreground/available instead of a background phase.",
    ],
    create: (host) => {
      const baseline = host.read();

      return createAdapter(() => (observer) => {
        const stop = follow(host, observer.next);

        observer.next(baseline);

        return stop;
      })(host);
    },
  },
  {
    mistake: "says nothing when the app starts in the background",
    lines: [
      "maps background and foreground: After start in a background host, the adapter reported unknown/unknown instead of a background phase.",
    ],
    create: createAdapter((host) => (observer) => {
      const stop = follow(host, observer.next);

      if (host.read() === FOREGROUND) {
        observer.next(FOREGROUND);
      }

      return stop;
    }),
  },
  {
    mistake: "says that a host in the background is not there",
    lines: [
      "maps background and foreground: After start in a background host, the adapter reported unknown/unknown instead of a background phase.",
    ],
    create: (host) => ({
      ...createHostAdapter(host),
      available: () => host.read() === FOREGROUND,
    }),
  },
  {
    mistake: "tells its first snapshot a moment later, when it is old",
    lines: [
      "maps background and foreground: After the host entered background right after the start, the adapter reported foreground/available instead of a background phase.",
    ],
    create: createAdapter((host) => (observer) => {
      let isClosed = false;
      const stop = follow(host, observer.next);
      const baseline = host.read();

      later(() => {
        if (!isClosed) {
          observer.next(baseline);
        }
      });

      return () => {
        isClosed = true;
        stop();
      };
    }),
  },
  {
    mistake: "tells the way out and back only once",
    lines: [
      "maps background and foreground: After the host entered background again, the adapter reported foreground/available instead of a background phase.",
    ],
    create: createAdapter((host) => (observer) => {
      let changes = 0;

      const stop = follow(host, (state) => {
        changes += 1;

        if (changes < 3) {
          observer.next(state);
        }
      });

      observer.next(host.read());

      return stop;
    }),
  },
  {
    mistake: "comes back only once",
    lines: [
      "maps background and foreground: After the host returned to foreground again, the adapter reported background/unavailable instead of a foreground phase.",
    ],
    create: createAdapter((host) => (observer) => {
      let returns = 0;

      const stop = follow(host, (state) => {
        if (state === FOREGROUND) {
          returns += 1;
        }

        if (state === BACKGROUND || returns < 2) {
          observer.next(state);
        }
      });

      observer.next(host.read());

      return stop;
    }),
  },
  {
    mistake: "shares one subscription, and never renews it",
    lines: [
      "removes every subscription when cleanup returns: Starting again installed no host subscription the harness can count.",
    ],
    create: createAdapter((host) => {
      const observers = new Set<LifecycleObserver>();
      let stop: (() => void) | null = null;

      return (observer) => {
        observers.add(observer);

        if (stop === null) {
          stop = follow(host, (state) =>
            observers.forEach(({ next }) => next(state)),
          );
        }

        observer.next(host.read());

        return () => {
          observers.delete(observer);

          if (observers.size === 0) {
            stop?.();
          }
        };
      };
    }),
  },
  {
    mistake: "never tells that the app has left",
    lines: [
      "maps background and foreground: After the host entered background, the adapter reported foreground/available instead of a background phase.",
      "keeps observations independent: After a second observation opened, the adapter reported foreground/available instead of a background phase.",
    ],
    create: (host) => createHostAdapter(host, () => {}),
  },
  {
    mistake: "never tells that the app is back",
    lines: [
      "maps background and foreground: After the host returned to foreground, the adapter reported background/unavailable instead of a foreground phase.",
    ],
    create: (host) =>
      createHostAdapter(host, (observer, state) => {
        if (state !== FOREGROUND) {
          observer.next(state);
        }
      }),
  },
  {
    mistake: "flickers on the way into the background",
    lines: [
      "maps background and foreground: The transitions were [background, foreground, background, foreground] instead of [background, foreground].",
    ],
    create: (host) =>
      createHostAdapter(host, (observer, state) => {
        observer.next(state);

        if (state === BACKGROUND) {
          observer.next(FOREGROUND);
          observer.next(state);
        }
      }),
  },
  {
    mistake: "reports an error with each change",
    lines: [
      "maps background and foreground: The adapter reported: adapter: noise",
      "keeps observations independent: The adapter reported: adapter: noise",
    ],
    create: (host) =>
      createHostAdapter(host, (observer, state) => {
        observer.next(state);
        observer.error(new Error("noise"));
      }),
  },
  {
    mistake: "reports something that has no text",
    lines: [
      "reports a valid foreground baseline: The adapter reported: adapter: a value without a text",
    ],
    create: createAdapter((host) => (observer) => {
      const stop = follow(host, observer.next);

      observer.next(host.read());
      observer.error(Object.create(null));

      return stop;
    }),
  },
  {
    mistake: "reads the host once and never subscribes",
    lines: [
      "removes every subscription when cleanup returns: Starting installed no host subscription the harness can count.",
    ],
    create: createAdapter((host) => (observer) => {
      observer.next(host.read());

      return () => {};
    }),
  },
  {
    mistake: "never lets the host go",
    lines: [
      "removes every subscription when cleanup returns: A host subscription remained once cleanup returned.",
      "keeps observations independent: A host subscription remained once both observations closed.",
      "stays silent after cleanup: The adapter called its observer after cleanup.",
    ],
    create: createAdapter((host) => (observer) => {
      follow(host, observer.next);
      observer.next(host.read());

      return () => {};
    }),
  },
  {
    mistake: "has one observer for all, so the second takes the first one over",
    lines: [
      "keeps observations independent: After a second observation opened, the adapter reported foreground/available instead of a background phase.",
    ],
    create: createAdapter((host) => {
      let current: LifecycleObserver | null = null;

      return (observer) => {
        current = observer;

        const stop = follow(host, (state) => current?.next(state));

        observer.next(host.read());

        return stop;
      };
    }),
  },
  {
    mistake: "tells changes only to whoever came first",
    lines: [
      "keeps observations independent: After the host entered background, the adapter reported foreground/available instead of a background phase.",
    ],
    create: createAdapter((host) => {
      const open: LifecycleObserver[] = [];

      return (observer) => {
        const mine: LifecycleObserver = {
          next: (state) => observer.next(state),
          error: (error) => observer.error(error),
        };

        open.push(mine);

        const stop = follow(host, (state) => {
          if (open.indexOf(mine) === 0) {
            mine.next(state);
          }
        });

        observer.next(host.read());

        return () => {
          open.splice(open.indexOf(mine), 1);
          stop();
        };
      };
    }),
  },
  {
    mistake: "falls silent for everybody once one is closed",
    lines: [
      "keeps observations independent: After the first observation closed, the adapter reported foreground/available instead of a background phase.",
    ],
    create: createAdapter((host) => {
      let isClosed = false;

      return (observer) => {
        const stop = follow(host, (state) => {
          if (!isClosed) {
            observer.next(state);
          }
        });

        observer.next(host.read());

        return () => {
          isClosed = true;
          stop();
        };
      };
    }),
  },
  {
    mistake: "takes every listener away when one is closed",
    lines: [
      "keeps observations independent: Disposing one observation removed the other's subscriptions.",
    ],
    create: createAdapter((host) => (observer) => {
      follow(host, observer.next);
      observer.next(host.read());

      return () => host.listeners.clear();
    }),
  },
  {
    mistake:
      "counts a repeated cleanup, and closes another observation with it",
    lines: [
      "cleans up idempotently: A repeated cleanup removed the subscriptions of another observation.",
    ],
    create: createAdapter((host) => {
      const observers = new Set<LifecycleObserver>();
      let users = 0;

      const listener = (state: LifecycleState) => {
        for (const observer of observers) {
          observer.next(state);
        }
      };

      return (observer) => {
        observers.add(observer);
        users += 1;
        host.listeners.add(listener);
        observer.next(host.read());

        return () => {
          observers.delete(observer);
          users -= 1;

          if (users === 0) {
            host.listeners.delete(listener);
          }
        };
      };
    }),
  },
  {
    mistake: "subscribes again a moment after a repeated cleanup",
    lines: [
      "cleans up idempotently: A repeated cleanup left or reinstalled a host subscription.",
    ],
    create: createAdapter((host) => (observer) => {
      const stop = follow(host, observer.next);
      let cleanups = 0;

      observer.next(host.read());

      return () => {
        cleanups += 1;
        stop();

        if (cleanups > 1) {
          later(() => follow(host, () => {}));
        }
      };
    }),
  },
  {
    mistake: "subscribes again a moment after the last one is closed",
    lines: [
      "cleans up idempotently: A repeated cleanup left or reinstalled a host subscription.",
    ],
    create: createAdapter((host) => (observer) => {
      const stop = follow(host, observer.next);

      observer.next(host.read());

      return () => {
        stop();

        if (host.listeners.size === 0) {
          later(() => follow(host, () => {}));
        }
      };
    }),
  },
  {
    mistake: "still delivers its first snapshot after the cleanup",
    lines: [
      "stays silent after cleanup: The adapter delivered a pending snapshot after cleanup.",
    ],
    create: createAdapter((host) => (observer) => {
      const stop = follow(host, observer.next);

      later(() => observer.next(host.read()));

      return stop;
    }),
  },
  {
    mistake: "forgets the listener that it adds after its first snapshot",
    lines: [
      "stays silent after cleanup: The adapter called its observer after cleanup.",
    ],
    create: createAdapter((host) => (observer) => {
      let isClosed = false;
      const stop = follow(host, () => {});

      later(() => {
        if (!isClosed) {
          observer.next(host.read());
          follow(host, observer.next);
        }
      });

      return () => {
        isClosed = true;
        stop();
      };
    }),
  },
  ...[BACKGROUND, FOREGROUND].map((told): Mistake => ({
    mistake: `tells ${told.phase} a moment later, also after the cleanup`,
    lines: [
      "stays silent after cleanup: The adapter called its observer after cleanup.",
    ],
    create: createAdapter((host) => (observer) => {
      let isClosed = false;

      const listener = (state: LifecycleState) => {
        if (!isClosed) {
          observer.next(state);

          return;
        }

        if (state === told) {
          later(() => observer.next(state));
        }
      };

      follow(host, listener);
      observer.next(host.read());

      return () => {
        isClosed = true;
      };
    }),
  })),
];

for (const { mistake, lines, create } of MISTAKES) {
  test(`an adapter fails that ${mistake}`, async () => {
    const run = testLifecycleAdapter(() => createHostHarness(create));

    for (const line of lines) {
      await expect(run).rejects.toThrow(`\n- ${line}`);
    }
  });
}

test("an adapter whose host does everything a moment later passes", async () => {
  const report = await testLifecycleAdapter(() =>
    createHostHarness(
      createAdapter((host) => (observer) => {
        let isClosed = false;

        let stop = () => {};

        const tell = (state: LifecycleState) =>
          later(() => {
            if (!isClosed) {
              observer.next(state);
            }
          });

        later(() => {
          if (!isClosed) {
            stop = follow(host, tell);
            observer.next(host.read());
          }
        });

        return () => {
          isClosed = true;
          stop();
        };
      }),
    ),
  );

  expect(report.passed).toHaveLength(8);
});

test("an adapter that hands the function of its observer straight to the host passes", async () => {
  const report = await testLifecycleAdapter(() =>
    createHostHarness(
      createAdapter((host) => (observer) => {
        const stop = follow(host, observer.next);

        observer.next(host.read());

        return stop;
      }),
    ),
  );

  expect(report.passed).toHaveLength(8);
});

test("an adapter that allows one observation at a time fails, and its host is left without a listener", async () => {
  const left: number[] = [];

  const run = testLifecycleAdapter(() =>
    createHostHarness(
      (host) => {
        const adapter = createHostAdapter(host);

        return {
          ...adapter,
          observe: (observer) => {
            if (host.listeners.size > 0) {
              throw new Error("The host is taken.");
            }

            return adapter.observe(observer);
          },
        };
      },
      ({ listeners }) => {
        left.push(listeners.size);
      },
    ),
  );

  await expect(run).rejects.toThrow(
    "\n- keeps observations independent: The host adapter threw while starting.\n- cleans up idempotently: The host is taken.",
  );
  expect(left).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
});
