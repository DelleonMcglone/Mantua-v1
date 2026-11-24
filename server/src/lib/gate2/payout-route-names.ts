/**
 * Task 029 Stage 2 gate, check 4 extended — the names and operators the
 * payout-route check (`payout-route-check.ts`) reads. Pure.
 */

import ts from "typescript";

export const PAYOUT_FUNCTIONS = new Set([
  "outcomeProbs",
  "payoutProbability",
  "payoutExact",
  "payoutRegions",
  "consensusPayout",
]);
export const RAW_NAMES = new Set(["homeProb", "pHome"]);
export const CARRY = new Set([
  ts.SyntaxKind.QuestionQuestionToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.AmpersandAmpersandToken,
]);
export const EQUALITY = new Set([
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
]);
export const ORDER = new Set([
  ts.SyntaxKind.LessThanToken,
  ts.SyntaxKind.GreaterThanToken,
  ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanEqualsToken,
]);

export interface RouteViolation {
  line: number;
  text: string;
  why: string;
}

export const calleeName = (c: ts.CallExpression): string =>
  ts.isIdentifier(c.expression)
    ? c.expression.text
    : ts.isPropertyAccessExpression(c.expression)
      ? c.expression.name.text
      : "";
export const receiverName = (c: ts.CallExpression): string | null => {
  if (!ts.isPropertyAccessExpression(c.expression)) return null;
  const r = c.expression.expression;
  return ts.isIdentifier(r) ? r.text : ts.isPropertyAccessExpression(r) ? r.name.text : null;
};
