/**
 * Task 027 — the owner's paper-trading actions, run by hand. Paper
 * orders are the owner's: no agent places one.
 *
 *   npm run paper:admin -w @mantua/server -- action=create-account id=paper-a strategy="Value dogs" capital=10000
 *   npm run paper:admin -w @mantua/server -- action=reset account=paper-a new=paper-a2 note="restart after v2 rules"
 *   npm run paper:admin -w @mantua/server -- action=place account=paper-a contract=<token id> side=buy kind=limit qty=100 limit=0.45 tif=GTC
 *   npm run paper:admin -w @mantua/server -- action=place account=paper-a contract=<token id> side=buy kind=market qty=50 tif=IOC call=812 thesis=77
 *   npm run paper:admin -w @mantua/server -- action=cancel order=42
 *
 * Every action is on live paper accounts. Orders are filled only by the
 * paper engine against stored books; nothing here can reach a venue's
 * trading endpoints, and no money moves.
 */

import { db } from "../db/client.ts";
import { errorText } from "../lib/error-text.ts";
import { vaultFromEnv } from "../lib/ledger/vault.ts";
import { micro } from "../lib/pnl/dec.ts";
import { createPaperAccount, resetPaperAccount } from "../lib/paper-trading/accounts.ts";
import { placeOrder } from "../lib/paper-trading/place.ts";
import { requestCancel } from "../lib/paper-trading/store.ts";
import type { OrderKind, TimeInForce } from "../lib/paper-trading/types.ts";

const arg = (k: string): string | undefined =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1);
const need = (k: string): string => {
  const v = arg(k);
  if (!v) throw new Error(`${k}= is required`);
  return v;
};
const links = (): { callId?: number; thesisId?: number } | null => {
  const [call, thesis] = [arg("call"), arg("thesis")];
  if (!call && !thesis) return null;
  return {
    ...(call ? { callId: Number(call) } : {}),
    ...(thesis ? { thesisId: Number(thesis) } : {}),
  };
};

async function main(): Promise<void> {
  const action = need("action");
  const now = Date.now();
  if (action === "create-account" || action === "reset") {
    const vault = vaultFromEnv();
    const a =
      action === "create-account"
        ? await createPaperAccount(db, vault, {
            id: need("id"),
            mode: "live_paper",
            strategy: need("strategy"),
            capital: micro(need("capital")),
            venue: arg("venue") ?? "polymarket",
            at: now,
          })
        : await resetPaperAccount(db, vault, need("account"), {
            newId: need("new"),
            at: now,
            note: need("note"),
            ...(arg("capital") ? { capital: micro(need("capital")) } : {}),
          });
    console.log(JSON.stringify({ action, account: a.id, label: a.label }));
    return;
  }
  if (action === "place") {
    const side = need("side");
    if (side !== "buy" && side !== "sell") throw new Error("side must be buy or sell");
    const r = await placeOrder(
      db,
      {
        accountId: need("account"),
        contractId: need("contract"),
        side,
        kind: need("kind") as OrderKind,
        quantity: micro(need("qty")),
        limitPrice: arg("limit") ? micro(need("limit")) : null,
        tif: need("tif") as TimeInForce,
        expiresAt: arg("expires") ? Date.parse(need("expires")) : null,
        links: links(),
        // the confirmed Task 028 preview the order comes from (the preview API confirms and places it)
        previewId: arg("preview") ?? null,
      },
      now,
      "live_paper",
    );
    console.log(JSON.stringify(r));
    return;
  }
  if (action === "cancel") {
    await requestCancel(db, need("order"), now, "cancelled by the owner");
    console.log(
      JSON.stringify({ cancelRequested: need("order"), at: new Date(now).toISOString() }),
    );
    return;
  }
  throw new Error("action must be create-account, reset, place or cancel");
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
