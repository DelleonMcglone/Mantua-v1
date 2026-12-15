import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { db } from "../db/client.ts";
import { ARC_CHAIN_ID } from "../lib/chains.ts";
import { logAudit } from "../lib/audit.ts";
import { logger } from "../lib/logger.ts";
import { getRequestContext } from "../lib/request-context.ts";
import { resolveUserId } from "../lib/sports/strategy-store.ts";
import { readWalletBalances } from "../lib/user-portfolio.ts";
import { quotePaperTrade, type PaperQuote, type PaperQuoteArgs } from "../lib/paper/paper-quote.ts";
import {
  PaperTradeError,
  createPortfolio,
  getActivePortfolio,
  placePaperTrade,
  productionQuoteDeps,
  readOpenPaperPosition,
  readPaperPortfolio,
  type PaperPortfolioView,
  type PlacePaperTradeInput,
} from "../lib/paper/paper-store.ts";
import type { PaperMarketSource } from "../db/schema/paper.ts";
import { requireAuth } from "../middleware/auth.ts";
import { walletRateLimiter, writeRateLimiter } from "../middleware/rate-limit.ts";

/**
 * Task 109 (D-145) — paper trading for the signed-in user.
 *
 *   GET  /api/paper/portfolio   the active paper portfolio (null when none),
 *                               positions marked, recent fills, analytics
 *   POST /api/paper/portfolio   create it — or reset it — from a fresh
 *                               wallet snapshot (deliberate, audited)
 *   POST /api/paper/quote       price a paper trade; writes nothing
 *   POST /api/paper/trade       quote again and record the fill; creates
 *                               the portfolio on the first trade
 *
 * Nothing here signs, spends or reserves anything: no wallet call beyond
 * READING the USDC balance for the snapshot, no cap ledger, no chain. A
 * paper fill never becomes a real trade — the client's "Trade for real"
 * opens the real ticket with a fresh quote and its own Confirm.
 */

const tradeArgsSchema = z.object({
  providerEventId: z.string().regex(/^\d{1,32}$/),
  // 2 is the Draw of a soccer game (D-183); the quote refuses it elsewhere.
  outcomeIndex: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  direction: z.enum(["buy", "sell"]).default("buy"),
  /** Human units: USDC for buys, contracts for sells. SEC-019: at most 6
   *  decimal places (the token precision), so a sub-unit amount cannot
   *  round to zero or carry float noise into the paper ledger. */
  amount: z.coerce
    .number()
    .positive()
    .max(1_000_000)
    .refine(hasAtMostSixDecimals, "amount has more than 6 decimal places"),
});

/** SEC-019 — true when `n` is a whole number of micro-units (6 dp). */
export function hasAtMostSixDecimals(n: number): boolean {
  const micro = n * 1e6;
  // 1e-3 micro-units absorbs float noise (about 1e-4 at a million dollars)
  // while a real seventh decimal (at least 0.1 micro-units) still fails.
  return Math.abs(micro - Math.round(micro)) < 1e-3 && Math.round(micro) >= 1;
}

const tradeBodySchema = tradeArgsSchema.extend({
  thesis: z.string().trim().max(2000).optional(),
});

export interface PaperRouteDeps {
  resolveUserId: (privyUserId: string) => Promise<string | null>;
  /** The wallet's USDC in human units, null when unreadable. */
  walletUsdc: (walletAddress: string) => Promise<number | null>;
  quote: (args: PaperQuoteArgs) => Promise<PaperQuote>;
  getActive: (userId: string) => Promise<{ id: string } | null>;
  create: (
    userId: string,
    snapshot: { walletUsdc: number | null; walletAddress: string | null },
  ) => Promise<{ id: string }>;
  place: (input: PlacePaperTradeInput) => ReturnType<typeof placePaperTrade>;
  read: (userId: string) => Promise<PaperPortfolioView | null>;
  openPosition: (
    userId: string,
    providerEventId: string,
    outcomeIndex: 0 | 1 | 2,
  ) => Promise<{
    contracts: number;
    costUsdc: number;
    /** Whose price the open position is priced from, when known. */
    referenceSource?: PaperMarketSource;
  } | null>;
  audit: typeof logAudit;
}

