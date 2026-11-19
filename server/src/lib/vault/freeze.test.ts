import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { frozenVersion, hashFiles, importClosure } from "./freeze.ts";

const dir = mkdtempSync(join(tmpdir(), "freeze-"));
const put = (name: string, body: string) => {
  writeFileSync(join(dir, name), body);
};
put("a.ts", 'import { b } from "./b.ts";\nimport type { T } from "./t.ts";\nexport const a = b;\n');
put("b.ts", 'export { c as b } from "./c.ts";\n');
put("c.ts", "export const c = 1;\n");
put("t.ts", "export type T = number;\n");
put("d.ts", "export const d = 2;\n");
put("a.test.ts", 'import { a } from "./a.ts";\n');

void describe("frozen-version hashing (Task 007)", () => {
  void it("the import closure follows imports, re-exports and type imports, and nothing else", () => {
    assert.deepEqual(
      importClosure(join(dir, "a.ts")).map((p) => p.slice(dir.length + 1)),
      ["a.ts", "b.ts", "c.ts", "t.ts"],
    );
  });
  void it("the hash is deterministic, changes with any file in the closure, ignores files outside it", () => {
    const h1 = hashFiles(importClosure(join(dir, "a.ts")), dir);
    assert.equal(h1, hashFiles(importClosure(join(dir, "a.ts")), dir));
    assert.match(h1, /^[0-9a-f]{64}$/);
    put("d.ts", "export const d = 3;\n");
    assert.equal(hashFiles(importClosure(join(dir, "a.ts")), dir), h1);
    put("c.ts", "export const c = 2;\n");
    assert.notEqual(hashFiles(importClosure(join(dir, "a.ts")), dir), h1);
  });
  void it("a frozen version is the registry version plus 12 hex digits of the code hash", () => {
    assert.equal(frozenVersion("1.0.0", "0123456789abcdef0123"), "1.0.0+0123456789ab");
  });
});
