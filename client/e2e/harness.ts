import { expect, type Locator, type Page, type Route } from "@playwright/test";
import {
  scheduleGameFacts,
  scheduleGameFactsWithRecord,
  scheduleStandings,
  scheduleTeamGames,
  scheduleToday,
  scheduleFeatured,
  scheduleLeagues,
  scheduleSlate,
  TEAMS,
} from "./fixtures-schedule.ts";
import { TERMS_VERSION, discover, livePrices, portfolio, slate, status } from "./fixtures.ts";
import { calldata, quote } from "./fixtures-trade.ts";
import {
  analysisRead,
  depthRead,
  historyRows,
} from "../src/features/markets/detail/depth-fixtures.ts";
import { respond } from "./rpc-mock.ts";

/**
 * Task 067 (G-001) — installs the scripted API and chain on a page.
 * `mockApi` answers every route the app can ask for from `fixtures.ts`;
 * each option flips one server condition so a spec can drive an error
 * path. `signIn` and `launchApp` are the two steps every journey shares.
 */
export interface MockOptions {
  /** Trade quote answers with this server error instead of a quote. */
  quoteError?: { status: number; code: string; error: string };
  /** Platform paused (kill switch). */
  paused?: boolean;
  /** The user already accepted the current Terms. */
  termsAccepted?: boolean;
  /** The account has NOT confirmed its age and the Terms (the onboarding
   *  eligibility gate). Off by default: every other spec starts confirmed. */
  noAgeAttestation?: boolean;
  /** The eligibility read fails. */
  eligibilityDown?: boolean;
  /** The Chiefs game is in progress: live score, plays, in-game prices. */
  liveGame?: boolean;
  /** This browser has NOT entered the private-beta access code (the
   *  landing page's gate). Off by default: every other spec starts in. */
  noBetaAccess?: boolean;
  /** A first visit: the one-time Ask Mantua introduction has not been
   *  seen. Off by default, so it sits over no other spec's page. */
  askIntro?: boolean;
  /** D-183 — the schedule leagues' games that are not over have open
   *  markets: a live price on each side, and a Draw price for soccer. Off
   *  by default: those leagues are schedule only. */
  scheduleMarkets?: boolean;
}

const SOCCER = new Set([
  "epl",
  "laliga",
  "bundesliga",
  "seriea",
  "ligue1",
  "ligamx",
  "ucl",
  "uel",
  "mls",
]);

/** The schedule slate with a market on every game still open. */
/** A league with no schedule fixture of its own gets four plain teams, so
 *  every league can be traded in the parity tests (D-183). */
export function marketTeams(league: string): [string, string][] {
  return (
    TEAMS[league] ??
    ["One", "Two", "Three", "Four"].map((n, i): [string, string] => [
      `${league.toUpperCase()} ${n}`,
      `${league.slice(0, 2).toUpperCase()}${String(i + 1)}`,
    ])
  );
}

function withMarkets(league: string) {
  const body = scheduleSlate(league, marketTeams(league));
  const slate = body.leagues[league];
  return {
    leagues: {
      [league]: {
        ...slate,
        events: slate.events.map((e) =>
          e.status === "scheduled" || e.status === "in_progress"
            ? {
                ...e,
                liveOdds: true,
                homeWinProbabilityBps: SOCCER.has(league) ? 4700 : 6200,
                marketPrices: SOCCER.has(league)
                  ? { homeBps: 4700, awayBps: 2500, drawBps: 2900 }
                  : { homeBps: 6200, awayBps: 3800 },
              }
            : e,
        ),
      },
    },
  };
}

/** Discover with the NBA's and the Premier League's market games added (D-183). */
function withScheduleDiscover() {
  const base = discover();
  const added = ["nba", "epl"].flatMap((league) =>
    withMarkets(league)
      .leagues[league].events.filter((e) => "liveOdds" in e)
      .map((e) => ({
        ...e,
        league,
        tradeable: true,
        liquidityUsdc: 500,
        volume24hUsdc: 0,
        fills24h: 0,
      })),
  );
  return { ...base, markets: [...base.markets, ...added] };
}