async function productionWalletUsdc(walletAddress: string): Promise<number | null> {
  try {
    const balances = await readWalletBalances(walletAddress, ARC_CHAIN_ID);
    const usdc = balances.find((b) => b.symbol === "USDC");
    return usdc ? Number(usdc.balanceRaw) / 10 ** usdc.decimals : null;
  } catch (err) {
    logger.warn({ err, walletAddress }, "paper: wallet snapshot read failed; using the floor");
    return null;
  }
}

export function productionPaperDeps(): PaperRouteDeps {
  const quoteDeps = productionQuoteDeps(db);
  return {
    resolveUserId: (privyUserId) => resolveUserId(db, privyUserId),
    walletUsdc: productionWalletUsdc,
    quote: (args) => quotePaperTrade(quoteDeps, args),
    getActive: (userId) => getActivePortfolio(db, userId),
    create: (userId, snapshot) => createPortfolio(db, userId, snapshot),
    place: (input) => placePaperTrade(db, input),
    read: (userId) => readPaperPortfolio(db, userId),
    openPosition: (userId, id, side) => readOpenPaperPosition(db, userId, id, side),
    audit: logAudit,
  };
}

function unauthenticated(res: Response): void {
  res.status(401).json({ error: "Authentication required.", code: "UNAUTHENTICATED" });
}

