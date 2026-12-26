import { attack } from "src/testing/attack";
import type { Attack } from "src/testing/types/Attack";
import type { AttackTools } from "src/testing/types/AttackTools";

/** How many stories there were, or what was wrong and the lines of the story. */
export const runAttack = <App>(plan: Attack<App>) =>
  attack(plan).then(
    ({ stories }) => `${stories} stories`,
    (error: unknown) =>
      error instanceof Error
        ? error.message
            .split("\n")
            .map((line) => line.trim())
            .filter((line) => line !== "")
        : "no error",
  );

export type Socket = { isOpen: boolean };

/** A socket may only be open while the app is in the foreground, and has to be then. */
export const attackSocket = (
  connect: (socket: Socket, tools: AttackTools) => void,
  more: { steps?: number } = {},
) =>
  runAttack({
    ...more,
    create: (tools) => {
      const socket: Socket = { isOpen: false };

      connect(socket, tools);

      return socket;
    },
    check: ({ app: { isOpen }, pulse }) => {
      const { phase } = pulse.state.get();

      if (isOpen !== (phase === "foreground")) {
        throw new Error(
          `The socket is ${isOpen ? "open" : "closed"} in ${phase}.`,
        );
      }
    },
  });

export type Inbox = {
  /** Loads the inbox. The number says how new it is. */
  load: () => Promise<number>;
  failures: unknown[];
  shown: number;
};

type Server = { asked: number; atOnce: number; mostAtOnce: number };

/** An inbox has to show the newest answer, and never asks twice at once. */
export const attackInbox = (
  connect: (inbox: Inbox, tools: AttackTools) => void,
  more: { steps?: number; mostAtOnce?: number } = {},
) => {
  const { mostAtOnce = 1, ...options } = more;

  return runAttack({
    ...options,
    create: (tools) => {
      const server: Server = { asked: 0, atOnce: 0, mostAtOnce: 0 };
      let newest = 0;

      const inbox: Inbox = {
        shown: 0,
        failures: [],
        load: async () => {
          server.asked += 1;
          server.atOnce += 1;
          server.mostAtOnce = Math.max(server.mostAtOnce, server.atOnce);

          const age = server.asked;

          try {
            await tools.answer();
            newest = Math.max(newest, age);

            return age;
          } finally {
            server.atOnce -= 1;
          }
        },
      };

      connect(inbox, tools);

      return { inbox, server, getNewest: () => newest };
    },
    check: ({ app: { inbox, server, getNewest } }) => {
      if (server.mostAtOnce > mostAtOnce) {
        throw new Error(
          `The inbox was asked ${server.mostAtOnce} times at once.`,
        );
      }

      if (inbox.shown !== getNewest()) {
        throw new Error(
          `The inbox shows ${inbox.shown}, and ${getNewest()} is newer.`,
        );
      }
    },
  });
};