/** Past markets with a drawn Premier League game first (D-183). */
function withScheduleHistory() {
  const base = historyRows();
  const draw = {
    league: "epl",
    providerEventId: "epl-past",
    home: { key: "epl:LIV", name: "Liverpool", abbreviation: "LIV" },
    away: { key: "epl:EVE", name: "Everton", abbreviation: "EVE" },
    startsAt: Math.floor(Date.now() / 1000) - 3 * 86_400,
    homeScore: 1,
    awayScore: 1,
    state: "RESOLVED",
    resolvedAt: Math.floor(Date.now() / 1000) - 3 * 86_400 + 9000,
    outcome: { winningOutcomeIndex: 2, method: "auto", label: "Draw" },
    settlementPriceBps: 0,
    threeWay: true,
    path: [
      { t: 1, priceBps: 4600 },
      { t: 2, priceBps: 3000 },
      { t: 3, priceBps: 100 },
    ],
  };
  return { ...base, rows: [draw, ...base.rows] };
}

interface TradeBody {
  amountRaw: string;
  direction: "buy" | "sell";
  providerEventId: string;
  outcomeIndex: number;
}

const json = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

/** Install every API answer the app can ask for on this page. */
export async function mockApi(
  page: Page,
  opts: MockOptions = {},
): Promise<{
  state: {
    termsAccepted: boolean;
    /** The account's age attestation, as the server would report it. */
    attestation: "valid" | "missing" | "underage";
    /** Every age attestation the page posted. */
    attestations: Record<string, unknown>[];
    fills: number;
    /** Every trade the page asked to build: which game and which side. */
    built: { providerEventId: string; outcomeIndex: number; direction: string }[];
  };
}> {
  const state = {
    termsAccepted: Boolean(opts.termsAccepted),
    attestation: (opts.noAgeAttestation ? "missing" : "valid") as "valid" | "missing" | "underage",
    attestations: [] as Record<string, unknown>[],
    fills: 0,
    built: [] as { providerEventId: string; outcomeIndex: number; direction: string }[],
  };
  if (!opts.askIntro) {
    await page.addInitScript(() => {
      try {
        window.localStorage.setItem("mantua:ask-intro-seen", "1");
      } catch {
        // No storage: the app does not show the introduction either.
      }
    });
  }
  const acceptance = () => ({
    version: TERMS_VERSION,
    acceptedVersion: state.termsAccepted ? TERMS_VERSION : null,
    acceptedAt: state.termsAccepted ? new Date().toISOString() : null,
    current: state.termsAccepted,
  });

  // Last registered wins, so the catch-all goes first.
  await page.route("**/api/**", (route) =>
    json(route, { error: "e2e: not mocked", code: "NOT_MOCKED" }, 404),
  );
  // Anonymous usage counts (P2): accepted with an empty answer, as the
  // server does. A spec that reads them routes this path itself.
  await page.route("**/api/usage", (route) => route.fulfill({ status: 204, body: "" }));
  await page.route("**/api/analyze/allowance", (route) => json(route, { limit: 3, remaining: 3 }));
  await page.route("**/api/status", (route) => json(route, status(opts.paused)));
  await page.route("**/api/beta-access", (route) => json(route, { granted: !opts.noBetaAccess }));
  await page.route("**/api/stream/live**", (route) => route.abort());
  await page.route("**/api/sports/slate**", (route) => {
    // A league named in the request that is not NFL is a schedule league.
    const league = new URL(route.request().url()).searchParams.get("league");
    if (league && league !== "nfl") {
      return json(route, opts.scheduleMarkets ? withMarkets(league) : scheduleSlate(league));
    }
    return json(route, slate(opts.liveGame));
  });
  await page.route("**/api/sports/game-facts**", (route) => {
    const q = new URL(route.request().url()).searchParams;
    const league = q.get("league") ?? "";
    const event = q.get("event") ?? "";
    // The second game of a league has a stored season record; the first has none.
    return json(
      route,
      event.endsWith("-2")
        ? scheduleGameFactsWithRecord(league, event)
        : scheduleGameFacts(league, event),
    );
  });
  await page.route("**/api/sports/today**", (route) => json(route, scheduleToday()));
  await page.route("**/api/sports/featured**", (route) => json(route, scheduleFeatured()));
  await page.route("**/api/sports/team-games**", (route) => {
    const query = new URL(route.request().url()).searchParams;
    return json(route, scheduleTeamGames(query.get("league"), query.get("team")));
  });
  await page.route("**/api/sports/standings**", (route) =>
    json(route, scheduleStandings(new URL(route.request().url()).searchParams.get("league"))),
  );
  await page.route("**/api/sports/leagues**", (route) =>
    json(route, scheduleLeagues(new URL(route.request().url()).searchParams.get("league"))),
  );
  await page.route("**/api/markets/discover**", (route) =>
    json(route, opts.scheduleMarkets ? withScheduleDiscover() : discover()),
  );
  await page.route("**/api/markets/positions**", (route) => json(route, { positions: [] }));
  await page.route("**/api/markets/detail**", (route) =>
    json(route, {
      hasMarkets: true,
      prices: opts.liveGame ? livePrices() : [],
      activity: [],
      holders: [],
    }),
  );
  await page.route("**/api/markets/comments**", (route) => json(route, { comments: [] }));
  await page.route("**/api/markets/depth**", (route) =>
    json(route, depthRead({ live: Boolean(opts.liveGame) })),
  );
  await page.route("**/api/markets/analysis**", (route) => {
    const url = new URL(route.request().url());
    const raw = url.searchParams.get("outcomeIndex");
    // D-183 — a schedule league's game (the fixtures' ids name the league)
    // reads the market's numbers and the stored facts, with no model.
    if (/[a-z]/i.test(url.searchParams.get("providerEventId") ?? ""))
      return json(route, scheduleResearch(raw === "2" ? 2 : raw === "1" ? 1 : 0));
    return json(route, analysisRead(raw === "1" ? 1 : 0));
  });
  await page.route("**/api/markets/history**", (route) =>
    json(route, opts.scheduleMarkets ? withScheduleHistory() : historyRows()),
  );
  await page.route("**/api/portfolio**", (route) => json(route, portfolio()));
  const required = {
    ageThreshold: 18,
    attestationVersion: "2026-12-23",
    termsVersion: TERMS_VERSION,
    privacyVersion: TERMS_VERSION,
  };
  await page.route("**/api/eligibility", (route) => {
    if (opts.eligibilityDown) return json(route, { error: "down", code: "INTERNAL" }, 500);
    const ok = state.attestation === "valid";
    const reason = ok
      ? "OK"
      : state.attestation === "underage"
        ? "AGE_UNDERAGE"
        : "AGE_ATTESTATION_MISSING";
    const tier = { allowed: ok, reasonCode: reason, message: null };
    return json(route, {
      attestation: { state: state.attestation },
      required,
      access: {
        research: tier,
        paperTrading: tier,
        liveTrading: {
          allowed: false,
          reasonCode: ok ? "LOCATION_UNAVAILABLE" : reason,
          message: null,
        },
      },
    });
  });
  await page.route("**/api/eligibility/age-attestation", (route) => {
    const body = route.request().postDataJSON() as Record<string, unknown>;
    state.attestations.push(body);
    if (body["underage"] === true || state.attestation === "underage") {
      state.attestation = "underage";
      return json(
        route,
        {
          error: "You do not meet the eligibility requirements for this service.",
          code: "AGE_INELIGIBLE",
        },
        403,
      );
    }
    if (body["ageConfirmed"] !== true || body["termsAccepted"] !== true)
      return json(route, { error: "Invalid attestation", code: "BAD_REQUEST" }, 400);
    state.attestation = "valid";
    return json(route, { ok: true, state: "valid", required }, 201);
  });
  await page.route("**/api/legal/acceptance", (route) => {
    if (route.request().method() === "POST") {
      state.termsAccepted = true;
      return json(route, { ok: true, doc: "terms", version: TERMS_VERSION }, 201);
    }
    return json(route, { terms: acceptance(), privacy: acceptance() });
  });
  await page.route("**/api/markets/trade/quote", (route) => {
    if (opts.quoteError)
      return json(
        route,
        { error: opts.quoteError.error, code: opts.quoteError.code },
        opts.quoteError.status,
      );
    const body = route.request().postDataJSON() as TradeBody;
    return json(route, quote(body.amountRaw, body.direction));
  });
  await page.route("**/api/markets/trade/calldata", (route) => {
    const body = route.request().postDataJSON() as TradeBody;
    state.built.push({
      providerEventId: body.providerEventId,
      outcomeIndex: body.outcomeIndex,
      direction: body.direction,
    });
    return json(route, calldata(body.amountRaw, body.direction));
  });
  await page.route("**/api/markets/trade/status**", (route) =>
    json(route, { state: "confirmed", recorded: true }),
  );
  await page.route("**/api/markets/fills", (route) => {
    state.fills += 1;
    return json(route, { ok: true }, 201);
  });
  await page.route("**/__e2e/rpc", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: respond(route.request().postData() ?? "{}"),
    }),
  );
  return { state };
}

