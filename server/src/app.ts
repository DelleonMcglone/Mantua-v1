import express from "express";
import pinoHttp from "pino-http";
import { logger } from "./lib/logger.ts";
import { attachAuth } from "./middleware/auth.ts";
import { killSwitch } from "./middleware/kill-switch.ts";
import { securityHeaders } from "./middleware/security-headers.ts";
import { ipRateLimiter } from "./middleware/rate-limit.ts";
import { agentChatRouter } from "./routes/agent-chat.ts";
import { cspReportRouter } from "./routes/csp-report.ts";
import { waitlistExportRouter, waitlistRouter } from "./routes/waitlist.ts";
import { betaAccessRouter } from "./routes/beta-access.ts";
import { calibrationRouter } from "./routes/calibration.ts";
import { agentPortfolioRouter } from "./routes/agent-portfolio.ts";
import { cronSportsSyncRouter } from "./routes/cron-sports-sync.ts";
import { sportsSlateRouter } from "./routes/sports-slate.ts";
import { strategiesRouter } from "./routes/strategies.ts";
import { marketTradeRouter } from "./routes/market-trade.ts";
import { marketPositionsRouter } from "./routes/market-positions.ts";
import { marketFillsRouter } from "./routes/market-fills.ts";
import { marketDetailRouter } from "./routes/market-detail.ts";
import { marketAnalysisRouter } from "./routes/market-analysis.ts";
import { marketDepthRouter } from "./routes/market-depth.ts";
import { marketHistoryRouter } from "./routes/market-history.ts";
import { marketAggregateRouter } from "./routes/market-aggregate.ts";
import { voiceTokenRouter } from "./routes/voice-token.ts";
import { pushRouter } from "./routes/push.ts";
import { marketDiscoverRouter } from "./routes/market-discover.ts";
import { legalRouter } from "./routes/legal.ts";
import { marketRedeemRouter } from "./routes/market-redeem.ts";
import { activityRouter } from "./routes/activity.ts";
import { portfolioEconomicsRouter } from "./routes/portfolio-economics.ts";
import { cronStrategiesRouter } from "./routes/cron-strategies.ts";
import { combosRouter } from "./routes/combos.ts";
import { combosTradeRouter } from "./routes/combos-trade.ts";
import { cronCombosRouter } from "./routes/cron-combos.ts";
import { cronPaperLoopRouter } from "./routes/cron-paper-loop.ts";
import { opsInstitutionsRouter } from "./routes/ops-institutions.ts";
import { opsInstitutionsManageRouter } from "./routes/ops-institutions-manage.ts";
import { institutionRouter } from "./routes/institution.ts";
import { institutionMembersRouter } from "./routes/institution-members.ts";
import { institutionMembersPatchRouter } from "./routes/institution-members-patch.ts";
import { institutionDestinationsRouter } from "./routes/institution-destinations.ts";
import { institutionDestinationsVerifyRouter } from "./routes/institution-destinations-verify.ts";
import { institutionWithdrawalsRouter } from "./routes/institution-withdrawals.ts";
import { institutionWithdrawalsDecideRouter } from "./routes/institution-withdrawals-decide.ts";
import { institutionReportsRouter } from "./routes/institution-reports.ts";
import { cronResolutionRouter } from "./routes/cron-resolution.ts";
import { resolutionOpsRouter } from "./routes/resolution-ops.ts";
import { circleWebhookRouter } from "./routes/circle-webhook.ts";
import { x402ServiceRouter } from "./routes/x402-service.ts";
// Phase 17 — the UNPAID OpenAPI publication surface (listing prerequisite).
import { x402OpenApiRouter } from "./routes/x402-openapi.ts";
// Phase 17 (MP-004/007) — the paid /api/x402/v1 services (dual-rail paywall).
// Mounted among the app routers so the C-020 kill switch covers them.
import { x402TradingRouter } from "./routes/x402-trading.ts";
// Phase 17 (MP-005/006) — the paid discovery and intelligence reads.
import { x402DiscoveryRouter } from "./routes/x402-discovery.ts";
import { x402IntelligenceRouter } from "./routes/x402-intelligence.ts";
import { x402PortfolioRouter } from "./routes/x402-portfolio.ts";
import { x402HedgingRouter } from "./routes/x402-hedging.ts";
import { x402SportsRouter } from "./routes/x402-sports.ts";
import { agentSendRouter } from "./routes/agent-send.ts";
import { agentWalletsRouter } from "./routes/agent-wallets.ts";
import { agentPolicyRouter } from "./routes/agent-policy.ts";
import { agentPerformanceRouter } from "./routes/agent-performance.ts";
import { analyzeChatRouter } from "./routes/analyze-chat.ts";
// Task 070 (Phase 13) — the public ledger and its profile, AI support.
import { agentProfileRouter } from "./routes/agent-profile.ts";
import { agentsPublicRouter } from "./routes/agents-public.ts";
import { supportChatRouter } from "./routes/support-chat.ts";
import { healthRouter } from "./routes/health.ts";
import { marketMetricsRouter } from "./routes/market-metrics.ts";
import { rpcProxyRouter } from "./routes/rpc-proxy.ts";
import { portfolioRouter } from "./routes/portfolio.ts";
import { paperRouter } from "./routes/paper.ts";
import { platformStatusRouter } from "./routes/platform-status.ts";
import { liveStreamRouter } from "./routes/live-stream.ts";
import { cronLiveSyncRouter } from "./routes/cron-live-sync.ts";
import { opsMetricsRouter } from "./routes/ops-metrics.ts";
import { opsPortfolioRouter } from "./routes/ops-portfolio.ts";
import { opsPreviewRouter } from "./routes/ops-preview.ts";
import { eventsRouter } from "./routes/events.ts";
import { assistantRouter } from "./routes/assistant.ts";
import { decisionLinksRouter } from "./routes/decisions-links.ts";
import { decisionsRouter } from "./routes/decisions.ts";
import { opsVenueBenchmarkRouter } from "./routes/ops-venue-benchmark.ts";
import { createOpsVenueDataRouter } from "./routes/ops-venue-data.ts";
import { createOpsContractSpecRouter } from "./routes/ops-contract-spec.ts";
import { latencyMiddleware } from "./lib/metrics.ts";

