/**
 * What a source file loads and names, read with the TypeScript parser. Used
 * by tests only (typescript is a development dependency).
 *
 * `import-graph.ts` finds imports with a pattern, which misses the less usual
 * forms: no space after `import`, a comment inside the statement, a
 * side-effect import, a template as the specifier. The parser reads them all.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import ts from "typescript";

export interface Load {
  /** Null: a computed name, which cannot be read here. */
  readonly spec: string | null;
  /** The names taken; "*" for all of them, "default" for the default, none for a side effect. */
  readonly names: readonly string[];
  /** `import type` or `export type`: erased, so it loads nothing at run time. */
  readonly typeOnly: boolean;
}

export interface ParsedCode {
  readonly loads: readonly Load[];
  /** Every name used as itself: not a property after a dot, nor a key in an object or a type. */
  readonly names: ReadonlySet<string>;
  /**
   * Every member name, with the code it stands in. For `x.fetch` and
   * `x["fetch"]` that is the expression around it, so a use that calls it
   * (`x.fetch("u")`) or passes it on (`f = x.fetch`) reads differently from one
   * that only compares it. For a key, quoted or not, it is the whole entry:
   * `fetch: f`, `"fetch": f`.
   */
  readonly members: readonly { readonly name: string; readonly in: string }[];
  /** The code with its comments removed; strings are kept, whatever they hold. */
  readonly code: string;
}

/** The name of a member, which refers to nothing by itself. */
function isMemberName(n: ts.Identifier | ts.StringLiteralLike): boolean {
  const p = n.parent;
  if (ts.isPropertyAccessExpression(p)) return p.name === n;
  if (ts.isQualifiedName(p)) return p.right === n;
  return (
    (ts.isPropertyAssignment(p) ||
      ts.isPropertySignature(p) ||
      ts.isPropertyDeclaration(p) ||
      ts.isMethodDeclaration(p) ||
      ts.isMethodSignature(p) ||
      ts.isGetAccessorDeclaration(p) ||
      ts.isSetAccessorDeclaration(p)) &&
    p.name === n
  );
}

/** A key written as text: `{ "fetch": f }`, `{ ["fetch"]: f }`, `const { "fetch": f } = x`. */
function isQuotedKey(n: ts.StringLiteralLike): boolean {
  const p = n.parent;
  return (
    ts.isComputedPropertyName(p) ||
    isMemberName(n) ||
    (ts.isBindingElement(p) && p.propertyName === n)
  );
}

const textOf = (n: ts.Node | undefined): string | null =>
  n && ts.isStringLiteralLike(n) ? n.text : null;

/** @param text a TypeScript source */
export function parseCode(text: string): ParsedCode {
  const file = ts.createSourceFile("x.ts", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const loads: Load[] = [];
  const names = new Set<string>();
  const members: { name: string; in: string }[] = [];
  let code = "";
  const visit = (n: ts.Node): void => {
    if (ts.isImportDeclaration(n)) {
      const c = n.importClause;
      const b = c?.namedBindings;
      const taken = [
        ...(c?.name ? ["default"] : []),
        ...(b === undefined
          ? []
          : ts.isNamespaceImport(b)
            ? ["*"]
            : b.elements.filter((e) => !e.isTypeOnly).map((e) => (e.propertyName ?? e.name).text)),
      ];
      const typeOnly = c?.phaseModifier === ts.SyntaxKind.TypeKeyword;
      loads.push({ spec: textOf(n.moduleSpecifier), names: taken, typeOnly });
    } else if (ts.isExportDeclaration(n) && n.moduleSpecifier) {
      const c = n.exportClause;
      const taken =
        c && ts.isNamedExports(c)
          ? c.elements.filter((e) => !e.isTypeOnly).map((e) => (e.propertyName ?? e.name).text)
          : ["*"];
      loads.push({ spec: textOf(n.moduleSpecifier), names: taken, typeOnly: n.isTypeOnly });
    } else if (ts.isImportEqualsDeclaration(n) && ts.isExternalModuleReference(n.moduleReference))
      loads.push({
        spec: textOf(n.moduleReference.expression),
        names: ["*"],
        typeOnly: n.isTypeOnly,
      });
    else if (ts.isCallExpression(n) && n.expression.kind === ts.SyntaxKind.ImportKeyword)
      loads.push({ spec: textOf(n.arguments.at(0)), names: ["*"], typeOnly: false });
    if (ts.isIdentifier(n)) {
      if (isMemberName(n)) {
        const p = n.parent;
        members.push({
          name: n.text,
          in: (ts.isPropertyAccessExpression(p) ? p.parent : p).getText(file),
        });
      } else names.add(n.text);
    }
    if (ts.isElementAccessExpression(n)) {
      const name = textOf(n.argumentExpression);
      if (name !== null) members.push({ name, in: n.parent.getText(file) });
    }
    if (ts.isStringLiteralLike(n) && isQuotedKey(n))
      members.push({ name: n.text, in: n.parent.getText(file) });
    const parts = n.getChildren(file).filter((x) => !ts.isJSDoc(x));
    if (parts.length === 0) {
      // A token: whatever stands before it is space or comments.
      if (n.getStart(file) > n.getFullStart()) code += " ";
      code += n.getText(file);
    }
    for (const x of parts) visit(x);
  };
  visit(file);
  return { loads, names, members, code };
}

/** The absolute paths of the relative modules a file loads at run time. */
const loadedBy = (file: string): string[] =>
  parseCode(readFileSync(file, "utf8")).loads.flatMap(({ spec, typeOnly }) => {
    if (typeOnly || !spec?.startsWith(".")) return [];
    const p = resolve(dirname(file), spec);
    const found = [p, `${p}.ts`, `${p}/index.ts`].find((x) => x.endsWith(".ts") && existsSync(x));
    return found ? [found] : [];
  });

/**
 * As `reachable` in `import-graph.ts`, with the imports read by the parser.
 * @param entries absolute paths to start from
 * @param stopAt modules whose imports are not followed (they are still reached)
 * @returns every module reachable from the entries, each with one path that reaches it
 */
export function parsedReach(
  entries: readonly string[],
  stopAt: (file: string) => boolean = () => false,
): Map<string, string[]> {
  const seen = new Map<string, string[]>(entries.map((e) => [e, [e]]));
  const queue = [...entries];
  for (let f = queue.shift(); f !== undefined; f = queue.shift()) {
    if (stopAt(f)) continue;
    for (const g of loadedBy(f)) {
      if (seen.has(g)) continue;
      seen.set(g, [...(seen.get(f) ?? []), g]);
      queue.push(g);
    }
  }
  return seen;
}
