import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

// Every ts and tsx fence a reader could copy, in the documentation and the
// skills, compiles against the build. `intent maintainer validate` cannot do
// this for the skills: it compiles each package's `src` without the `src/*`
// paths, so every export it sees is `any`.
//
// - A fence preceded by `<!-- snippet: fragment -->` is an excerpt and is
//   skipped. The fence properties are Intent's: `no-check` skips a fence, and
//   `expect-error` or `expect-error=TS2339` requires it to fail with those
//   codes. A fence Intent misjudges because of that `any` keeps `no-check` and
//   is marked `<!-- snippet: check -->` on the line before, which checks it
//   here.
// - The documentation compiles as one program, with the names it uses without
//   declaring them in `snippets.ambient.d.ts`.
// - Each skill page compiles as a program of its own, because a skill is one
//   application: a fence whose first line is `// src/lifecycle.ts` is that
//   module for the page's other fences, the first time the page names it. The
//   modules a page imports without writing them are declared in
//   `scripts/snippets/src/`.
const workspace = fileURLToPath(new URL("..", import.meta.url));
const output = path.join(workspace, ".artifacts/snippets");
const FRAGMENT = "<!-- snippet: fragment -->";
const CHECK = "<!-- snippet: check -->";
const EXPECT_ERROR = /^expect-error(?:="?(TS\d+(?:,TS\d+)*)"?)?$/;
const MODULE_HEADER = /^\/\/ (src\/[\w/.-]+\.tsx?)$/;

const packageDirectories = readdirSync(path.join(workspace, "packages"))
  .map((name) => path.join(workspace, "packages", name))
  .filter((directory) => existsSync(path.join(directory, "package.json")));

// Every published entry, read from each package's own `exports`, so the built
// declarations stand in for a reader's installed package.
const entries = packageDirectories.flatMap((directory) => {
  const manifest = JSON.parse(
    readFileSync(path.join(directory, "package.json"), "utf8"),
  );

  return Object.entries(manifest.exports ?? {}).flatMap(([subpath, target]) => {
    if (typeof target?.types !== "string") {
      return [];
    }

    const name =
      subpath === "."
        ? manifest.name
        : `${manifest.name}/${subpath.slice("./".length)}`;

    return [[name, [path.join(directory, target.types)]]];
  });
});

const packagePaths = {
  ...Object.fromEntries(entries),
  "@tanstack/query-core": [
    path.join(workspace, "examples/shared/node_modules/@tanstack/query-core"),
  ],
};

const listPages = (directory) =>
  readdirSync(directory, { recursive: true })
    .filter((name) => name.endsWith(".md"))
    .map((name) => path.join(directory, name));

const docsPages = [
  path.join(workspace, "README.md"),
  ...packageDirectories.map((directory) => path.join(directory, "README.md")),
  ...listPages(path.join(workspace, "docs")),
];

const skillPages = packageDirectories.flatMap((directory) => {
  const skills = path.join(directory, "skills");

  return existsSync(skills) ? listPages(skills) : [];
});

const readFences = (page) => {
  const lines = readFileSync(page, "utf8").split("\n");

  return lines.flatMap((line, index) => {
    const fence = /^```(tsx?)(?:\s+(\S.*)?)?$/.exec(line);

    if (fence === null) {
      return [];
    }

    const properties = (fence[2] ?? "").split(/\s+/);

    const marker = lines
      .slice(0, index)
      .findLast((candidate) => candidate.trim() !== "")
      ?.trim();

    const expectError = properties
      .map((property) => EXPECT_ERROR.exec(property))
      .find((match) => match !== null);

    const end = lines.findIndex(
      (candidate, at) => at > index && candidate.startsWith("```"),
    );

    return [
      {
        file: path.relative(workspace, page),
        line: index + 1,
        extension: fence[1],
        skipped:
          marker === FRAGMENT ||
          (properties.includes("no-check") && marker !== CHECK),
        expectedErrors:
          expectError === undefined ? null : (expectError[1]?.split(",") ?? []),
        body: lines.slice(index + 1, end),
      },
    ];
  });
};

const slug = (file) => file.replaceAll(/[^a-z0-9]+/gi, "_");

// The written file opens with one line naming the fence, so a diagnostic on
// its line n (from 0) sits on line `fence.line + n` of the page.
const writeFence = (directory, name, fence) => {
  const target = path.join(directory, name);

  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(
    target,
    `// ${fence.file}:${fence.line}\n${fence.body.join("\n")}\nexport {};\n`,
  );

  return { ...fence, path: target };
};

