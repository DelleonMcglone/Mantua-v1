import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { canonicalJson, checkEvidenceHash, evidenceHash } from "./evidence-hash.ts";

void describe("evidence hashes (Track D3)", () => {
  void it("ignores key order and survives a jsonb round trip", () => {
    const a = { b: 1, a: { d: [1, { z: 1, y: 2 }], c: new Date("2026-12-13T21:00:00Z") } };
    const stored = JSON.parse(
      '{"a":{"c":"2026-12-13T21:00:00.000Z","d":[1,{"y":2,"z":1}]},"b":1}',
    ) as unknown;
    assert.equal(
      canonicalJson(a),
      '{"a":{"c":"2026-12-13T21:00:00.000Z","d":[1,{"y":2,"z":1}]},"b":1}',
    );
    assert.equal(evidenceHash(a), evidenceHash(stored));
    assert.match(evidenceHash(a), /^[0-9a-f]{64}$/);
    assert.notEqual(evidenceHash([1, 2]), evidenceHash([2, 1]));
  });

  void it("detects a changed bundle and tells old rows apart", () => {
    const payload = { homeScore: 24, awayScore: 17 };
    const h = evidenceHash(payload);
    assert.equal(
      checkEvidenceHash({ sourcePayload: { awayScore: 17, homeScore: 24 }, evidenceHash: h }),
      "match",
    );
    assert.equal(
      checkEvidenceHash({ sourcePayload: { homeScore: 27, awayScore: 17 }, evidenceHash: h }),
      "mismatch",
    );
    assert.equal(checkEvidenceHash({ sourcePayload: payload, evidenceHash: null }), "no_hash");
    assert.equal(evidenceHash(undefined), evidenceHash(null));
  });
});
