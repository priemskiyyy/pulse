import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const workspace = fileURLToPath(new URL("..", import.meta.url));

export const packages = readdirSync(path.join(workspace, "packages")).flatMap(
  (name) => {
    const directory = path.join("packages", name);
    const file = path.join(workspace, directory, "package.json");

    if (!existsSync(file)) {
      return [];
    }

    return [{ directory, manifest: JSON.parse(readFileSync(file, "utf8")) }];
  },
);