/** Sign the shimmed session in (see privy-shim.tsx). */
export async function signIn(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.__mantuaE2E?.login();
  });
}

/** Into the app shell's home — `/` resolves there directly (task 075:
 *  the standalone landing page is gone; there is no "Launch App" step
 *  to click through any more). Kept as a named helper since every spec
 *  calls it, and because a future gate in front of `/` should only need
 *  to change here. */
export async function launchApp(page: Page): Promise<void> {
  // `E2E_DEBUG=1` echoes the page console and every failed request, which is
  // what tells a hung phase apart from a wrong expectation.
  if (process.env["E2E_DEBUG"]) {
    page.on("console", (m) => {
      console.log(`[page:${m.type()}] ${m.text()}`);
    });
    page.on("pageerror", (e) => {
      console.log(`[pageerror] ${e.message}`);
    });
    page.on("response", (r) => {
      if (r.status() >= 400)
        console.log(`[response:${String(r.status())}] ${r.request().method()} ${r.url()}`);
    });
    page.on("requestfailed", (r) => {
      console.log(`[requestfailed] ${r.method()} ${r.url()} ${r.failure()?.errorText ?? ""}`);
    });
  }
  await page.goto("/");
}

/**
 * Chat starts from the floating Ask Mantua button: open the panel and
 * return its one input. A panel a reload restored open is left as it is.
 */
