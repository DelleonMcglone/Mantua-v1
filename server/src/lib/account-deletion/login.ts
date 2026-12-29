/** The login half of an account, held by Privy. */
import { NotFoundError } from "@privy-io/node";
import { getPrivyClient } from "../privy.ts";

export interface LinkedAccount {
  type: string;
  address?: unknown;
  email?: unknown;
  connector_type?: unknown;
  chain_type?: unknown;
}

export interface LoginApi {
  /** Null when Privy no longer has the login. */
  accounts: (privyUserId: string) => Promise<LinkedAccount[] | null>;
  /** Deleting a login that is already gone is a success. */
  remove: (privyUserId: string) => Promise<void>;
}

export const privyLogin: LoginApi = {
  accounts: async (id) => {
    try {
      return (await getPrivyClient().users()._get(id)).linked_accounts;
    } catch (err) {
      if (err instanceof NotFoundError) return null;
      throw err;
    }
  },
  remove: async (id) => {
    try {
      await getPrivyClient().users().delete(id);
    } catch (err) {
      if (!(err instanceof NotFoundError)) throw err;
    }
  },
};

const isAddress = (v: unknown): v is string =>
  typeof v === "string" && /^0x[0-9a-fA-F]{40}$/.test(v);

/** Every wallet on the login, and those only the login can open. */
export function walletsOf(accounts: readonly LinkedAccount[]): { all: string[]; own: string[] } {
  const wallets = accounts.filter(
    (a): a is LinkedAccount & { address: string } =>
      (a.type === "wallet" || a.type === "smart_wallet") && isAddress(a.address),
  );
  const lower = (list: typeof wallets) => [...new Set(list.map((a) => a.address.toLowerCase()))];
  return {
    all: lower(wallets),
    own: lower(wallets.filter((a) => a.type === "smart_wallet" || a.connector_type === "embedded")),
  };
}

export function emailsOf(accounts: readonly LinkedAccount[]): string[] {
  const found = accounts.flatMap((a) => [a.type === "email" ? a.address : undefined, a.email]);
  return [
    ...new Set(
      found
        .filter((e): e is string => typeof e === "string" && e.includes("@"))
        .map((e) => e.toLowerCase()),
    ),
  ];
}