export function createPaperRouter(deps: PaperRouteDeps): Router {
  const router = Router();

  async function userIdOr409(req: Request, res: Response): Promise<string | null> {
    const privyUserId = req.privyUserId;
    if (!privyUserId) {
      unauthenticated(res);
      return null;
    }
    const userId = await deps.resolveUserId(privyUserId);
    if (!userId) {
      res.status(409).json({ error: "User record not found.", code: "USER_NOT_FOUND" });
      return null;
    }
    return userId;
  }

  router.get("/api/paper/portfolio", walletRateLimiter, requireAuth, async (req, res) => {
    try {
      const userId = await userIdOr409(req, res);
      if (!userId) return;
      res.setHeader("Cache-Control", "private, no-store");
      const view = await deps.read(userId);
      res.json(view ?? { portfolio: null });
    } catch (err) {
      logger.error({ err }, "paper portfolio read failed");
      res.status(500).json({ error: "Failed to load the paper portfolio", code: "INTERNAL" });
    }
  });

  router.post("/api/paper/portfolio", writeRateLimiter, requireAuth, async (req, res) => {
    const ctx = getRequestContext(req);
    try {
      const userId = await userIdOr409(req, res);
      if (!userId) return;
      const existed = (await deps.getActive(userId)) !== null;
      const walletUsdc = ctx.walletAddress ? await deps.walletUsdc(ctx.walletAddress) : null;
      await deps.create(userId, { walletUsdc, walletAddress: ctx.walletAddress ?? null });
      await deps.audit({
        ...ctx,
        action: "paper_portfolio_reset",
        outcome: "success",
        params: { reset: existed, walletUsdc },
      });
      res.setHeader("Cache-Control", "private, no-store");
      res.status(existed ? 200 : 201).json((await deps.read(userId)) ?? { portfolio: null });
    } catch (err) {
      logger.error({ err }, "paper portfolio create failed");
      res.status(500).json({ error: "Failed to start the paper portfolio", code: "INTERNAL" });
    }
  });

  router.post("/api/paper/quote", walletRateLimiter, requireAuth, async (req, res) => {
    const parsed = tradeArgsSchema.safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: "Invalid paper quote", code: "BAD_REQUEST", details: parsed.error.issues });
      return;
    }
    try {
      const userId = await userIdOr409(req, res);
      if (!userId) return;
      // An open position keeps the market that opened it, so it is read first.
      const position = await deps.openPosition(
        userId,
        parsed.data.providerEventId,
        parsed.data.outcomeIndex,
      );
      const [quote, view] = await Promise.all([
        deps.quote({ ...parsed.data, pinned: position?.referenceSource ?? null }),
        deps.read(userId),
      ]);
      res.setHeader("Cache-Control", "private, no-store");
      res.json({
        quote,
        position,
        cashUsdc: view?.portfolio.cashUsdc ?? null,
        startingUsdc: view?.portfolio.startingUsdc ?? null,
      });
    } catch (err) {
      logger.error({ err }, "paper quote failed");
      res.status(502).json({ error: "Paper quote failed", code: "UPSTREAM_FAILURE" });
    }
  });

  router.post("/api/paper/trade", writeRateLimiter, requireAuth, async (req, res) => {
    const parsed = tradeBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res
        .status(400)
        .json({ error: "Invalid paper trade", code: "BAD_REQUEST", details: parsed.error.issues });
      return;
    }
    const ctx = getRequestContext(req);
    const { thesis, ...args } = parsed.data;
    try {
      const userId = await userIdOr409(req, res);
      if (!userId) return;
      const open = await deps.openPosition(userId, args.providerEventId, args.outcomeIndex);
      const quote = await deps.quote({ ...args, pinned: open?.referenceSource ?? null });
      if (!quote.tradable.ok) {
        res.status(409).json({
          error: quote.tradable.reason,
          code: quote.tradable.code === "closed" ? "PAPER_CLOSED" : "PAPER_NOT_TRADABLE",
          quote,
        });
        return;
      }
      // The first paper trade opens the portfolio from a wallet snapshot.
      let portfolio = await deps.getActive(userId);
      if (!portfolio) {
        const walletUsdc = ctx.walletAddress ? await deps.walletUsdc(ctx.walletAddress) : null;
        portfolio = await deps.create(userId, {
          walletUsdc,
          walletAddress: ctx.walletAddress ?? null,
        });
      }
      const placed = await deps.place({
        portfolioId: portfolio.id,
        quote,
        actor: "user",
        thesis: thesis ?? null,
      });
      await deps.audit({
        ...ctx,
        action: "paper_trade",
        outcome: "success",
        params: {
          providerEventId: args.providerEventId,
          outcomeIndex: args.outcomeIndex,
          direction: args.direction,
          amount: args.amount,
          fillSource: quote.fillSource,
          marketSource: quote.marketSource,
          externalMarketId: quote.externalMarketId,
          fillPriceBps: quote.fill?.fillPriceBps ?? null,
          fillId: placed.fill.id,
        },
      });
      res.setHeader("Cache-Control", "private, no-store");
      res.status(201).json({
        quote,
        fill: {
          id: placed.fill.id,
          direction: args.direction,
          usdc: Number(placed.fill.usdc),
          contracts: Number(placed.fill.contracts),
          fillPriceBps: placed.fill.fillPriceBps,
          fillSource: placed.fill.fillSource,
          marketSource: placed.fill.marketSource,
          createdAt: placed.fill.createdAt.toISOString(),
        },
        position: {
          id: placed.position.id,
          contracts: Number(placed.position.contracts),
          costUsdc: Number(placed.position.costUsdc),
          status: placed.position.status,
        },
        cashUsdc: Number(placed.portfolio.cashUsdc),
      });
    } catch (err) {
      if (err instanceof PaperTradeError) {
        await deps.audit({
          ...ctx,
          action: "paper_trade",
          outcome: "failure",
          params: args,
          reason: err.code,
        });
        res.status(err.code === "INSUFFICIENT_PAPER_CASH" ? 400 : 409).json({
          error: err.message,
          code: err.code,
        });
        return;
      }
      logger.error({ err }, "paper trade failed");
      res.status(500).json({ error: "Paper trade failed", code: "INTERNAL" });
    }
  });

  return router;
}

export const paperRouter = createPaperRouter(productionPaperDeps());
