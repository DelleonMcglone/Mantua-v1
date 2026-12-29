/**
 * What deleting an account does to every table that can point at a person.
 * `coverage.test.ts` fails when a table with such a column is missing here,
 * so a new table cannot be forgotten.
 */
export type Treatment =
  /** The person's rows are deleted. */
  | "delete"
  /** The rows stay, with what identifies or quotes the person removed. */
  | "strip"
  /** The rows stay as they are: a financial or integrity record. */
  | "keep"
  /** Never holds an end user's data. */
  | "not_personal";

export const COVERAGE: Readonly<Record<string, Treatment>> = {
  // Who the person is, and what they said, set or were sent.
  user_preferences: "delete",
  chat_sessions: "delete",
  chat_messages: "delete",
  push_subscriptions: "delete",
  push_deliveries: "delete",
  notifications: "delete",
  notification_preferences: "delete",
  legal_acceptances: "delete",
  age_attestation_events: "delete",
  eligibility_decisions: "delete",
  agent_policies: "delete",
  agent_social_profiles: "delete",
  hedge_strategies: "delete",
  paper_portfolios: "delete",
  paper_positions: "delete",
  paper_fills: "delete",
  activity: "delete",
  market_comments: "delete",
  monitor_alerts: "delete",
  monitor_alert_deliveries: "delete",
  event_alert_settings: "delete",
  waitlist: "delete",

  users: "strip",
  agent_wallets: "strip",
  support_tickets: "strip",
  mantua_audit_log: "strip",
  circle_executions: "strip",

  // Trades and money movements, tied to a wallet address and the anonymous
  // placeholder, never to a login.
  portfolio_transactions: "keep",
  market_positions: "keep",
  market_fills: "keep",
  combos: "keep",
  // Daily totals per wallet. Only the spending cap may write this ledger.
  daily_wallet_spend: "keep",
  // Circle's notices of agent transactions: wallet ids, addresses and amounts.
  webhook_events: "keep",
  // Append-only forecasting evidence: a random account id, no name or text.
  forecasts: "keep",
  // An institution's own custody records. A current member cannot start.
  institution_members: "keep",
  custody_destinations: "keep",
  custody_withdrawals: "keep",
  account_deletion_requests: "keep",

  // The operator's own simulated and ledger accounts, not a user's.
  paper_sim_accounts: "not_personal",
  paper_sim_orders: "not_personal",
  paper_sim_fills: "not_personal",
  ledger_events: "not_personal",
  reconciliation_runs: "not_personal",
  reconciliation_issues: "not_personal",
  portfolio_audit_log: "not_personal",
  pnl_records: "not_personal",
  trade_previews: "not_personal",
};
