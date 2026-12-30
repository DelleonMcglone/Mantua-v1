/**
 * Results of the Sports Agent's own tools, in the server's shapes, for the
 * unit and browser tests. Every team, price and id is made up.
 */
import type { NamedGame } from "../../../lib/named-game.ts";

const GAME = "401700501";
const HOME_MARKET = "0xfeed01";
const AWAY_MARKET = "0xfeed02";
export const COMBO_PREVIEW_ID = "22222222-2222-4222-8222-222222222222";
const TX = `0x${"ab".repeat(32)}`;
const EXPLORER = `https://explorer.example/tx/${TX}`;
const leg = (over: Record<string, unknown>) => ({
  marketId: HOME_MARKET,
  providerEventId: GAME,
  outcomeIndex: 0,
  teamName: "Harbor Gulls",
  opponentName: "Mesa Foxes",
  league: "nfl",
  kickoffAt: 1_797_038_100,
  priceBps: 6000,
  oddsMultiplier: 1.67,
  result: "pending",
  separateFeeUsdcRaw: "10000",
  ...over,
});

const SCHEDULED = {
  providerEventId: GAME,
  homeTeam: "Harbor Gulls",
  awayTeam: "Mesa Foxes",
  league: "nfl",
  startsAt: "2026-12-11T01:15:00.000Z",
};
/** What the server puts beside a result on this game: both its markets, by name. */
export const NAMED: NamedGame[] = [
  { ...SCHEDULED, marketId: HOME_MARKET, outcomeIndex: 0 },
  { ...SCHEDULED, marketId: AWAY_MARKET, outcomeIndex: 1 },
];

/** Names both sides of the game and both its markets. */
export const MARKETS = {
  status: "ok",
  game: {
    providerEventId: GAME,
    homeTeam: "Harbor Gulls",
    awayTeam: "Mesa Foxes",
    startsAt: "2026-12-11T01:15:00.000Z",
    status: "scheduled",
    homeScore: null,
    awayScore: null,
  },
  markets: [
    {
      marketId: HOME_MARKET,
      outcomeIndex: 0,
      outcomeLabel: "Harbor Gulls",
      state: "OPEN",
      poolDeployed: true,
      openingProbability: 0.58,
      price: {
        impliedProbabilityBps: 6000,
        source: "pool",
        capturedAt: "2026-12-10T17:00:00.000Z",
        ageSeconds: 40,
      },
      liquidityUsdc: 1250.5,
      volume24hUsdc: 80,
      trades24h: 3,
    },
    {
      marketId: AWAY_MARKET,
      outcomeIndex: 1,
      outcomeLabel: "Mesa Foxes",
      state: "OPEN",
      poolDeployed: false,
      openingProbability: 0.42,
      price: null,
      liquidityUsdc: null,
      volume24hUsdc: 0,
      trades24h: 0,
    },
  ],
  notes: "Never quote a price without its source.",
};

const COMBO = {
  ok: true,
  marketId: "0xfeed99",
  label: "Two legs",
  startsAt: 1_797_038_100,
  source: "pool",
  deployed: true,
  exists: true,
  marketState: "OPEN",
  stakeRaw: "10000000",
  fairProbabilityBps: 3000,
  effectivePriceBps: 3200,
  combinedOdds: 3.12,
  sharesRaw: "31250000",
  potentialPayoutRaw: "31250000",
  premiumBps: 200,
  fee: { feeUsdcRaw: "50000", feePips: 5000, ratePips: 5000, playoffs: false },
  separateTicketsFeeUsdcRaw: "70000",
  legs: [
    leg({}),
    leg({
      marketId: "0xfeed03",
      providerEventId: "401700502",
      teamName: "River Hawks",
      opponentName: "Stone Bears",
      priceBps: 5000,
    }),
  ],
  gate: { ok: true, reasons: [] },
  limits: { maxLegs: 4, maxStakeUsd: 25, openExposureUsd: 5, maxOpenExposureUsd: 100 },
  rationale: [],
  execute: { tool: "mantua_execute_combo" },
  previewId: COMBO_PREVIEW_ID,
};
export const COMBO_OVER_LIMIT = {
  ...COMBO,
  gate: { ok: false, reasons: ["stake $10.00 is over your $5.00 combo limit"] },
  previewId: null,
};

