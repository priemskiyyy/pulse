import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import path from "node:path";
import { workspace } from "./packages.mjs";

// `PULSE_RUNS=5000 pnpm test:tear` plays more stories. Tear needs Bun.
const { PULSE_RUNS = "150" } = process.env;

const core = path.join(workspace, "packages/pulse");

const models = readdirSync(path.join(core, "src/laws"))
  .filter((file) => file.endsWith(".tear.ts"))
  .map((file) => `src/laws/${file}`);

if (models.length === 0) {
  console.error("There is no model to run.");
  process.exit(1);
}

// The models import `src/...`, which Bun resolves through the tsconfig of the package it runs in.
const { status } = spawnSync(
  path.join(workspace, "node_modules/.bin/tear"),
  ["test", ...models, "--runs", PULSE_RUNS],
  { cwd: core, stdio: "inherit" },
);

process.exit(status ?? 1);
