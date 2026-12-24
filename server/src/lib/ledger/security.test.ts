import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { scanText } from "../security/secret-scan.ts";
import { assertReadOnly, credentialFromEnv } from "./access.ts";
import { balancesAt, totalsByType } from "./balances.ts";
import { buy, ev, fee, HOUR, LIVE, PAPER, T0 } from "./ledger-fake.ts";
import { markKey, markPosition } from "./mark.ts";
import { held, positionsAt } from "./positions.ts";
import { renderPortfolio, type TypeReport } from "./render.ts";
import { vaultFrom } from "./vault.ts";

const END = T0 + 1_000 * HOUR;
// stand-ins for real credentials; if either reached an output, the tests below would find it
const DATA_KEY = Buffer.from("portfolio-data-key-0123456789abc").toString("base64");
const VENUE_KEY = "pk_live_FAKEFAKEFAKEFAKEFAKEFAKE0123456789";

function report(type: "paper" | "live"): TypeReport {
  const account = type === "paper" ? PAPER : LIVE;
  const over = { accountId: account.id, currency: account.currency };
  const events = [
    ev({ type: "deposit", amount: 1000, ...over }),
    buy("c1", 100, 0.5, over),
    fee("c1", "buy", -0.5, over),
  ];
  const balances = [balancesAt(account, events, END)];
  const positions = positionsAt(events, END).map((p) => ({
    ...p,
    accountType: type,
    currency: account.currency,
    gameId: "g1",
    teamKey: "nfl:BUF",
  }));
  const p = held(positions).at(0);
  assert.ok(p);
  const stale = markPosition({
    position: p,
    asOf: END,
    marketStatus: "open",
    stale: true,
    staleReasons: ["feed_not_confirmed"],
    quote: null,
    lastGood: { at: END - HOUR, mid: 0.6, proceeds: 58, filled: 100, fee: 0.6 },
    payout: null,
  });
  return {
    accountType: type,
    balances: {
      accountType: type,
      asOf: END,
      accounts: balances,
      totals: totalsByType(balances, type),
    },
    positions: { accountType: type, asOf: END, positions, byGame: [], info: new Map() },
    marks: new Map([[markKey(account.id, "c1"), stale]]),
    reconciliation: [],
  };
}

void describe("credentials never leak, and paper and live stay apart (Task 022)", () => {
  void it("the vault seals and opens, tags equal values equally, and never names its key", () => {
    const v = vaultFrom(DATA_KEY);
    const sealed = v.seal("0xAnonymizedAddress");
    assert.notEqual(sealed, v.seal("0xAnonymizedAddress"));
    assert.equal(v.open(sealed), "0xAnonymizedAddress");
    assert.equal(v.tag("rec-1"), v.tag("rec-1"));
    assert.notEqual(v.tag("rec-1"), v.tag("rec-2"));
    assert.ok(!sealed.includes("Anonymized") && !v.tag("rec-1").includes("rec-1"));
    for (const bad of [undefined, "", "c2hvcnQ=", DATA_KEY.slice(0, 20)]) {
      try {
        vaultFrom(bad);
        assert.fail("accepted a bad key");
      } catch (e) {
        assert.ok(
          e instanceof Error && /PORTFOLIO_DATA_KEY is missing or is not 32 bytes/.test(e.message),
        );
        assert.ok(!bad || !e.message.includes(bad));
      }
    }
    assert.throws(() => v.open(`${sealed.slice(0, -4)}AAAA`));
  });
  void it("no output or error carries a credential: the report, its data and every refusal are scanned", () => {
    const env = { PORTFOLIO_DATA_KEY: DATA_KEY, VENUE_API_KEY: VENUE_KEY };
    const types = [report("paper"), report("live")];
    const errors: string[] = [];
    for (const f of [
      () => {
        assertReadOnly(["read", "trade"]);
      },
      () => {
        assertReadOnly(null);
      },
      () => credentialFromEnv("MISSING", env),
      () => vaultFrom("bad"),
    ])
      try {
        f();
      } catch (e) {
        errors.push(e instanceof Error ? e.message : String(e));
      }
    assert.equal(errors.length, 4);
    const outputs = [
      renderPortfolio(END, types),
      JSON.stringify(types.map((t) => ({ ...t, marks: [...t.marks.values()] }))),
      ...errors,
    ].join("\n");
    for (const secret of [DATA_KEY, VENUE_KEY, credentialFromEnv("VENUE_API_KEY", env)])
      assert.ok(!outputs.includes(secret), "a credential reached an output");
    assert.deepEqual(scanText(outputs), []);
    // the scanner itself does find a key when one is present (the text is assembled here so that
    // this file holds no literal the repository's own secret scan would flag)
    assert.equal(scanText(["-----BEGIN", "PRIVATE KEY-----"].join(" ")).length, 1);
  });
  void it("the report keeps paper and live in separate, labelled sections and never shows a stale mark as current", () => {
    const md = renderPortfolio(END, [report("paper"), report("live")]);
    const [, paper = "", live = ""] = md.split(/^## /m);
    assert.ok(paper.startsWith("PAPER accounts") && live.startsWith("LIVE accounts"));
    assert.ok(paper.includes("paper-1") && !paper.includes("live-1"));
    assert.ok(live.includes("live-1") && !live.includes("paper-1"));
    assert.match(paper, /PAPER total in dollars: 949\.5\./);
    assert.match(live, /LIVE total in dollars: not shown, because a currency has no dollar rate\./);
    assert.match(live, /not converted: no rate/);
    assert.match(
      md,
      /STALE \(feed_not_confirmed, no order book at as_of\); last good exit value 57\.4 at 20\d\d-/,
    );
    assert.doesNotMatch(md, /\| 60 \| 57\.4 \|/);
  });
  void it("nothing in the ledger module can place, change or cancel an order, move money, or read a venue account", () => {
    const dir = new URL("./", import.meta.url);
    for (const f of readdirSync(dir).filter((x) => x.endsWith(".ts") && !x.endsWith(".test.ts"))) {
      const src = readFileSync(new URL(f, dir), "utf8");
      for (const banned of [
        "placeOrder",
        "createOrder",
        "cancelOrder",
        "postOrder",
        "signTypedData",
        "sendTransaction",
        "writeContract",
        "privateKeyToAccount",
        "mnemonicToAccount",
        "fetch(",
        "data-api.polymarket.com",
        "clob.polymarket.com",
        "console.log",
      ])
        assert.ok(!src.includes(banned), `${f} uses ${banned}`);
    }
  });
});