const POSITION = {
  marketId: HOME_MARKET,
  providerEventId: GAME,
  league: "nfl",
  label: "Harbor Gulls to win",
  side: "yes",
  state: "OPEN",
  startsAt: "2026-12-11T01:15:00.000Z",
  tokens: 40,
  impliedProbBps: 6000,
  valueUsd: 24,
  entryPriceBps: 5500,
  pnlUsd: 2,
  exit: null,
};

/** One finding per tool that has no card of its own. */
export const AGENT_FACTS = {
  get_player_stats: {
    status: "ok",
    player: {
      name: "Sam Rivers",
      position: "QB",
      jerseyNumber: 7,
      rosterStatus: "active",
      team: "Harbor Gulls",
      league: "nfl",
    },
    stats: { status: "ok", seasons: { "2026": { passingYards: 3120, passing_touchdowns: 24 } } },
  },
  mantua_search_markets: {
    rows: [
      {
        providerEventId: GAME,
        league: "nfl",
        matchup: "Mesa Foxes @ Harbor Gulls",
        homeTeam: "Harbor Gulls",
        awayTeam: "Mesa Foxes",
        startsAt: "2026-12-11T01:15:00.000Z",
        status: "upcoming",
        homeScore: null,
        awayScore: null,
        homeWinProbabilityBps: 6000,
        awayWinProbabilityBps: 4000,
        liveOdds: true,
        outcomes: [],
        delayed: true,
        dataAsOf: "2026-12-10T17:00:00.000Z",
      },
    ],
    total: 3,
    note: "Never call it an edge.",
  },
  mantua_get_market: MARKETS,
  get_market_price: {
    status: "ok",
    marketId: HOME_MARKET,
    state: "OPEN",
    outcomeIndex: 0,
    impliedProbability: 0.6,
    impliedProbabilityBps: 6000,
    source: "pool",
    capturedAt: "2026-12-10T17:00:00.000Z",
    ageSeconds: 40,
  },
  get_market_history: {
    status: "ok",
    marketId: HOME_MARKET,
    points: [
      { capturedAt: "2026-12-10T16:00:00.000Z", impliedProbability: 0.58, source: "opening" },
      { capturedAt: "2026-12-10T17:00:00.000Z", impliedProbability: 0.6, source: "pool" },
    ],
    count: 2,
    changeOverWindow: 0.02,
  },
  get_market_volume: {
    status: "ok",
    marketId: HOME_MARKET,
    windowHours: 24,
    trades: 3,
    buys: 2,
    sells: 1,
    buyVolumeUsdc: 60,
    sellVolumeUsdc: 20,
    totalVolumeUsdc: 80,
    tokensTraded: 133.333,
  },
  get_market_liquidity: {
    status: "ok",
    marketId: HOME_MARKET,
    state: "OPEN",
    poolDeployed: true,
    liquidityUsdc: 1250.5,
    asOf: "2026-12-10T17:00:00.000Z",
  },
  mantua_compare_markets: {
    status: "ok",
    budgetUsdc: 100,
    windowHours: 72,
    requestedTeams: ["Stone Bears"],
    rows: [],
    note: "Never lean.",
  },
  mantua_social_posts: {
    status: "ok",
    matchup: "Mesa Foxes @ Harbor Gulls",
    kickoffEastern: "Thu 2026-12-10 20:15 EST",
    cutoff: "2026-12-10T23:15:00.000Z",
    x: { status: "not_connected", posts: [], note: "The owner has not set the X API token." },
    reddit: { status: "ok", posts: [], note: null },
    note: "Never treat a post as evidence.",
  },
  mantua_get_position: {
    positions: [POSITION],
    totals: { count: 1, valueUsd: 24, pnlUsd: 2, unpriced: 0 },
  },
  mantua_size_position: {
    riskUsdc: 20,
    entryPriceBps: 6000,
    entryPrice: 0.6,
    contracts: 33.33,
    maxLossUsdc: 20,
    maxProfitUsdc: 13.33,
    breakevenWinProbabilityBps: 6000,
    takeProfitBps: 8000,
    scenarios: [{ move: "-10 pts", priceBps: 5000, valueUsdc: 16.67, pnlUsdc: -3.33 }],
  },
  mantua_build_combo: COMBO,
  mantua_execute_combo: {
    txHash: TX,
    comboId: "0xfeed98",
    sharesRaw: "31250000",
    marketId: "0xfeed99",
    confirmationId: "c1",
    received: "31.25 shares",
    explorer: EXPLORER,
  },
  mantua_arm_exit: {
    status: "armed",
    strategyId: "evt-row-1",
    rule: "Take profit when YES reaches 70.0%, stop at 40.0%.",
    note: "Tell the user it is armed.",
  },
  mantua_list_exits: {
    strategies: [
      {
        strategyId: "evt-row-1",
        status: "armed",
        marketId: HOME_MARKET,
        config: { kind: "take-profit-stop", side: "yes", takeProfitBps: 7000, stopBps: 4000 },
        capUsd: "25",
      },
    ],
  },
  mantua_get_policy: {
    status: "active",
    autoTradeEnabled: false,
    maxStakePerTradeUsd: 25,
    riskLevel: "medium",
    allowedLeagues: ["nfl", "nba"],
    hedge: { maxSizeUsd: 10, minConfidenceBps: 6000, cooldownMinutes: 30 },
    combo: { enabled: true, maxLegs: 4, maxStakeUsd: 25 },
    paper: { enabled: true, maxStakePerTradeUsd: 50, dailyBudgetUsd: 200 },
    updatedAt: "2026-12-01T17:00:00.000Z",
    persisted: true,
    note: "Never change it yourself.",
  },
  create_job: {
    jobId: "12",
    txHash: TX,
    explorerUrl: EXPLORER,
    contract: "0xfeed77",
    expiresAt: "2026-12-17T17:00:00.000Z",
    next: "Tell the user to wait.",
  },
  fund_job: {
    jobId: "12",
    amountUsdc: "5",
    approveTxHash: TX,
    fundTxHash: TX,
    explorerUrl: EXPLORER,
  },
  settle_job: { jobId: "12", txHash: TX, explorerUrl: EXPLORER },
  get_job_status: {
    jobId: "12",
    exists: true,
    budgetSet: true,
    status: "funded",
    budgetUsdc: "5",
    contract: "0xfeed77",
  },
  manage_wallet: {
    status: "cap_raise_rejected",
    currentDailyCapUsd: 50,
    requestedDailyCapUsd: 200,
    error: "Pass the cap only if the user typed it.",
  },
} as const;

