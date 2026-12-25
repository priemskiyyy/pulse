import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ESLint } from "eslint";
import { workspace } from "./packages.mjs";

// Canon is a private package, so its rules come from a checkout of the owner: ASSAY_CANON=~/canon pnpm lint:canon

const checkout = process.env.ASSAY_CANON;

if (checkout === undefined) {
  console.error(
    "Set ASSAY_CANON to a built checkout of priemskiyyy/canon, for example ASSAY_CANON=~/canon pnpm lint:canon",
  );
  process.exit(1);
}

const entry = path.join(checkout, "packages/eslint-config/dist/configs.js");

if (!existsSync(entry)) {
  console.error(`${entry} does not exist. Build Canon first: pnpm build`);
  process.exit(1);
}

const { base, formatting, library, node, typeChecked, typescript } =
  await import(pathToFileURL(entry).href);

const sources = ["packages/**/src/**/*.{ts,tsx}"];

const eslint = new ESLint({
  cwd: workspace,
  fix: process.argv.includes("--fix"),
  overrideConfigFile: true,
  overrideConfig: [
    {
      ignores: [
        "**/dist/**",
        "**/node_modules/**",
        "**/.svelte-kit/**",
        ".artifacts/**",
        "docs/.vitepress/**",
        "scripts/snippets.*.d.ts",
        // Wrong on purpose.
        "**/*.contracts.{ts,tsx}",
      ],
    },
    ...base,
    ...typescript(),
    ...typeChecked({ tsconfigRootDir: workspace, files: sources }),
    ...library({
      files: sources,
      entryPoints: [
        "packages/*/src/index.ts",
        "packages/pulse/src/{browser,react-native,testing}.ts",
      ],
    }),
    ...node({ files: ["{scripts,evals}/**/*.mjs", "*.config.js"] }),
    formatting,
    {
      // They print what they found.
      files: ["{scripts,evals}/**/*.mjs"],
      rules: { "no-console": "off" },
    },
    {
      // It would write the name of the package, @priemskiyyy, as `priemskiy{3}`.
      files: ["scripts/measure-size.mjs"],
      rules: { "regexp/prefer-quantifier": "off" },
    },
    {
      // A host calls back while it is being read, and an old one answers what its types rule out.
      files: ["packages/pulse/src/adapters/**/*.ts"],
      rules: { "@typescript-eslint/no-unnecessary-condition": "off" },
    },
    {
      // Older Hermes engines have no Object.hasOwn, and --fix would write it.
      files: ["packages/pulse/src/adapters/react-native/**/*.ts"],
      rules: { "prefer-object-has-own": "off" },
    },
    {
      files: ["**/*.test.{ts,tsx}", "**/*.fixture.ts"],
      rules: {
        // Vitest types its matchers as any, and an untyped value of a host comes from JSON.parse.
        "@typescript-eslint/no-unsafe-assignment": "off",
        // A host that answers later is played by one that answers at once.
        "@typescript-eslint/require-await": "off",
        // They sort a list that they have just made, and a fixture keeps one that the tests look at.
        "canon/no-array-mutation": "off",
      },
    },
    {
      // `persisted` is the name of it in a PageTransitionEvent.
      files: ["packages/pulse/src/adapters/browser/*.{test,fixture}.ts"],
      rules: {
        "canon/no-boolean-parameters": "off",
        "@typescript-eslint/naming-convention": "off",
      },
    },
    {
      // A function that asserts takes what it asserts, like `assert` of Node.
      files: ["packages/pulse/src/testing/testLifecycleAdapter.ts"],
      rules: { "canon/no-boolean-parameters": "off" },
    },
    {
      // A listener of an app can be async and can throw anything, so these two do it.
      files: ["packages/pulse/src/utils/{containment,delivery}.test.ts"],
      rules: {
        "@typescript-eslint/only-throw-error": "off",
        "@typescript-eslint/no-misused-promises": "off",
        "@typescript-eslint/await-thenable": "off",
      },
    },
    {
      // That creating one subscribes to nothing is what it tests.
      files: ["packages/pulse/src/adapters/react-native/reactNative.test.ts"],
      rules: { "no-new": "off" },
    },
    {
      // Without a written answer the packed types show `import("vue").ComputedRef<import("@priemskiyyy/pulse").Pulse>`.
      files: [
        "packages/{react,solid,svelte,vue}/src/**/{usePulse,useLifecycle}*.ts",
      ],
      ignores: ["**/*.test.ts"],
      rules: { "canon/no-unnecessary-type-annotations": "off" },
    },
    {
      // Only svelte-check knows the type of a component.
      files: ["packages/svelte/src/**/*.test.ts"],
      rules: { "@typescript-eslint/no-unsafe-argument": "off" },
    },
  ],
});

const results = await eslint.lintFiles(["."]);

await ESLint.outputFixes(results);

const { format } = await eslint.loadFormatter("stylish");
const output = await format(results);

if (output !== "") {
  console.log(output);
}

if (
  results.some(
    ({ errorCount, warningCount }) => errorCount > 0 || warningCount > 0,
  )
) {
  process.exit(1);
}

console.log(`${results.length} files follow Canon.`);
