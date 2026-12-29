import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { is } from "drizzle-orm";
import { getTableConfig, PgTable } from "drizzle-orm/pg-core";
import * as schema from "../../db/schema/index.ts";
import { COVERAGE } from "./coverage.ts";

const PERSONAL =
  /_wallet_address$|^(user_id|privy_user_id|wallet_address|address|email|ip_address|user_agent|account_id|owner_id|requested_by|added_by)$/;

void describe("account deletion covers every table that can point at a person", () => {
  const tables = (Object.values(schema) as unknown[])
    .filter((t): t is PgTable => is(t, PgTable))
    .map((t) => getTableConfig(t));

  void it("says what happens to each one", () => {
    const missing = tables
      .filter((t) => t.columns.some((c) => PERSONAL.test(c.name)))
      .map((t) => t.name)
      .filter((name) => !(name in COVERAGE));
    assert.deepEqual(missing, []);
  });
  void it("covers every table that belongs to a user", () => {
    const missing = tables
      .filter((t) =>
        t.foreignKeys.some((f) => getTableConfig(f.reference().foreignTable).name === "users"),
      )
      .map((t) => t.name)
      .filter((name) => !(name in COVERAGE) || COVERAGE[name] === "not_personal");
    assert.deepEqual(missing, []);
  });
  void it("covers what hangs off a table it deletes from", () => {
    const missing = tables
      .filter((t) =>
        t.foreignKeys.some(
          (f) => COVERAGE[getTableConfig(f.reference().foreignTable).name] === "delete",
        ),
      )
      .map((t) => t.name)
      .filter((name) => !(name in COVERAGE));
    assert.deepEqual(missing, []);
  });
  void it("names only tables that exist", () => {
    const names = new Set(tables.map((t) => t.name));
    assert.deepEqual(
      Object.keys(COVERAGE).filter((n) => !names.has(n)),
      [],
    );
  });
});
