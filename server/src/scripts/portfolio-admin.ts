/**
 * Task 022 — the owner's actions on the portfolio ledger, run by hand.
 *
 *   npm run portfolio:admin -w @mantua/server -- action=create-account type=paper id=paper-1 venue=polymarket currency=USD label="Paper"
 *   npm run portfolio:admin -w @mantua/server -- action=create-account type=live id=live-1 venue=polymarket currency=pUSD label="Main"
 *   npm run portfolio:admin -w @mantua/server -- action=adjust account=paper-1 amount=-12.5 note="venue correction, ticket 4411"
 *
 * A live account's public address is read from the environment
 * (`PORTFOLIO_ACCOUNT_ADDRESS`), never from the command line, and is
 * sealed before it is stored. A private key or a seed phrase is refused.
 * An adjustment needs a note. Nothing here places an order or moves money.
 */

import { db } from "../db/client.ts";
import { errorText } from "../lib/error-text.ts";
import { credentialFromEnv } from "../lib/ledger/access.ts";
import { accountsOf, appendEvents, createAccount } from "../lib/ledger/store.ts";
import type { Account } from "../lib/ledger/types.ts";
import { vaultFromEnv } from "../lib/ledger/vault.ts";

const arg = (k: string): string | undefined =>
  process.argv.find((a) => a.startsWith(`${k}=`))?.slice(k.length + 1);
const need = (k: string): string => {
  const v = arg(k);
  if (!v) throw new Error(`${k}= is required`);
  return v;
};

async function main(): Promise<void> {
  const vault = vaultFromEnv();
  const action = need("action");
  if (action === "create-account") {
    const type = need("type");
    if (type !== "paper" && type !== "live") throw new Error("type must be paper or live");
    const account: Account = {
      id: need("id"),
      type: type,
      venue: need("venue"),
      currency: need("currency"),
      label: need("label"),
    };
    await createAccount(
      db,
      vault,
      account,
      type === "live" ? credentialFromEnv("PORTFOLIO_ACCOUNT_ADDRESS") : null,
    );
    console.log(JSON.stringify({ created: account.id, type }));
    return;
  }
  if (action === "adjust") {
    const id = need("account");
    const all = [...(await accountsOf(db, "paper")), ...(await accountsOf(db, "live"))];
    const account = all.find((a) => a.id === id);
    if (!account) throw new Error(`unknown account ${id}`);
    const r = await appendEvents(db, vault, [
      {
        accountId: account.id,
        venue: account.venue,
        type: "adjustment",
        contractId: null,
        side: null,
        quantity: null,
        price: null,
        amount: Number(need("amount")),
        currency: account.currency,
        venueTime: Date.now(),
        source: "manual",
        venueRecordId: null,
        reverses: null,
        estimated: false,
        note: need("note"),
        links: null,
      },
    ]);
    console.log(JSON.stringify({ adjusted: account.id, event: r.appended.at(0) }));
    return;
  }
  throw new Error("action must be create-account or adjust");
}

main()
  .then(() => process.exit(0))
  .catch((e: unknown) => {
    console.error(errorText(e));
    process.exit(1);
  });