rmSync(output, { recursive: true, force: true });

const docsFences = docsPages.flatMap(readFences);
const docsDirectory = path.join(output, "docs");

const docsProgram = {
  fences: docsFences,
  snippets: docsFences
    .filter((fence) => !fence.skipped)
    .map((fence) =>
      writeFence(
        docsDirectory,
        `${slug(fence.file)}__L${fence.line}.${fence.extension}`,
        fence,
      ),
    ),
  declarations: [path.join(workspace, "scripts/snippets.ambient.d.ts")],
  types: ["node"],
  paths: packagePaths,
};

const skillPrograms = skillPages.map((page) => {
  const fences = readFences(page);
  const directory = path.join(output, slug(path.relative(workspace, page)));
  const modules = new Set();

  const snippets = fences
    .filter((fence) => !fence.skipped)
    .map((fence) => {
      const module = MODULE_HEADER.exec(fence.body[0] ?? "")?.[1];

      if (module === undefined || modules.has(module)) {
        return writeFence(
          directory,
          `${slug(fence.file)}__L${fence.line}.${fence.extension}`,
          fence,
        );
      }

      modules.add(module);

      return writeFence(directory, module, fence);
    });

  return {
    fences,
    snippets,
    declarations: [path.join(workspace, "scripts/snippets.components.d.ts")],
    types: [],
    paths: {
      ...packagePaths,
      "src/*": [
        path.join(directory, "src/*"),
        path.join(workspace, "scripts/snippets/src/*"),
      ],
    },
  };
});

const { config } = ts.readConfigFile(
  path.join(workspace, "tsconfig.json"),
  ts.sys.readFile,
);

const { options } = ts.convertCompilerOptionsFromJson(
  {
    ...config.compilerOptions,
    noUnusedLocals: false,
    noUnusedParameters: false,
  },
  workspace,
);

// Every program reads the same libraries and package types: parse them once.
const host = ts.createCompilerHost(options);
const parse = host.getSourceFile;
const parsed = new Map();

host.getSourceFile = (fileName, ...rest) => {
  if (!parsed.has(fileName)) {
    parsed.set(fileName, parse.call(host, fileName, ...rest));
  }

  return parsed.get(fileName);
};

const message = (diagnostic) =>
  `TS${diagnostic.code}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`;

const compile = ({ snippets, declarations, types, paths }) => {
  const program = ts.createProgram({
    rootNames: [...snippets.map((snippet) => snippet.path), ...declarations],
    options: { ...options, types, paths },
    host,
  });

  const global = [
    ...program.getOptionsDiagnostics(),
    ...program.getGlobalDiagnostics(),
  ].map(message);

  return [
    ...global,
    ...snippets.flatMap((snippet) => {
      const sourceFile = program.getSourceFile(snippet.path);

      const diagnostics = [
        ...program.getSyntacticDiagnostics(sourceFile),
        ...program.getSemanticDiagnostics(sourceFile),
      ];

      if (snippet.expectedErrors === null) {
        return diagnostics.map((diagnostic) => {
          const { line } = sourceFile.getLineAndCharacterOfPosition(
            diagnostic.start ?? 0,
          );

          return `${snippet.file}:${snippet.line + line} ${message(diagnostic)}`;
        });
      }

      const codes = [
        ...new Set(diagnostics.map((diagnostic) => `TS${diagnostic.code}`)),
      ];

      if (
        codes.length > 0 &&
        snippet.expectedErrors.every((code) => codes.includes(code))
      ) {
        return [];
      }

      const expected = snippet.expectedErrors.join(", ") || "an error";
      const reported = codes.join(", ") || "none";

      return [
        `${snippet.file}:${snippet.line} expected ${expected}, but got ${reported}.`,
      ];
    }),
  ];
};

const programs = [docsProgram, ...skillPrograms];
const failures = programs.flatMap(compile);
const checked = programs.flatMap((program) => program.snippets).length;

const skipped = programs
  .flatMap((program) => program.fences)
  .filter((fence) => fence.skipped).length;

if (failures.length > 0) {
  console.error(failures.join("\n"));
  console.error(`\nSome of the ${checked} snippets do not compile as marked.`);
  process.exit(1);
}

const skillSnippets = skillPrograms.flatMap((program) => program.snippets);

console.log(
  `Compiled ${checked} snippets from ${docsPages.length + skillPages.length} pages, ${skillSnippets.length} of them from skills. ${skipped} skipped.`,
);