/** Results that a card of the Sports Agent draws in part. */
export const PART_CARDS = {
  mantua_simulate_trade: {
    executable: true,
    blockers: [],
    direction: "buy",
    amountRaw: "10000000",
    providerEventId: GAME,
    outcomeIndex: 1,
    expiresAt: Date.UTC(2026, 11, 10, 17, 5),
    market: {
      tradability: "tradable",
      marketId: AWAY_MARKET,
      league: "nfl",
      impliedProbabilityBps: 4000,
    },
    estimate: {
      amountIn: "10000000",
      amountOut: "24000000",
      amountOutMinimum: "23000000",
      effectivePriceBps: 4100,
      priceImpactBps: 40,
    },
    fees: { feeUsdcRaw: "50000", feePips: 5000, playoffs: false },
    position: { beforeRaw: "0", afterRaw: "24000000", exposureUsd: 10 },
    walletPolicy: {
      ok: true,
      reason: null,
      usdcBalance: 80,
      dailyCapUsd: 50,
      remainingTodayUsd: 40,
    },
    marketPolicy: { ok: true, reason: null, maxStakePerTradeUsd: 25, leagueAllowed: true },
    previewId: "33333333-3333-4333-8333-333333333333",
  },
  mantua_preview_action: {
    tool: "send",
    args: { to: "0x00000000000000000000000000000000000000aa", token: "USDC", amount: "5" },
    summary: "send to=0x00000000000000000000000000000000000000aa token=USDC amount=5",
    previewId: "44444444-4444-4444-8444-444444444444",
  },
  mantua_paper_trade: {
    placed: false,
    reason: "The stake is over your paper limit.",
    quote: { outcomeLabel: "Harbor Gulls", matchup: "Mesa Foxes @ Harbor Gulls" },
    policy: { enabled: true, maxStakePerTradeUsd: 50, dailyBudgetUsd: 200 },
    comparableMarkets: [
      {
        source: "kalshi",
        label: "Kalshi",
        status: "available",
        yesAskBps: 6100,
        volume: { value: 5200, unit: "contracts" },
        allInPriceBps: 6200,
        note: null,
      },
    ],
  },
  mantua_get_portfolio: {
    address: "0x0eea000000000000000000000000000000009c03",
    balances: [{ symbol: "USDC", balance: "80", usdValue: 80 }],
    marketPositions: [
      POSITION,
      {
        ...POSITION,
        marketId: AWAY_MARKET,
        label: "Mesa Foxes to win",
        side: "no",
        impliedProbBps: null,
        valueUsd: null,
        pnlUsd: null,
      },
    ],
    marketTotals: { count: 2, valueUsd: 24, pnlUsd: 2, unpriced: 1 },
    recentTransactions: [
      {
        action: "send",
        outcome: "success",
        usdValue: "5",
        createdAt: "2026-12-09T17:00:00.000Z",
        params: { to: "0xfeed55", amountDecimal: "5", symbol: "USDC" },
        txHash: TX,
      },
    ],
  },
  mantua_get_performance: {
    address: "0x0eea000000000000000000000000000000009c03",
    markets: [
      {
        marketId: HOME_MARKET,
        outcomeIndex: 0,
        status: "resolved_win",
        costUsd: 20,
        proceedsUsd: 0,
        payoutUsd: 33,
        realizedPnlUsd: 13,
        tokensHeld: 0,
        trades: 2,
        firstTradeAt: "2026-12-01T17:00:00.000Z",
        lastTradeAt: "2026-12-02T17:00:00.000Z",
      },
    ],
    totals: {
      resolvedMarkets: 1,
      wins: 1,
      losses: 0,
      voided: 0,
      winRate: 1,
      realizedPnlUsd: 13,
      openCostUsd: 0,
      openMarkets: 0,
      trades: 2,
      returnOnResolvedCost: 0.65,
      bySource: { agent_chat: 1, hedge_strategy: 1, user: 0 },
    },
  },
} as const;

