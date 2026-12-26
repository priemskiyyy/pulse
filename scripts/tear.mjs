import { spawnSync } from "node:child_process";
import path from "node:path";
import { workspace } from "./packages.mjs";

// `PULSE_RUNS=5000 pnpm test:tear` plays more stories. Tear needs Bun.
const { PULSE_RUNS = "150" } = process.env;

// Tear finds the models by itself, and fails without one. They import `src/...`, which Bun resolves through the tsconfig of the package it runs in.
const { status } = spawnSync(
  path.join(workspace, "node_modules/.bin/tear"),
  ["test", "--runs", PULSE_RUNS],
  { cwd: path.join(workspace, "packages/pulse"), stdio: "inherit" },
);

process.exit(status ?? 1);