/**
 * Express app factory, shared by the standalone server (`index.ts`,
 * local dev) and the Vercel serverless entrypoint (`api/index.ts`).
 * Keeping route/middleware registration here means both run identical
 * wiring — the only difference is `index.ts` calls `.listen()`.
 */
export const app = express();
app.set("trust proxy", 1);
// Task 067 (G-006) — security headers before anything else answers.
app.use(securityHeaders);
app.use(pinoHttp({ logger }));
// Phase 7 / R-003 — time the budgeted routes from the edge of Express.
app.use(latencyMiddleware);
// C-015 — Circle webhook finalizer. Mounted BEFORE express.json() so the
// ECDSA signature is verified over the raw body bytes Circle signed.
app.use(circleWebhookRouter);
app.use(express.json());
app.use(ipRateLimiter);
app.use(killSwitch);
app.use(attachAuth);

app.use(healthRouter);
// Phase 7 — the platform status (R-005) and the live market stream (R-001).
app.use(platformStatusRouter);
app.use(liveStreamRouter);
app.use(rpcProxyRouter);
// 038 / S-010 — Mantua's own per-market metrics snapshot (authless read).
app.use(marketMetricsRouter);
app.use(portfolioRouter);
app.use(paperRouter);
app.use(agentWalletsRouter);
app.use(agentPolicyRouter);
app.use(agentPerformanceRouter);
app.use(agentSendRouter);
app.use(agentPortfolioRouter);
app.use(cronSportsSyncRouter);
app.use(cronLiveSyncRouter);
app.use(sportsSlateRouter);
app.use(strategiesRouter);
app.use(marketTradeRouter);
app.use(marketPositionsRouter);
app.use(marketFillsRouter);
app.use(marketDetailRouter);
// Task 050 — id-free discover read (slate + liquidity + popularity).
app.use(marketDiscoverRouter);
app.use(marketDepthRouter);
app.use(marketAnalysisRouter);
app.use(marketHistoryRouter);
// Beta iteration 1 — one search, the same market on every platform.
app.use(marketAggregateRouter);
// Task 069 (V-001) — the single-use token the browser transcribes with.
app.use(voiceTokenRouter);
// Task 071 (MX-004) — Web Push subscriptions.
app.use(pushRouter);
// Task 067 (G-014) — recorded Terms acceptance.
app.use(legalRouter);
app.use(cspReportRouter);
app.use(waitlistRouter);
app.use(waitlistExportRouter);
app.use(betaAccessRouter);
app.use(calibrationRouter);
app.use(marketRedeemRouter);
app.use(activityRouter);
app.use(portfolioEconomicsRouter);
app.use(cronStrategiesRouter);
app.use(cronResolutionRouter);
// Task 072 (Phase 16) — combo tickets: builder reads, the single-transaction
// trade path, and the fifteen-minute monitor tick.
app.use(combosRouter);
app.use(combosTradeRouter);
app.use(cronCombosRouter);
app.use(cronPaperLoopRouter);
// Task 074 (Phase 18) — the institutional tier.
app.use(opsInstitutionsRouter);
app.use(opsInstitutionsManageRouter);
app.use(institutionRouter);
app.use(institutionMembersRouter);
app.use(institutionMembersPatchRouter);
app.use(institutionDestinationsRouter);
app.use(institutionDestinationsVerifyRouter);
app.use(institutionWithdrawalsRouter);
app.use(institutionWithdrawalsDecideRouter);
app.use(institutionReportsRouter);
app.use(resolutionOpsRouter);
// Phase 7 / R-010 — operator metrics + alerts (cron-secret guarded).
app.use(opsMetricsRouter);
app.use(opsPortfolioRouter);
app.use(opsPreviewRouter);
app.use(eventsRouter);
app.use(assistantRouter);
// Task 033 — the connected flow: decisions, watchlist and links back
app.use(decisionLinksRouter);
app.use(decisionsRouter);
// Task 101 (D-141) — the venue benchmark, operator-key guarded, read-only.
app.use(opsVenueBenchmarkRouter);
app.use(createOpsVenueDataRouter());
app.use(createOpsContractSpecRouter());
app.use(x402ServiceRouter);
// Phase 17 — unpaid OpenAPI documents and services index (no paywall).
app.use(x402OpenApiRouter);
// Phase 17 (MP-007) — the paid trading services; kill-switch covered by
// virtue of running after app.use(killSwitch) above.
app.use(x402TradingRouter);
// Phase 17 (MP-009/010) — the paid portfolio-exposure and hedging reads.
app.use(x402PortfolioRouter);
app.use(x402HedgingRouter);
// Phase 17 (MP-011) — the paid sports-context read (allowlist+payment).
app.use(x402SportsRouter);
// Phase 17 (MP-005/006) — the paid discovery and intelligence reads.
app.use(x402DiscoveryRouter);
app.use(x402IntelligenceRouter);
app.use(agentChatRouter);
app.use(analyzeChatRouter);
app.use(agentProfileRouter);
app.use(agentsPublicRouter);
app.use(supportChatRouter);
