import { spawnSync } from "node:child_process";
import { performance } from "node:perf_hooks";
import { workspace } from "./packages.mjs";

// What takes minutes and tries to break Pulse. `pnpm check` asks whether it is right, and this looks for what nobody thought of.
const ATTACKS = [
  {
    name: "orders",
    says: "every order of events, two longer than in `pnpm check`",
    script: "test:orders",
    env: { PULSE_DEPTH: "6" },
  },
  {
    name: "stories",
    says: "5,000 random stories of two Pulses on one page and one phone",
    script: "test:tear",
    env: { PULSE_RUNS: "5000" },
  },
  {
    name: "mistakes",
    says: "mistakes in the code that a test has to notice",
    script: "test:mutation",
    env: {},
  },
  {
    name: "ticket",
    says: "the ticket of the eval, solved right and in every wrong way",
    script: "test:evals",
    env: {},
  },
];

const list = () =>
  ATTACKS.map(({ name, says }) => `  ${name.padEnd(10)}${says}`).join("\n");

// `pnpm attack orders` runs only that one.
const [, , ...wanted] = process.argv;

const unknown = wanted.filter(
  (word) => !ATTACKS.some(({ name }) => name === word),
);

if (unknown.length > 0) {
  console.error(
    `There is no attack called ${unknown.join(", ")}. There are:\n\n${list()}`,
  );
  process.exit(1);
}

const chosen = ATTACKS.filter(
  ({ name }) => wanted.length === 0 || wanted.includes(name),
);

// The bindings are tested against the built core, and an old build would answer for new code.
const build = spawnSync("pnpm", ["--silent", "run", "build"], {
  cwd: workspace,
  encoding: "utf8",
});

if (build.status !== 0) {
  console.error(`The build failed.\n${build.stdout}${build.stderr}`);
  process.exit(1);
}

const failed = [];

// One after the other: each of them already uses every core.
for (const { name, says, script, env } of chosen) {
  const start = performance.now();

  console.log(`\n--- ${name}: ${says}\n`);

  const { status } = spawnSync("pnpm", ["--silent", "run", script], {
    cwd: workspace,
    // Your own PULSE_DEPTH or PULSE_RUNS wins.
    env: { ...env, ...process.env },
    stdio: "inherit",
  });

  const seconds = ((performance.now() - start) / 1000).toFixed(0);

  if (status === 0) {
    console.log(`\n--- ${name} held (${seconds}s)`);
  } else {
    console.log(`\n--- ${name} BROKE it (${seconds}s)`);
    failed.push(name);
  }
}

if (failed.length > 0) {
  console.error(
    `\n${failed.length} of ${chosen.length} attacks broke something: ${failed.join(", ")}. Again, alone: pnpm attack ${failed[0]}`,
  );
  process.exit(1);
}

console.log(
  `\nPulse held against ${chosen.length} of ${chosen.length} attacks.`,
);
