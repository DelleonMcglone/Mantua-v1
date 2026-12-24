import { sql, type SQL } from "drizzle-orm";

/**
 * Empties tables at the start of a database-backed test.
 *
 * Some of these tables refuse TRUNCATE (migrations 0040, 0086, 0088, 0090, 0091,
 * 0092, 0093), so a plain TRUNCATE fails on a fully migrated database. This
 * switches those guards off, empties the tables and switches the guards back on, all in one
 * statement: if any part fails nothing changes, and the guards are in force
 * again before the test body runs. It needs the table owner, which only a
 * disposable test database should give a test. Never call it from app code.
 */
export function testWipe(tables: readonly string[], opts: { cascade?: boolean } = {}): SQL {
  for (const t of tables) {
    if (!/^[a-z_][a-z0-9_]*$/.test(t)) throw new Error(`not a plain table name: ${t}`);
  }
  const list = tables.join(", ");
  const names = tables.map((t) => `'${t}'`).join(", ");
  const guards = `SELECT tgname, tgrelid::regclass AS tbl FROM pg_trigger
      WHERE NOT tgisinternal AND (tgtype & 32) <> 0 AND tgenabled <> 'D'
        AND tgrelid = ANY (ARRAY[${names}]::regclass[])`;
  return sql.raw(`DO $wipe$
DECLARE g record; found text[] := '{}';
BEGIN
  FOR g IN ${guards} LOOP
    EXECUTE format('ALTER TABLE %s DISABLE TRIGGER %I', g.tbl, g.tgname);
    found := found || format('ALTER TABLE %s ENABLE TRIGGER %I', g.tbl, g.tgname);
  END LOOP;
  TRUNCATE ${list}${opts.cascade ? " CASCADE" : ""};
  FOR i IN 1 .. coalesce(array_length(found, 1), 0) LOOP
    EXECUTE found[i];
  END LOOP;
END
$wipe$`);
}
