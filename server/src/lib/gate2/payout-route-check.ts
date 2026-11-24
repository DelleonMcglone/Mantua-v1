/**
 * Task 029 Stage 2 gate, check 4 extended (fixes F4-1..F4-3) — no raw
 * win probability reaches a comparison with a price in the modules that
 * value positions against venue prices.
 *
 * A raw value is the consensus's `homeProb`, anything named `pHome`, and
 * any local declared from one. It may only be:
 *   - passed to a payout function (Task 013's `outcomeProbs` /
 *     `payoutProbability`, or `payoutRegions`, `consensusPayout`), whose
 *     result is clean;
 *   - compared for equality, or against a number literal (a range check);
 *   - carried under the name `pHome` (an object field, a map's `set`),
 *     through `Number(…)`, `??`, `||`, `&&` and `? :`.
 * Anything else — arithmetic (`1 − p` included: the side is the payout
 * function's job), an ordering against a non-literal, another call, or a
 * field under another name — is a violation. Read-only: it parses source.
 */

import ts from "typescript";
import {
  CARRY,
  calleeName,
  EQUALITY,
  ORDER,
  PAYOUT_FUNCTIONS,
  RAW_NAMES,
  receiverName,
  type RouteViolation,
} from "./payout-route-names.ts";

export { PAYOUT_FUNCTIONS, type RouteViolation } from "./payout-route-names.ts";

/**
 * @param source a module's source text
 * @param file its name, for messages
 * @returns every place a raw P(home) meets anything but a payout function
 */
export function payoutRouteViolations(source: string, file = "module.ts"): RouteViolation[] {
  const sf = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  /** Locals declared from a raw value: name → the scopes they are visible in. */
  const locals = new Map<string, ts.Node[]>();
  const scopeOf = (n: ts.Node): ts.Node => {
    let p = n.parent;
    while (!ts.isBlock(p) && !ts.isSourceFile(p) && !ts.isFunctionLike(p)) p = p.parent;
    return p;
  };
  const isLocal = (id: ts.Identifier): boolean =>
    (locals.get(id.text) ?? []).some((s) => {
      for (let p: ts.Node = id; !ts.isSourceFile(p); p = p.parent) if (p === s) return true;
      return ts.isSourceFile(s);
    });
  const raw = (e: ts.Expression): boolean => {
    if (ts.isIdentifier(e)) return RAW_NAMES.has(e.text) || isLocal(e);
    if (ts.isPropertyAccessExpression(e)) return RAW_NAMES.has(e.name.text);
    if (ts.isElementAccessExpression(e)) return raw(e.expression);
    if (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) || ts.isNonNullExpression(e))
      return raw(e.expression);
    if (ts.isConditionalExpression(e)) return raw(e.whenTrue) || raw(e.whenFalse);
    if (ts.isBinaryExpression(e))
      return CARRY.has(e.operatorToken.kind) && (raw(e.left) || raw(e.right));
    if (ts.isCallExpression(e)) {
      const name = calleeName(e);
      if (PAYOUT_FUNCTIONS.has(name)) return false;
      if (name === "Number") return e.arguments.some(raw);
      return (
        name === "get" &&
        ts.isPropertyAccessExpression(e.expression) &&
        raw(e.expression.expression)
      );
    }
    return false;
  };
  // the locals declared from a raw value, to a fixed point (a local from a local)
  for (let changed = true; changed; ) {
    changed = false;
    const visit = (n: ts.Node) => {
      if (
        ts.isVariableDeclaration(n) &&
        ts.isIdentifier(n.name) &&
        n.initializer &&
        raw(n.initializer)
      ) {
        const s = scopeOf(n);
        const at = locals.get(n.name.text) ?? [];
        if (!at.includes(s)) {
          locals.set(n.name.text, [...at, s]);
          changed = true;
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  const out: RouteViolation[] = [];
  const flag = (n: ts.Node, why: string) => {
    const line = sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1;
    out.push({ line, text: n.getText(sf).replace(/\s+/g, " ").slice(0, 120), why });
  };
  const literal = (e: ts.Expression) => ts.isNumericLiteral(e) || ts.isPrefixUnaryExpression(e);
  const visit = (n: ts.Node) => {
    if (ts.isBinaryExpression(n)) {
      const k = n.operatorToken.kind;
      const [l, r] = [raw(n.left), raw(n.right)];
      if ((l || r) && !CARRY.has(k) && !EQUALITY.has(k)) {
        const literalOrder = ORDER.has(k) && ((l && literal(n.right)) || (r && literal(n.left)));
        if (!literalOrder) flag(n, "raw P(home) in arithmetic or ordered against a non-literal");
      }
    } else if (ts.isCallExpression(n)) {
      const name = calleeName(n);
      const plumbing =
        PAYOUT_FUNCTIONS.has(name) ||
        name === "Number" ||
        name === "get" ||
        (name === "set" && RAW_NAMES.has(receiverName(n) ?? ""));
      if (!plumbing && n.arguments.some(raw)) flag(n, `raw P(home) passed to ${name || "a call"}`);
    } else if (ts.isPropertyAssignment(n) || ts.isShorthandPropertyAssignment(n)) {
      const key = n.name.getText(sf);
      const value = ts.isPropertyAssignment(n) ? n.initializer : n.name;
      if (!RAW_NAMES.has(key) && raw(value)) flag(n, `raw P(home) stored as "${key}"`);
    } else if (ts.isReturnStatement(n) && n.expression && raw(n.expression)) {
      flag(n, "raw P(home) returned");
    } else if (ts.isArrowFunction(n) && !ts.isBlock(n.body) && raw(n.body)) {
      flag(n, "raw P(home) returned");
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}
