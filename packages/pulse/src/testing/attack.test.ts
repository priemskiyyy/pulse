import { attack } from "src/testing/attack";
import {
  attackInbox,
  attackSocket,
  runAttack,
} from "src/testing/attack.fixture";
import type { Inbox } from "src/testing/attack.fixture";
import { describeError } from "src/testing/describeError";
import type { Pulse } from "src/utils/Pulse";
import { expect, test, vi } from "vitest";

const ignore = () => {};

test("a socket that follows the state is never wrong", async () => {
  const answer = await attackSocket((socket, { pulse }) => {
    const follow = () => {
      socket.isOpen = pulse.state.get().phase === "foreground";
    };

    pulse.state.subscribe(follow);
    follow();
  });

  expect(answer).toMatch(/^\d+ stories$/);
});

test("a socket that only hears events is closed in an app that is open already", async () => {
  const answer = await attackSocket((socket, { pulse }) => {
    pulse.on("foreground", () => {
      socket.isOpen = true;
    });
    pulse.on("background", () => {
      socket.isOpen = false;
    });
  });

  expect(answer).toEqual([
    "The socket is closed in foreground.",
    "1. Pulse starts, and the host says foreground, available",
    "2. your app is created",
  ]);
});

test("a socket that reads once and then only hears events misses what comes out of unknown", async () => {
  const answer = await attackSocket((socket, { pulse }) => {
    pulse.on("foreground", () => {
      socket.isOpen = true;
    });
    pulse.on("background", () => {
      socket.isOpen = false;
    });
    socket.isOpen = pulse.state.get().phase === "foreground";
  });

  expect(answer).toEqual([
    "The socket is closed in foreground.",
    "1. your app is created",
    "2. Pulse starts, and the host says foreground, available",
  ]);
});

test("a socket that also hears the first state still misses a host that loses track", async () => {
  const answer = await attackSocket((socket, { pulse }) => {
    const stop = pulse.state.subscribe(() => {
      socket.isOpen = pulse.state.get().phase === "foreground";
      stop();
    });

    pulse.on("foreground", () => {
      socket.isOpen = true;
    });
    pulse.on("background", () => {
      socket.isOpen = false;
    });
    socket.isOpen = pulse.state.get().phase === "foreground";
  });

  expect(answer).toEqual([
    "The socket is open in unknown.",
    "1. your app is created",
    "2. Pulse starts, and the host says foreground, available",
    "3. the host says unknown, unknown",
  ]);
});

test("a socket that needs the interaction closes under a notification", async () => {
  const answer = await attackSocket((socket, { pulse }) => {
    const follow = () => {
      socket.isOpen = pulse.state.get().interaction === "available";
    };

    pulse.state.subscribe(follow);
    follow();
  });

  expect(answer).toEqual([
    "The socket is closed in foreground.",
    "1. Pulse starts, and the host says foreground, available",
    "2. your app is created",
    "3. the host says foreground, unavailable",
  ]);
});

const createSafeRefresh = (inbox: Inbox) => {
  let isLoading = false;

  return () => {
    if (isLoading) {
      return;
    }

    isLoading = true;
    inbox
      .load()
      .then((age) => {
        inbox.shown = age;
      })
      .catch((error: unknown) => inbox.failures.push(error))
      .finally(() => {
        isLoading = false;
      });
  };
};

test("an inbox that loads one at a time and lets a failure go is never wrong", async () => {
  const answer = await attackInbox((inbox, { pulse }) => {
    pulse.on("foreground", createSafeRefresh(inbox));
  });

  expect(answer).toMatch(/^\d+ stories$/);
});

test("an inbox that loads on each return asks twice at once", async () => {
  const answer = await attackInbox((inbox, { pulse }) => {
    pulse.on("foreground", () => {
      inbox.load().then((age) => {
        inbox.shown = age;
      }, ignore);
    });
  });

  expect(answer).toEqual([
    "The inbox was asked 2 times at once.",
    "1. Pulse starts, and the host says background, unavailable",
    "2. your app is created",
    "3. the host says foreground, available",
    "4. the host says background, unavailable",
    "5. the host says foreground, available",
    "6. in the end, the last 2 answers arrive",
  ]);
});

test("an old answer that comes last covers the new one", async () => {
  const answer = await attackInbox(
    (inbox, { pulse }) => {
      pulse.on("foreground", () => {
        inbox.load().then((age) => {
          inbox.shown = age;
        }, ignore);
      });
    },
    { mostAtOnce: 2 },
  );

  expect(answer).toEqual([
    "The inbox shows 1, and 2 is newer.",
    "1. Pulse starts, and the host says background, unavailable",
    "2. your app is created",
    "3. the host says foreground, available",
    "4. the host says background, unavailable",
    "5. the host says foreground, available",
    "6. the newest of 2 answers arrives",
    "7. in the end, the last answer arrives",
  ]);
});

