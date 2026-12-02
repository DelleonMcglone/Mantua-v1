import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { plainProse } from "./plain-prose.ts";

void describe("plainProse", () => {
  void it("hides the stored check note", () => {
    const text =
      "Bottom line: pass.\n\n_Checked against this turn's data: 5 claims could not be verified — 79.5% (not in this turn's data); 2% (not in this turn's data)._";
    assert.equal(plainProse(text), "Bottom line: pass.");
  });
  void it("hides a note that is not last", () => {
    assert.equal(
      plainProse(
        "A.\n\n_Checked against this turn's data: 1 claim could not be verified — 79.5% (not in this turn's data)._\nB.",
      ),
      "A.\nB.",
    );
  });
  void it("turns clause dashes into commas", () => {
    assert.equal(
      plainProse("about 1.2 hours away — no further reports are coming"),
      "about 1.2 hours away, no further reports are coming",
    );
    assert.equal(plainProse("Dallas—the favorite—at home"), "Dallas, the favorite, at home");
    assert.equal(plainProse("one thing — and another – too"), "one thing, and another, too");
  });
  void it("drops a dash before punctuation or at a line start", () => {
    assert.equal(plainProse("the line moved —."), "the line moved.");
    assert.equal(plainProse("Intro\n— point"), "Intro\npoint");
  });
  void it("keeps ranges, minus signs and hyphens", () => {
    const text = "O/U near 48.5–49.5, a −8.2 point gap, 5-6 record, -1047 bps";
    assert.equal(plainProse(text), text);
  });
});