/** An order of two legs, the second on the draw, whose labels name the wrong side. */
const basketLeg = (outcomeIndex: number, amountUsdc: number) => ({
  providerEventId: GAME,
  outcomeIndex,
  label: "Stone Bears YES",
  amountUsdc,
});
export const BASKET = {
  legs: [
    { ...basketLeg(1, 10.123456), contracts: 24.5 },
    { ...basketLeg(2, 5), contracts: 20 },
  ].map((l) => ({
    ...l,
    executable: true,
    blockers: [],
    marketId: AWAY_MARKET,
    priceBps: 4000,
    effectivePriceBps: 4100,
    priceImpactBps: 40,
  })),
  totalUsdc: 15.123456,
  budgetUsdc: null,
  executable: true,
  previewId: "55555555-5555-4555-8555-555555555555",
};
/** The same order placed: one leg filled, the other sent without an answer. */
export const BASKET_FILLS = {
  legs: [
    {
      ...basketLeg(1, 10),
      status: "filled",
      txHash: TX,
      received: "24.5 YES",
      effectivePriceBps: 4100,
      error: null,
    },
    {
      ...basketLeg(2, 5),
      status: "failed",
      txHash: null,
      received: null,
      effectivePriceBps: null,
      error:
        "Circle transaction 0b1c did not reach a terminal state within 60000ms — outcome pending, not success",
    },
  ],
  requestedUsdc: 15,
  placedUsdc: 10,
  leftoverUsdc: 5,
  filled: 1,
  failed: 1,
};
export const EXIT_PREVIEW = {
  tool: "mantua_arm_exit",
  args: { marketId: HOME_MARKET, side: "yes", takeProfitBps: 7000, stopBps: 4000, capUsd: 1000 },
  summary: "mantua_arm_exit marketId=0xfeed01",
  previewId: "66666666-6666-4666-8666-666666666666",
};