test("an inbox that is loading for ever after one failure", async () => {
  const answer = await runAttack({
    create: ({ pulse, answer: respond }) => {
      const app = { isLoading: false };

      pulse.on("foreground", () => {
        app.isLoading = true;
        respond().then(() => {
          app.isLoading = false;
        }, ignore);
      });

      return app;
    },
    check: ({ app }) => {
      expect(app.isLoading, "loading in the end").toBe(false);
    },
  });

  expect(answer).toEqual([
    expect.stringContaining("loading in the end"),
    "1. Pulse starts, and the host says background, unavailable",
    "2. your app is created",
    "3. the host says foreground, available",
    "4. the answer fails",
  ]);
});

test("a listener that throws is found, although Pulse goes on", async () => {
  const answer = await runAttack({
    create: ({ pulse }) => {
      const away: string[] = [];

      pulse.on("foreground", ({ observedAway }) => {
        if (observedAway === null) {
          throw new TypeError("There is no time.");
        }

        away.push(observedAway.toFixed(0));
      });
    },
    check: ignore,
  });

  expect(answer).toEqual([
    "A listener of your app threw: There is no time.",
    "1. Pulse starts, and the host says background, unavailable",
    "2. your app is created",
    "3. the host says foreground, available",
  ]);
});

test("an age from the clock of the device breaks when it is set back", async () => {
  const answer = await runAttack({
    wait: 30_000,
    create: ({ clock }) => {
      const loadedAt = clock.now();

      return { getAge: () => clock.now() - loadedAt };
    },
    check: ({ app: { getAge } }) => {
      if (getAge() < 0) {
        throw new Error("The data comes from the future.");
      }
    },
  });

  expect(answer).toEqual([
    "The data comes from the future.",
    "1. Pulse starts, and the host says foreground, available",
    "2. your app is created",
    "3. the clock is set back by 30000 ms",
  ]);
});

test("a threshold is crossed only when the time of the app goes by", async () => {
  const seen = new Set<number | null>();

  await attack({
    steps: 3,
    wait: 30_000,
    create: ({ pulse }) => {
      pulse.on("foreground", ({ observedAway }) => seen.add(observedAway));
    },
    check: ignore,
  });

  expect(seen).toEqual(new Set([null, 0, 30_000]));
});

test("an app that asks again and again is stopped", async () => {
  const answer = await runAttack({
    create: ({ answer: respond }) => {
      const ask = (): Promise<void> => respond().then(ask, ignore);

      ask().catch(ignore);
    },
    check: ignore,
  });

  expect(answer).toEqual([
    "Your app still asks after 100 rounds of answers. Something asks again as soon as it is answered.",
    "1. Pulse starts, and the host says foreground, available",
    "2. your app is created",
    "3. in the end, the last answer arrives",
  ]);
});

test("an app that cannot be created says so with its story", async () => {
  const answer = await runAttack({
    create: () => Promise.reject(new Error("no storage")),
    check: ignore,
  });

  expect(answer).toEqual([
    "no storage",
    "1. Pulse starts, and the host says foreground, available",
    "2. your app is created",
  ]);
});

test("an app that loads before it is there is attacked while it loads", async () => {
  const phases = new Set<string>();

  const { stories } = await attack({
    steps: 2,
    create: async ({ pulse, answer: respond }) => {
      const before = pulse.state.get().phase;

      await respond().catch(ignore);
      phases.add(`${before}, then ${pulse.state.get().phase}`);

      return "ready";
    },
    check: ({ app }) => {
      expect(app).toBe("ready");
    },
  });

  expect(stories).toBeGreaterThan(345);
  expect(phases).toContain("foreground, then background");
  expect(phases).toContain("unknown, then foreground");
});

test("an app that cannot live without its first answer is found", async () => {
  const answer = await runAttack({
    create: async ({ answer: respond }) => {
      await respond();
    },
    check: ignore,
  });

  expect(answer).toEqual([
    "The attack let this request fail.",
    "1. Pulse starts, and the host says foreground, available",
    "2. your app is created",
    "3. the answer fails",
  ]);
});

test("an app that takes its time to be created is waited for", async () => {
  const { stories } = await attack({
    steps: 0,
    create: () =>
      new Promise((resolve) => {
        setTimeout(() => resolve("ready"), 5);
      }),
    check: ({ app }) => {
      expect(app).toBe("ready");
    },
  });

  expect(stories).toBe(5);
});