export async function openAsk(page: Page): Promise<Locator> {
  const panel = page.getByTestId("ask-mantua-panel");
  const launcher = page.getByTestId("ask-mantua-launcher");
  await expect(panel.or(launcher).first()).toBeVisible();
  if (!(await panel.isVisible())) await launcher.click();
  return panel.getByRole("textbox", { name: /ask mantua/i });
}

/** Minimize Ask Mantua to its button (each conversation has the control). */
export async function minimizeAsk(page: Page): Promise<void> {
  await page.getByTestId("ask-minimize").filter({ visible: true }).click();
}

/** The signed-in Sports Agent conversation, inside Ask Mantua. */
export async function openAgentChat(page: Page): Promise<void> {
  await openAsk(page);
  await page.getByTestId("ask-view-agent").click();
}

declare global {
  interface Window {
    __mantuaE2E?: { login: () => void; signInAs: (user: string) => void; logout: () => void };
  }
}

/**
 * Starts an agent conversation from one of the agent page's six starter
 * chips. The replies in these specs are scripted, so which chip is pressed
 * does not change what comes back.
 */
export async function sendAgentPrompt(page: Page): Promise<void> {
  await page.getByTestId("agent-starter-prompt").filter({ hasText: "Recommend a bet" }).click();
}

/** D-183 — another league's Research read, for the Liverpool v Everton game. */
function scheduleResearch(side: 0 | 1 | 2) {
  const team = side === 0 ? "Liverpool" : side === 1 ? "Everton" : "Draw";
  return {
    status: "ok",
    kind: "schedule",
    side: side === 0 ? "home" : side === 1 ? "away" : "draw",
    team,
    opponent: side === 2 ? "Liverpool v Everton" : side === 0 ? "Everton" : "Liverpool",
    market: {
      impliedProbabilityBps: side === 0 ? 4700 : side === 1 ? 2500 : 2900,
      liquidityUsdc: 10,
      ageSeconds: 30,
    },
    book: { probabilityBps: side === 0 ? 4650 : side === 1 ? 2500 : 2850, name: "DraftKings" },
    facts: [
      "Liverpool are at home, at Anfield.",
      "Liverpool's last 2 stored results, latest first: W D (since 29 Nov 2026).",
      "Their last stored meetings: Liverpool 2-2 Everton (12 Apr 2026). 1 of the 1 ended level.",
    ],
    weather: {
      status: "not_available",
      text: "Played in Liverpool, England: Mantua's forecast source covers games in the United States only.",
      source: null,
    },
    note: "No Mantua model covers the Premier League, so there is no Mantua probability here. The price is the market's and the line is the sportsbook's; the rest is what the stored games show.",
  };
}
