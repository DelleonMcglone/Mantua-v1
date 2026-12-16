import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { americanToImplied, deVig } from "./convert.ts";
import { deVigEvery, powerDeVig, shinDeVig } from "./devig-extra.ts";

const close = (a: number, b: number, eps = 1e-9): void => {
  assert.ok(Math.abs(a - b) < eps, `${String(a)} vs ${String(b)}`);
};
const two = [americanToImplied(-150) as number, americanToImplied(130) as number];
const three = [0.55, 0.3, 0.2]; // a soccer-style book, 5% margin

void describe("Shin and power de-vig (Track C3)", () => {
  void it("sum to one", () => {
    for (const xs of [two, three]) {
      close(
        (shinDeVig(xs)?.sides ?? []).reduce((a, b) => a + b, 0),
        1,
      );
      close(
        (powerDeVig(xs)?.sides ?? []).reduce((a, b) => a + b, 0),
        1,
      );
    }
  });

  void it("Shin equals additive with two sides", () => {
    const s = shinDeVig(two)?.sides ?? [];
    const a = deVig(two, "additive") ?? [];
    close(s[0], a[0]);
    close(s[1], a[1]);
  });

  void it("take more from the long shot than proportional does", () => {
    const prop = deVig(three, "proportional") ?? [];
    const shin = shinDeVig(three);
    const power = powerDeVig(three);
    assert.ok(shin && power);
    assert.ok(shin.sides[2] < prop[2] && shin.sides[0] > prop[0]);
    assert.ok(power.sides[2] < prop[2] && power.sides[0] > prop[0]);
    assert.ok(shin.z > 0 && shin.z < 0.1);
    assert.ok(power.k > 1);
  });

  void it("refuse what is not a book, and label every method", () => {
    assert.equal(shinDeVig([0.5]), null);
    assert.equal(powerDeVig([0.4, 0.4]), null);
    assert.deepEqual(shinDeVig([0.5, 0.5]), { sides: [0.5, 0.5], z: 0 });
    assert.deepEqual(
      deVigEvery(three).map((o) => [o.method, o.sides !== null]),
      [
        ["proportional", true],
        ["additive", true],
        ["shin", true],
        ["power", true],
      ],
    );
  });
});