test("an app with a Pulse of its own is attacked through the adapter", async () => {
  const phases = new Set<string>();

  await attack({
    steps: 1,
    create: ({ adapter }) =>
      adapter.observe({
        next: ({ phase }) => phases.add(phase),
        error: ignore,
      }),
    check: ({ app: close }) => close(),
  });

  expect(phases).toEqual(new Set(["foreground", "background", "unknown"]));
});

test("every story has an app and a Pulse of its own, and lets it go", async () => {
  const pulses = new Set<Pulse>();

  const { stories } = await attack({
    steps: 1,
    create: ({ pulse }) => {
      pulses.add(pulse);

      return pulse;
    },
    check: ({ app, pulse }) => {
      expect(app).toBe(pulse);
    },
  });

  expect(pulses.size).toBe(stories);

  for (const pulse of pulses) {
    expect(() => pulse.start()).toThrow("This Pulse was disposed.");
  }
});

test("a request that fails says which story made it fail", async () => {
  const reasons = new Set<string>();

  await attack({
    steps: 2,
    create: ({ pulse, answer }) => {
      pulse.on("background", () => {
        answer().catch((error: unknown) => reasons.add(describeError(error)));
      });
    },
    check: ignore,
  });

  expect([...reasons][0]).toBe(
    [
      "The attack let this request fail.",
      "",
      "  1. Pulse starts, and the host says foreground, available",
      "  2. your app is created",
      "  3. the host says background, unavailable",
      "  4. the answer fails",
    ].join("\n"),
  );
  expect(reasons.size).toBe(2);
});

test("a check that answers false has found something, and any other answer has not", async () => {
  const answers = await Promise.all(
    [false, Promise.resolve(false), true, 0, "", null, undefined].map(
      (answer) => runAttack({ steps: 0, create: ignore, check: () => answer }),
    ),
  );

  const found = [
    "`check` answered false.",
    "1. Pulse starts, and the host says foreground, available",
    "2. your app is created",
  ];

  expect(answers).toEqual([
    found,
    found,
    ...Array.from({ length: 5 }, () => "5 stories"),
  ]);
});

test("a request that the check makes is answered at once", async () => {
  const { stories } = await attack({
    steps: 1,
    create: ({ answer }) => ({ refresh: () => answer().then(() => "new") }),
    check: async ({ app: { refresh } }) => (await refresh()) === "new",
  });

  expect(stories).toBe(45);
});

test("the cause of the failure is what the check threw", async () => {
  const failure = new Error("wrong");

  await expect(
    attack({
      create: ignore,
      check: () => {
        throw failure;
      },
    }),
  ).rejects.toHaveProperty("cause", failure);
});

test("a second step comes after each first one, and time never goes by twice in a row", async () => {
  // Five beginnings, then 6 other states or 2 times, and after a time only the 6 states.
  const { stories } = await attack({ steps: 2, create: ignore, check: ignore });

  expect(stories).toBe(5 + 5 * 8 + 5 * (6 * 8 + 2 * 6));
});

test.each([
  { steps: -1 },
  { steps: 1.5 },
  { steps: Number.NaN },
  { steps: Number.POSITIVE_INFINITY },
  { wait: 0 },
  { wait: -1 },
  { wait: Number.NaN },
  { wait: Number.POSITIVE_INFINITY },
])("a plan that would attack nothing is refused: %o", async (numbers) => {
  await expect(
    attack({ ...numbers, create: ignore, check: ignore }),
  ).rejects.toThrow(RangeError);
});

test("without steps there are only the five beginnings", async () => {
  const beginnings: string[] = [];

  const answer = await attack({
    steps: 0,
    create: ({ pulse }) => pulse.state.get().phase,
    check: ({ app, pulse }) => {
      beginnings.push(`${app}, then ${pulse.state.get().phase}`);
    },
  });

  expect(answer).toEqual({ stories: 5 });
  expect(beginnings).toEqual([
    "foreground, then foreground",
    "background, then background",
    "unknown, then foreground",
    "unknown, then background",
    "unknown, then unknown",
  ]);
});

test("an app that waits for timers settles as the test says", async () => {
  vi.useFakeTimers();

  try {
    const { stories } = await attack({
      steps: 1,
      settle: () => vi.advanceTimersByTimeAsync(10),
      create: ({ pulse }) => {
        const app = { phase: "unknown" };

        const follow = () => {
          setTimeout(() => {
            app.phase = pulse.state.get().phase;
          }, 10);
        };

        pulse.state.subscribe(follow);
        follow();

        return app;
      },
      check: ({ app, pulse }) => {
        expect(app.phase).toBe(pulse.state.get().phase);
      },
    });

    expect(stories).toBeGreaterThan(5);
  } finally {
    vi.useRealTimers();
  }
});
