import assert from "node:assert/strict";
import { test } from "node:test";

import { COVERAGE_QUERIES } from "./coverage-queries.ts";

const WRITE =
  /\b(insert|update|delete|truncate|drop|alter|create|grant|revoke|copy|vacuum|call|do)\b/i;

void test("every coverage query is one read-only SELECT", () => {
  for (const q of COVERAGE_QUERIES) {
    assert.match(q.sql.trimStart(), /^select\b/i, q.id);
    assert.ok(!q.sql.includes(";"), `${q.id}: more than one statement`);
    assert.ok(!WRITE.test(q.sql), `${q.id}: write keyword`);
    assert.ok(!/\bfor\s+(update|share)\b/i.test(q.sql), `${q.id}: row lock`);
  }
});

void test("section ids are unique and name their table", () => {
  const ids = COVERAGE_QUERIES.map((q) => q.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const q of COVERAGE_QUERIES) assert.ok(q.sql.includes(q.table), q.id);
});
