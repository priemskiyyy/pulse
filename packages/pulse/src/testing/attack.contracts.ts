import type { Attack, AttackTools } from "src/testing";
import { attack } from "src/testing";
import type { Pulse } from "src/utils/Pulse";
import { expectTypeOf } from "vitest";

type Inbox = { messages: string[] };

declare const inbox: Inbox;

// The app is what `create` answers, also when it takes its time.
export const known = attack({
  create: ({ pulse, answer }) => {
    expectTypeOf(pulse).toEqualTypeOf<Pulse>();
    expectTypeOf(answer).toEqualTypeOf<() => Promise<void>>();

    return inbox;
  },
  check: ({ app }) => expectTypeOf(app).toEqualTypeOf<Inbox>(),
});

export const late = attack({
  create: () => Promise.resolve(inbox),
  check: ({ app }) => expectTypeOf(app).toEqualTypeOf<Inbox>(),
});

expectTypeOf(attack<Inbox>).returns.resolves.toEqualTypeOf<{
  stories: number;
}>();

// @ts-expect-error An attack without a rule finds nothing.
export const ruleless = attack({ create: () => inbox });

export const worded = attack({
  create: () => inbox,
  check: () => {},
  // @ts-expect-error How long time goes by is a number of milliseconds.
  wait: "1 minute",
});

export const plan: Attack<Inbox> = {
  create: () => inbox,
  // @ts-expect-error The app has no such field.
  check: ({ app }) => app.unread,
};

// The part of the app that needs only an answer takes only that.
export const load = ({ answer }: Pick<AttackTools, "answer">) => answer();
