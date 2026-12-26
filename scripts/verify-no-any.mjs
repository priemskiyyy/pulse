import path from "node:path";
import ts from "typescript";
import { packages, workspace } from "./packages.mjs";

// ESLint sees only the written keyword. This fails on every name, written type and answer of a function that TypeScript inferred as `any`.

const findings = [];
let count = 0;

// How many type arguments of these are ours. The rest is up to Vue: its WatchSource is a Ref<T, any>, and a component without props takes a Record<string, any>.
const OWN_ARGUMENTS = { Ref: 1, DefineSetupFnComponent: 0 };

const isForeign = (symbol) =>
  symbol?.declarations?.[0]
    ?.getSourceFile()
    .fileName.includes("/node_modules/") ?? false;

const takeOwn = (symbol, parts) => parts.slice(0, OWN_ARGUMENTS[symbol.name]);

// Vitest types its matchers, such as `expect.any(Number)`, as any.
const isMatcher = (node) =>
  node.initializer?.getText().startsWith("expect.") ?? false;

const isName = (node) =>
  (ts.isParameter(node) ||
    ts.isVariableDeclaration(node) ||
    ts.isPropertyDeclaration(node) ||
    ts.isPropertySignature(node) ||
    ts.isPropertyAssignment(node) ||
    ts.isShorthandPropertyAssignment(node) ||
    ts.isBindingElement(node)) &&
  ts.isIdentifier(node.name) &&
  !isMatcher(node);

// The parts of a template and of a heritage clause are type nodes too, but no types of their own.
const isWrittenType = (node) =>
  ts.isTypeNode(node) &&
  !ts.isExpressionWithTypeArguments(node) &&
  !ts.isTemplateLiteralTypeSpan(node);

for (const { directory } of packages) {
  const root = path.join(workspace, directory);

  const { config } = ts.readConfigFile(
    path.join(root, "tsconfig.json"),
    ts.sys.readFile,
  );

  const { fileNames, options } = ts.parseJsonConfigFileContent(
    config,
    ts.sys,
    root,
  );

  const program = ts.createProgram({ rootNames: fileNames, options });
  const checker = program.getTypeChecker();

  const holdsAny = (type, seen = new Set()) => {
    if (type.flags & ts.TypeFlags.Any) {
      return true;
    }

    if (seen.has(type)) {
      return false;
    }

    seen.add(type);

    // What is inside `ReactNode` is up to React.
    if (isForeign(type.aliasSymbol)) {
      return takeOwn(type.aliasSymbol, type.aliasTypeArguments ?? []).some(
        (part) => holdsAny(part, seen),
      );
    }

    const isReference = type.objectFlags & ts.ObjectFlags.Reference;
    const typeArguments = isReference ? checker.getTypeArguments(type) : [];

    return [
      ...(type.isUnionOrIntersection() ? type.types : []),
      ...(type.aliasTypeArguments ?? []),
      ...(isForeign(type.symbol)
        ? takeOwn(type.symbol, typeArguments)
        : typeArguments),
    ].some((part) => holdsAny(part, seen));
  };

  const getAnswers = (node) => {
    const signature = checker.getSignatureFromDeclaration(node);

    if (signature === undefined) {
      return [];
    }

    return [checker.getReturnTypeOfSignature(signature)];
  };

  const getTypes = (node) => {
    if (isName(node)) {
      return [checker.getTypeAtLocation(node)];
    }

    if (ts.isFunctionLike(node)) {
      return getAnswers(node);
    }

    if (isWrittenType(node)) {
      return [checker.getTypeFromTypeNode(node)];
    }

    return [];
  };

  for (const source of program.getSourceFiles()) {
    const isOwn = source.fileName.startsWith(path.join(root, "src"));

    // A contract is wrong on purpose.
    if (!isOwn || /\.contracts\.tsx?$/.test(source.fileName)) {
      continue;
    }

    // Only svelte-check reads a component. Here, whatever a test gets out of one is any.
    if (/\.test\.ts$/.test(source.fileName) && /\.svelte"/.test(source.text)) {
      continue;
    }

    const visit = (node) => {
      const types = getTypes(node);

      if (types.length > 0) {
        count += 1;
      }

      if (types.some((type) => holdsAny(type))) {
        const { line } = source.getLineAndCharacterOfPosition(
          node.getStart(source),
        );

        findings.push(
          `${path.relative(workspace, source.fileName)}:${line + 1}: any in "${node.getText(source).split("\n")[0]}"`,
        );
      }

      ts.forEachChild(node, visit);
    };

    visit(source);
  }
}

if (findings.length > 0) {
  console.error(findings.join("\n"));
  process.exit(1);
}

console.log(`None of ${count} names, types and answers is any.`);
