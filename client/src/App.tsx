import { Suspense, lazy, useEffect, useState } from "react";
import { useIsMobile } from "./hooks/use-media-query.ts";
import {
  launchedFromInstalledApp,
  parseLaunchParams,
  stripLaunchParams,
  type LaunchTarget,
} from "./lib/launch-route.ts";
import { InstallBanner } from "./features/pwa/InstallBanner.tsx";
import {
  AssetDetailPanel,
  AssetsCard,
  CalibrationPage,
  TradePreviewPage,
  EventsPage,
  AssistantPage,
  FlowPage,
  DocsPage,
  HistoryPage,
  MarketIntegrityPage,
  MobileProfile,
  PortfolioCard,
  PrivacyPage,
  ProfilePage,
  TermsPage,
  LandingPage,
} from "./app-lazy.ts";
import { usePrivy } from "@privy-io/react-auth";
import { EligibilityGate } from "@/features/eligibility/EligibilityGate.tsx";
import { SignInFlow } from "@/features/eligibility/SignInFlow.tsx";
import { browserStorage, dropDeclaration } from "@/features/eligibility/pending-attestation.ts";
import { useEligibility } from "@/features/eligibility/use-eligibility.ts";
import { authView } from "@/lib/auth-view.ts";
import { continuesAnalystThread } from "@/lib/command-route.ts";
import { useAccountEnd } from "@/features/auth/use-account-end.ts";
import { useEnsureWallet } from "@/features/auth/use-ensure-wallet.ts";
import type { TokenSymbol } from "./lib/tokens.ts";
import { api } from "./lib/api.ts";
import { detectIntent as detectIntentImpl, leagueNav, type Intent } from "./lib/chat-intent.ts";
import { Footer } from "./components/shell/Footer.tsx";
import { TodayOtherLeagues } from "./features/markets/schedule/TodayOtherLeagues.tsx";
import { FeaturedMatchup } from "./features/markets/schedule/FeaturedMatchup.tsx";
import {
  sidesInOrder,
  type FeaturedMatchup as Featured,
} from "./features/markets/schedule/featured.ts";
import { type NavDestination } from "./components/shell/MarketNav.tsx";
import type { LegalDoc } from "./components/legal/LegalPage.tsx";
import { LeaguePage } from "./features/markets/LeaguePage.tsx";
import { ComparePage } from "./features/aggregator/ComparePage.tsx";
import { DiscoverPage } from "./features/markets/discover/DiscoverPage.tsx";
import type { DiscoverFilters } from "./features/markets/discovery.ts";
import { SOCCER_LEAGUES, getSport, isSportId, type SportId } from "./features/markets/sports.ts";
import { rawToHuman6 } from "./features/markets/market-trade-core.ts";
import { AppShell } from "./components/shell/AppShell.tsx";
import { Card } from "./components/shell/Card.tsx";
import { type HomePromptId } from "./components/shell/HomeMenu.tsx";
import { AskMantua } from "./features/ask/AskMantua.tsx";
import { MantuaIntelligence } from "./features/ask/MantuaIntelligence.tsx";
import { dropWaiting, sendToAsk } from "./features/ask/ask-bus.ts";
import { askContext, contextShown } from "./features/ask/ask-context.ts";
import { usage } from "./lib/usage.ts";
import type { OpenSource } from "./lib/usage-core.ts";
import {
  ASK_STORAGE_KEY,
  START_RESEARCH_PROMPT,
  closeAsk,
  openAsk,
  parseAsk,
  serializeAsk,
  toggleMaximized,
  withoutAgent,
  type AskState,
  type AskView,
} from "./features/ask/ask-state.ts";
import { requestPortfolioTab } from "./features/portfolio/portfolio-tab-request.ts";
import { InputBar } from "./components/shell/InputBar.tsx";
// Task 070 (Phase 13) — the public performance page, the agent's voice, support.
import { PublicAgentPage } from "./features/reputation/PublicAgentPage.tsx";
import { CALIBRATION_PATH, isCalibrationPath } from "./features/calibration/calibration-core.ts";
import { TRADE_PREVIEW_PATH, isTradePreviewPath } from "./features/trade-preview/preview-core.ts";
import { EVENTS_PATH, isEventsPath } from "./features/events/events-core.ts";
import { ASSISTANT_PATH, isAssistantPath } from "./features/assistant/assistant-core.ts";
import { FLOW_PATH, isFlowPath } from "./features/flow/flow-core.ts";
import { agentHandleFromPath, agentPagePath } from "./features/reputation/reputation-core.ts";
import {
  betaGate,
  isLoginPath,
  isWaitlistPath,
  markBeenIn,
  readBeenIn,
} from "./features/landing/landing-core.ts";
import { useBetaAccess } from "./features/landing/use-beta-access.ts";
import { PublicPagePanel } from "./features/reputation/PublicPagePanel.tsx";
import { SupportPanel } from "./features/support/SupportPanel.tsx";
import { PanelLoading } from "./components/shell/PanelLoading.tsx";
import { SPORTS } from "./features/markets/sports.ts";
/** Where "Add legs from a league" lands: the first tradable league. */
const DEFAULT_SPORT = (SPORTS.find((s) => s.coverage === "launch") ?? SPORTS[0]).id;
// Task 072 — off the critical path (mobile budget MX-006): loaded on first open.
const ComboBuilder = lazy(() =>
  import("./features/combos/ComboBuilder.tsx").then((m) => ({ default: m.ComboBuilder })),
);
import { Board } from "./features/markets/Board.tsx";

type Route =
  | { kind: "legal"; doc: LegalDoc }
  | { kind: "docs" }
  | { kind: "home" }
  | {
      kind: "market";
      sport: SportId;
      selectEventId?: string;
      /** Side to put in the ticket with `selectEventId` (a Discover price tap). */
      selectSide?: 0 | 1 | 2;
      /** When that game starts (unix seconds): a schedule page opens on its day. */
      selectStartsAt?: number;
      /** Team hint from a position command ("bet on the Chiefs") — the
       *  league page resolves it against the slate (T-017). */
      selectTeam?: string;
      direction?: "buy" | "sell";
      /** Pre-filled ticket amount (human units) — one-click Close sends
       *  the full held balance. */
      amount?: string;
      /** A league without markets: the competition to open on (a soccer
       *  league, `ncaam` or `ncaaw`), with `selectEventId` in view. */
      scheduleLeague?: string;
    }
  /** Task 050 — cross-league market discovery with filters (T-001/T-018). */
  | { kind: "discover"; filters?: DiscoverFilters }
  | { kind: "history"; league?: string }
  /** Beta iteration 1 — one search, the same market on Mantua, Polymarket and Kalshi. */
  | { kind: "compare"; query?: string; league?: string }
  | { kind: "profile" }
  | { kind: "asset"; symbol: TokenSymbol }
  | { kind: "analyze"; question?: string }
  | {
      kind: "agent";
      message?: string;
      /** Task 069 (V-009) — the seed message came from speech. */
      spoken?: boolean;
    }
  /** Task 070 — the public performance page at `/agents/<handle>` (no login). */
  | { kind: "agent-public"; handle: string }
  /** Task 070 / D-151 — the agent's public page settings: handle, name, bio, visibility. */
  | { kind: "public-page" }
  /** Task 070 — help & support, signed in or not. */
  | { kind: "support" }
  /** Task 072 — the Combo Builder (legs picked from league pages). */
  | { kind: "combos" }
  /** Task 077 — the public forecast-calibration page at `/calibration` (no login). */
  | { kind: "calibration" }
  /** Task 028 — the operator's trade preview at `/ops/preview` (operator key, paper only). */
  | { kind: "trade-preview" }
  /** Task 031 — the operator's events and alerts at `/ops/events` (operator key, read-only). */
  | { kind: "events" }
  /** Task 032 — the analytics assistant at `/ops/assistant` (operator key, paper only). */
  | { kind: "assistant" }
  /** Task 033 — the connected flow at `/ops/flow` (operator key, paper only). */
  | { kind: "flow" };

// ─── Route persistence ────────────────────────────────────────────────────────
// The route lives only in React state, so a refresh used to bounce back to
// home. Persist the last in-app route to sessionStorage and restore it on
// load: refresh keeps your place; a fresh tab/visit still starts at home.
const ROUTE_STORAGE_KEY = "mantua:last-route";
const RESTORABLE_KINDS: readonly Route["kind"][] = [
  "home",
  "market",
  "discover",
  "profile",
  "history",
  "compare",
  "asset",
  "analyze",
  "agent",
  "public-page",
  "support",
  "combos",
];

/** What we persist. Never store the standalone public pages — legal, docs,
 *  an agent's public page (its URL is the record) — (clear instead), and
 *  never store an agent `message`: restoring it would auto-resend the
 *  command on refresh (potentially re-executing a trade). */
function sanitizeRouteForStorage(route: Route): Route | null {
  if (
    route.kind === "legal" ||
    route.kind === "docs" ||
    route.kind === "agent-public" ||
    route.kind === "calibration" ||
    route.kind === "trade-preview"
  )
    return null;
  if (route.kind === "agent") return { kind: "agent" };
  // A stored question would be re-asked on every refresh, spending one of
  // the visitor's three questions each time.
  if (route.kind === "analyze") return { kind: "analyze" };
  return route;
}

function loadStoredRoute(): Route | null {
  try {
    const raw = sessionStorage.getItem(ROUTE_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { kind?: unknown; sport?: unknown };
    if (
      typeof parsed.kind === "string" &&
      (RESTORABLE_KINDS as readonly string[]).includes(parsed.kind)
    ) {
      // A market route is only restorable with a league we still ship.
      if (parsed.kind === "market" && !isSportId(parsed.sport)) return null;
      return parsed as Route;
    }
  } catch {
    // Corrupt / unavailable storage → start fresh at home.
  }
  return null;
}

export default function App() {
  const { ready, authenticated, logout, user } = usePrivy();
  // A session with no wallet is repaired here, and shown as its own state.
  const walletSetup = useEnsureWallet();
  // Age gating spec, section 7 — a signed-in user confirms their age and the
  // Terms before the app; the server records and validates both.
  const eligibility = useEligibility();
  // Task 070 — `/agents/<handle>` is the one URL the app answers directly:
  // a shared link must open the public record, not the home page.
  // Task 071 (MX-004 / MX-007) — a notification tap or a home-screen
  // shortcut names its surface in the query.
  // Task 075 (Phase 19) — `/` is the one front door: no landing page, no
  // stored/launch route falls back to anything but `home`.
  const [boot] = useState(() => {
    const first = ((): Route => {
      const handle = agentHandleFromPath(window.location.pathname);
      if (handle) return { kind: "agent-public", handle };
      // The old landing URL opens home (behind the private-beta gate).
      if (isWaitlistPath(window.location.pathname)) return { kind: "home" };
      if (isCalibrationPath(window.location.pathname)) return { kind: "calibration" };
      if (isTradePreviewPath(window.location.pathname)) return { kind: "trade-preview" };
      if (isEventsPath(window.location.pathname)) return { kind: "events" };
      if (isAssistantPath(window.location.pathname)) return { kind: "assistant" };
      if (isFlowPath(window.location.pathname)) return { kind: "flow" };
      return launchRoute(window.location.search) ?? loadStoredRoute() ?? { kind: "home" };
    })();
    // The two conversations are no longer pages: a link or a stored route
    // that names one opens the home page with the assistant on it.
    const view: AskView | null =
      first.kind === "analyze" || first.kind === "agent" ? first.kind : null;
    const route: Route = view ? { kind: "home" } : first;
    return { route, view };
  });
  const [route, setRoute] = useState<Route>(boot.route);
  // The floating Ask Mantua assistant: open or not, and which conversation.
  // The page offer's label when the last question was sent ("" with no
  // offer, null before any): the offer strip hides after a question.
  const [askedWith, setAskedWith] = useState<string | null>(null);
  const [askStored, setAsk] = useState<AskState>(() => {
    let stored: string | null = null;
    try {
      stored = sessionStorage.getItem(ASK_STORAGE_KEY);
    } catch {
      // No storage: the assistant simply starts closed.
    }
    const state = parseAsk(stored);
    return boot.view ? openAsk(state, boot.view) : state;
  });
  // The game selected on a league's market page, offered to the assistant.
  const [focusGame, setFocusGame] = useState<{ away: string; home: string } | null>(null);
  // The game on the home page's Featured Matchup card, offered the same way.
  const [featuredGame, setFeaturedGame] = useState<Featured | null>(null);
  useEffect(() => {
    try {
      sessionStorage.setItem(ASK_STORAGE_KEY, serializeAsk(askStored));
    } catch {
      // Storage unavailable: a reload starts with the assistant closed.
    }
  }, [askStored]);
  const isMobile = useIsMobile();
  useEffect(() => {
    const clean = stripLaunchParams(window.location.href);
    if (clean !== window.location.pathname + window.location.search + window.location.hash) {
      window.history.replaceState(null, "", clean);
    }
  }, []);
  // Private-beta front door (owner, 2026-11-26): every in-app route shows
  // the landing page until this browser has entered the access code.
  const beta = useBetaAccess();
  // PR #159 (owner, 2026-12-01): once this browser has been signed in this
  // session, signing out keeps it on the home page (its header has Log in)
  // instead of returning it to the access-code landing page.
  useEffect(() => {
    if (authenticated) markBeenIn();
  }, [authenticated]);
  const beenIn = readBeenIn();
  // Nothing an account left behind waits for the next person here: a queued
  // question, or a confirmation that was never recorded.
  useAccountEnd(authenticated ? (user?.id ?? null) : null, () => {
    dropWaiting("agent");
    dropWaiting("analyze");
    dropDeclaration(browserStorage("sessionStorage"));
  });

  // `/login` opens the login modal — after the access code, when needed.
  const [showLogin, setShowLogin] = useState(() => isLoginPath(window.location.pathname));

  // Any surface can request the login modal without prop-drilling —
  // league-page and dock gate buttons dispatch this event.
  useEffect(() => {
    const handler = () => {
      setShowLogin(true);
    };
    window.addEventListener("mantua:open-login", handler);
    return () => {
      window.removeEventListener("mantua:open-login", handler);
    };
  }, []);

  // Task 070 — the header's help button and any surface can open support
  // without prop-drilling, like the login modal.
  useEffect(() => {
    const handler = () => {
      setRoute({ kind: "support" });
    };
    window.addEventListener("mantua:open-support", handler);
    return () => {
      window.removeEventListener("mantua:open-support", handler);
    };
  }, []);

  // Task 072 — `+ Combo` on a game row and the executed card open the
  // builder / the profile without prop-drilling, like support above.
  useEffect(() => {
    const openCombos = () => {
      setRoute({ kind: "combos" });
    };
    const openProfile = () => {
      setRoute({ kind: "profile" });
    };
    window.addEventListener("mantua:open-combos", openCombos);
    window.addEventListener("mantua:open-profile", openProfile);
    return () => {
      window.removeEventListener("mantua:open-combos", openCombos);
      window.removeEventListener("mantua:open-profile", openProfile);
    };
  }, []);

  // Task 070 — keep the address bar honest for the one shareable route: the
  // public page carries its handle; leaving it returns to the root.
  useEffect(() => {
    const wanted =
      route.kind === "agent-public"
        ? agentPagePath(route.handle)
        : route.kind === "calibration"
          ? CALIBRATION_PATH
          : route.kind === "trade-preview"
            ? TRADE_PREVIEW_PATH
            : route.kind === "events"
              ? EVENTS_PATH
              : route.kind === "assistant"
                ? ASSISTANT_PATH
                : route.kind === "flow"
                  ? FLOW_PATH
                  : "/";
    if (
      window.location.pathname !== wanted &&
      (route.kind === "agent-public" ||
        route.kind === "calibration" ||
        route.kind === "trade-preview" ||
        route.kind === "events" ||
        route.kind === "assistant" ||
        route.kind === "flow" ||
        agentHandleFromPath(window.location.pathname) ||
        isWaitlistPath(window.location.pathname) ||
        isCalibrationPath(window.location.pathname) ||
        isTradePreviewPath(window.location.pathname) ||
        isEventsPath(window.location.pathname) ||
        isAssistantPath(window.location.pathname) ||
        isFlowPath(window.location.pathname) ||
        isLoginPath(window.location.pathname))
    ) {
      window.history.replaceState(null, "", wanted);
    }
  }, [route]);

  // Close-position deep-link from any positions list (profile, portfolio
  // card, market detail): open the league page with that game selected and
  // the sidebar on Sell, pre-filled with the full held balance (B7-003
  // one-click Close). `balance` is the raw 6dp holding.
  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (
        e as CustomEvent<{
          league?: string;
          eventId?: string;
          balance?: string;
          outcomeIndex?: number;
          startsAt?: number;
        }>
      ).detail;
      const place = detail.league ? leagueRoute(detail.league) : null;
      const side = detail.outcomeIndex;
      if (place && detail.eventId) {
        let amount: string | undefined;
        try {
          amount = detail.balance ? rawToHuman6(detail.balance) : undefined;
        } catch {
          amount = undefined; // unparseable balance — open on Sell without a pre-fill
        }
        setRoute({
          kind: "market",
          ...place,
          selectEventId: detail.eventId,
          // The side that is held, so the sell is of the right contract.
          ...(side === 0 || side === 1 || side === 2 ? { selectSide: side } : {}),
          ...(typeof detail.startsAt === "number" ? { selectStartsAt: detail.startsAt } : {}),
          direction: "sell",
          ...(amount ? { amount } : {}),
        });
      }
    };
    window.addEventListener("mantua:close-position", handler);
    return () => {
      window.removeEventListener("mantua:close-position", handler);
    };
  }, []);

  // A notification's row or toast opens the page it points at (the same
  // addresses a push notification opens: lib/launch-route.ts).
  useEffect(() => {
    const handler = (e: Event) => {
      const url = (e as CustomEvent<string>).detail;
      const query = typeof url === "string" && url.includes("?") ? url.slice(url.indexOf("?")) : "";
      const target = launchRoute(query);
      if (!target) return;
      if (target.kind === "agent" || target.kind === "analyze") {
        const view = target.kind;
        setAsk((s) => openAsk(s, view));
      } else setRoute(target);
    };
    window.addEventListener("mantua:open-launch-url", handler);
    return () => {
      window.removeEventListener("mantua:open-launch-url", handler);
    };
  }, []);

  // The ticket's Terms gate (task 067) opens the legal page without
  // prop-drilling, like the login modal.
  useEffect(() => {
    const handler = (e: Event) => {
      const doc = (e as CustomEvent<string>).detail;
      if (doc === "terms" || doc === "privacy" || doc === "integrity") {
        setRoute({ kind: "legal", doc });
      }
    };
    window.addEventListener("mantua:open-legal", handler);
    return () => {
      window.removeEventListener("mantua:open-legal", handler);
    };
  }, []);

  // Keep the stored route in sync so a refresh restores the current view.
  useEffect(() => {
    try {
      const sanitized = sanitizeRouteForStorage(route);
      if (sanitized) sessionStorage.setItem(ROUTE_STORAGE_KEY, JSON.stringify(sanitized));
      else sessionStorage.removeItem(ROUTE_STORAGE_KEY);
    } catch {
      // Storage unavailable (private mode etc.) — refresh just returns to home.
    }
  }, [route]);

  // PanelHeader's "New chat" button (rendered inside every panel)
  // falls back to this event when no `onNewChat` prop is wired —
  // letting any panel reset to the home menu without prop-drilling.
  useEffect(() => {
    const handler = () => {
      setRoute({ kind: "home" });
    };
    window.addEventListener("mantua:new-chat", handler);
    return () => {
      window.removeEventListener("mantua:new-chat", handler);
    };
  }, []);

  if (!ready) {
    return (
      <main className="min-h-screen bg-bg text-text flex items-center justify-center">
        <p className="text-sm text-text-dim">Loading…</p>
      </main>
    );
  }

  // Task 070 — an agent's public record is a public page, like docs.
  if (route.kind === "agent-public") {
    return (
      <PublicAgentPage
        handle={route.handle}
        onBack={() => {
          setRoute({ kind: "home" });
        }}
        onLaunch={() => {
          setRoute({ kind: "home" });
        }}
      />
    );
  }

  // Task 033 — the connected flow: its own page, behind the operator key.
  if (route.kind === "flow") {
    return (
      <Suspense fallback={<p className="p-4 text-sm text-text-dim">Loading…</p>}>
        <FlowPage
          onBack={() => {
            setRoute({ kind: "home" });
          }}
        />
      </Suspense>
    );
  }

  // Task 032 — the analytics assistant: its own page, behind the operator key.
  if (route.kind === "assistant") {
    return (
      <Suspense fallback={<p className="p-4 text-sm text-text-dim">Loading…</p>}>
        <AssistantPage
          onBack={() => {
            setRoute({ kind: "home" });
          }}
        />
      </Suspense>
    );
  }

  // Task 031 — the operator's events and alerts: its own page, behind the operator key.
  if (route.kind === "events") {
    return (
      <Suspense fallback={<p className="p-4 text-sm text-text-dim">Loading…</p>}>
        <EventsPage
          onBack={() => {
            setRoute({ kind: "home" });
          }}
        />
      </Suspense>
    );
  }

  // Task 028 — the operator's trade preview: its own page, behind the operator key.
  if (route.kind === "trade-preview") {
    return (
      <Suspense fallback={<p className="p-4 text-sm text-text-dim">Loading…</p>}>
        <TradePreviewPage
          onBack={() => {
            setRoute({ kind: "home" });
          }}
        />
      </Suspense>
    );
  }

  // Task 077 — the forecast calibration record is a public page, like docs.
  if (route.kind === "calibration") {
    return (
      <Suspense fallback={<p className="p-4 text-sm text-text-dim">Loading…</p>}>
        <CalibrationPage
          onBack={() => {
            setRoute({ kind: "home" });
          }}
        />
      </Suspense>
    );
  }

  // The private-beta front door. Everything below — home, markets, the
  // agent, the profile, the login modal — waits for the access code; the
  // route itself is kept, so a deep link opens where it was headed once
  // the code is in. The pages above (operator pages, an agent's public
  // record, calibration) and docs / legal are never held.
  const gate = betaGate({ access: beta.access, authenticated, routeKind: route.kind, beenIn });
  if (gate === "checking") {
    return (
      <main className="min-h-screen bg-bg text-text flex items-center justify-center">
        <p className="text-sm text-text-dim">Loading…</p>
      </main>
    );
  }
  if (gate === "landing") {
    return (
      <Suspense fallback={null}>
        <LandingPage
          onSubmitCode={beta.submit}
          onOpenDocs={() => {
            setRoute({ kind: "docs" });
          }}
          onOpenLegal={(doc) => {
            setRoute({ kind: "legal", doc });
          }}
        />
      </Suspense>
    );
  }

  if (route.kind === "docs") {
    return (
      <DocsPage
        onBack={() => {
          setRoute({ kind: "home" });
        }}
        onLaunch={() => {
          setRoute({ kind: "home" });
        }}
      />
    );
  }

  // Legal pages are public, standalone — reached from the home footer now.
  if (route.kind === "legal") {
    const back = () => {
      setRoute({ kind: "home" });
    };
    const launch = () => {
      setRoute({ kind: "home" });
    };
    switch (route.doc) {
      case "privacy":
        return <PrivacyPage onBack={back} onLaunch={launch} />;
      case "terms":
        return <TermsPage onBack={back} onLaunch={launch} />;
      case "integrity":
        return <MarketIntegrityPage onBack={back} onLaunch={launch} />;
    }
  }

  const walletAddress = user?.wallet?.address;

  const handleConnect = () => {
    setShowLogin(true);
  };
  // Signed out there is no Sports Agent conversation: it belongs to an
  // account, so it is neither shown nor kept for the next one.
  const ask = authenticated ? askStored : withoutAgent(askStored);

  const handleDisconnect = () => {
    // Signing out keeps the user on the home page, not the landing page.
    markBeenIn();
    setAsk(withoutAgent);
    void logout();
  };

  /** What the page behind offers the assistant (the "On this page" strip). */
  const pageContext = askContext({
    routeKind: route.kind,
    game: focusGame,
    league: route.kind === "market" ? routeLeague(route.sport, route.scheduleLeague) : null,
    featured: featuredGame ? featuredOffer(featuredGame) : null,
    authenticated,
  });
  /** Open Ask Mantua on a conversation, optionally sending it a message. */
  const openAssistant = (
    view: AskView,
    message?: string,
    spoken = false,
    source: OpenSource = "other",
  ) => {
    if (view === "agent" && !authenticated) {
      setShowLogin(true);
      return;
    }
    if (!ask.open) usage.opened(source);
    setAsk((s) => openAsk(s, view));
    if (message) say(view, message, spoken);
  };
  /** Send a conversation a message, and count it (the count, never the text). */
  const say = (view: AskView, text: string, spoken = false) => {
    setAskedWith(pageContext?.label ?? "");
    usage.message(view);
    sendToAsk(view, text, spoken);
  };

  /** Every navigation goes through here: the two conversations open the
   *  assistant over the current page instead of replacing it. */
  const go = (next: Route) => {
    if (next.kind === "analyze") openAssistant("analyze", next.question);
    else if (next.kind === "agent") openAssistant("agent", next.message, next.spoken === true);
    else setRoute(next);
  };

  /** A command that names a page: go there and get the panel out of the way. */
  const leaveChatFor = (next: Route) => {
    go(next);
    if (next.kind !== "analyze" && next.kind !== "agent") setAsk(closeAsk);
  };

  // The universal command router, fed by the assistant's one input. A
  // command only starts a mode, it never locks it: every submission
  // re-detects intent and reaches the right conversation or page.
  const handleCommand = (text: string, spoken = false) => {
    // Freemium chat (owner decision 2026-08-18): logged-out users may ask
    // the ANALYST, three questions counted by the server, but any
    // actionable command (trade, agent, portfolio…) demands login here.
    const intent = detectIntent(text);
    // One continuous thread, signed in or not: a question asked while the
    // analyst is in front is appended to it, never routed anew.
    if (continuesAnalystThread(ask.view, intent)) {
      say("analyze", text);
      return;
    }
    if (!authenticated) {
      // Browsing is free (B5-007): research, discovery, and league pages
      // open logged-out; anything that moves money asks for login.
      const browsing = new Set<Intent["kind"]>(["analyze", "discover", "market", "home"]);
      if (!intent) openAssistant("analyze", text);
      else if (browsing.has(intent.kind)) leaveChatFor(intentToRoute(intent));
      else setShowLogin(true);
      return;
    }
    if (ask.view === "agent") {
      say("agent", text, spoken);
      return;
    }
    if (intent?.kind === "agent") {
      openAssistant("agent", text, spoken);
      return;
    }
    if (intent?.kind === "position" && !intent.sport && intent.team) {
      // D-183 — a team named without a league: open the league it plays in.
      void withTeamLeague(intent).then((resolved) => {
        leaveChatFor(intentToRoute(resolved));
      });
      return;
    }
    if (intent) {
      leaveChatFor(intentToRoute(intent));
      return;
    }
    openAssistant("analyze", text);
  };

  const startResearch = () => {
    openAssistant("analyze", START_RESEARCH_PROMPT, false, "research_cta");
  };
  /** Agent management lives in the portfolio: open its Agent tab. */
  const manageAgent = () => {
    requestPortfolioTab("agent");
    setRoute({ kind: "profile" });
  };
  const homeActions: HomeActions = {
    onStartResearch: startResearch,
    onLogin: handleConnect,
    onCreateAgent: () => {
      usage.agentCreate();
      openAssistant("agent", undefined, false, "agent_card");
    },
    onManageAgent: () => {
      usage.agentManage();
      manageAgent();
    },
  };

  return (
    <>
      <EligibilityGate
        gate={eligibility.gate}
        ageThreshold={eligibility.required?.ageThreshold ?? 18}
        saving={eligibility.saving}
        error={eligibility.error}
        onConfirm={() => {
          void eligibility.confirm();
        }}
        onUnderage={() => {
          void eligibility.discloseUnderage();
        }}
        onRetry={eligibility.retry}
        onSignOut={handleDisconnect}
      />
      <SignInFlow
        open={showLogin}
        onClose={() => {
          setShowLogin(false);
        }}
      />
      <AppShell
        walletAddress={walletAddress}
        onLogin={authenticated ? undefined : handleConnect}
        onSignup={authenticated ? undefined : handleConnect}
        onDisconnect={authenticated ? handleDisconnect : undefined}
        walletSetup={
          authView({ authenticated, walletAddress }) === "wallet-setup"
            ? { status: walletSetup.status, onRetry: walletSetup.retry }
            : undefined
        }
        onOpenProfile={() => {
          setRoute({ kind: "profile" });
        }}
        // The wallet menu's "Agent & spending cap": management, in the portfolio.
        onOpenAgent={manageAgent}
        onLogoClick={() => {
          setRoute({ kind: "home" });
        }}
        onNavigate={(destination) => {
          go(navDestinationToRoute(destination));
        }}
        onQuickAction={(id) => {
          if (id === "analyze") startResearch();
          else if (id === "agent" && authenticated) manageAgent();
          else go(promptToRoute(id));
        }}
        activeSport={route.kind === "market" ? route.sport : null}
        full={fullPage(route, go, isMobile, homeActions, setFocusGame, setFeaturedGame)}
        banner={<InstallBanner />}
        // Task 075 — the home page's footer sits at the very bottom of the page.
        footer={
          route.kind === "home" ? (
            <Footer
              onOpenDocs={() => {
                setRoute({ kind: "docs" });
              }}
              onOpenLegal={(doc) => {
                setRoute({ kind: "legal", doc });
              }}
            />
          ) : undefined
        }
        left={<LeftColumn route={route} setRoute={go} />}
        right={<RightColumn route={route} setRoute={go} />}
      />
      <AskMantua
        state={ask}
        onOpen={() => {
          usage.opened("launcher");
          setAsk((s) => openAsk(s));
        }}
        onClose={() => {
          setAsk(closeAsk);
        }}
        onToggleMaximized={() => {
          setAsk(toggleMaximized);
        }}
        onView={(view) => {
          setAsk((s) => openAsk(s, view));
        }}
        showAgent={authenticated}
        accountKey={user?.id ?? "signed-out"}
        cleared={eligibility.gate === "clear"}
        onSubmit={handleCommand}
        context={contextShown(pageContext, askedWith) ? pageContext : null}
        onContext={() => {
          if (!pageContext) return;
          usage.contextUsed();
          openAssistant(pageContext.view, pageContext.prompt);
        }}
        placeholder={authenticated ? undefined : "Ask about a game, a team or a market"}
      />
    </>
  );
}

function LeftColumn({ route, setRoute }: { route: Route; setRoute: (r: Route) => void }) {
  // B6-008 — the portfolio lives inside the profile, not as standalone nav:
  // opening Profile swaps the left column to balances + assets. The asset
  // drill-down keeps it too, since it reads from it.
  if (route.kind === "profile" || route.kind === "asset") {
    return (
      <>
        <PortfolioCard />
        <AssetsCard
          onSelectAsset={(symbol) => {
            setRoute({ kind: "asset", symbol });
          }}
        />
      </>
    );
  }
  // B5-001 — everywhere else, the left column is the board: today's games
  // across the covered leagues, with the chat/panel column alongside
  // (B5-006). Browsing needs no login (B5-007).
  return (
    <Board
      onAnalyze={(question) => {
        // Open to everyone: a signed-out visitor has three questions.
        setRoute({ kind: "analyze", question });
      }}
      onOpenLeague={(sport) => {
        setRoute({ kind: "market", sport: sport.id });
      }}
      onTrade={(sport) => {
        setRoute({ kind: "market", sport: sport.id });
      }}
    />
  );
}

function RightColumn({ route, setRoute }: { route: Route; setRoute: (r: Route) => void }) {
  return (
    <Card className="flex-1 flex flex-col p-0 overflow-hidden self-stretch" style={{ padding: 0 }}>
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden">
        <RouteContent route={route} setRoute={setRoute} />
      </div>
    </Card>
  );
}

function RouteContent({ route, setRoute }: { route: Route; setRoute: (r: Route) => void }) {
  switch (route.kind) {
    // home renders as a full-screen page (see fullPage), like market /
    // agent below.
    case "home":
      return null;
    // analyze / market / discover / history / agent / public-page / support /
    // combos render as full-screen pages (see fullPage); these cases exist
    // only because the element tree is still constructed in split mode for
    // every route kind.
    case "analyze":
    case "market":
    case "discover":
    case "history":
    case "compare":
    case "public-page":
    case "support":
    case "combos":
      return null;
    case "profile":
      return <ProfileRoute setRoute={setRoute} />;
    case "asset":
      return (
        <AssetDetailPanel
          key={route.symbol}
          symbol={route.symbol}
          onClose={() => {
            setRoute({ kind: "home" });
          }}
        />
      );
    case "agent":
    case "agent-public":
      return null;
  }
}

/**
 * Full-screen routes (Polymarket-style surfaces): home, league pages, the
 * agent, and the single-panel pages (analyze, discover, history, combos).
 * Everything else keeps the two-column board + panel shell. Returning
 * undefined selects the split layout.
 */
function fullPage(
  route: Route,
  setRoute: (r: Route) => void,
  mobile: boolean,
  homeActions: HomeActions,
  onFocusGame: (game: { away: string; home: string } | null) => void,
  onFeatured: (featured: Featured | null) => void,
): React.ReactNode | undefined {
  const home = () => {
    setRoute({ kind: "home" });
  };
  switch (route.kind) {
    case "home":
      return <HomeFullPage setRoute={setRoute} actions={homeActions} onFeatured={onFeatured} />;
    case "profile":
      // Task 071 (MX-008) — on phones the profile is one tabbed page rather
      // than a stacked portfolio column above the account panel.
      return mobile ? <MobileProfileRoute setRoute={setRoute} /> : undefined;
    case "market":
      return (
        <LeaguePage
          key={`${route.sport}-${route.scheduleLeague ?? ""}-${route.selectEventId ?? ""}-${route.selectTeam ?? ""}`}
          sport={route.sport}
          initialEventId={route.selectEventId}
          initialSide={route.selectSide}
          initialStartsAt={route.selectStartsAt}
          initialTeam={route.selectTeam}
          initialDirection={route.direction}
          initialAmount={route.amount}
          initialScheduleLeague={route.scheduleLeague}
          onSelectSport={(sport) => {
            setRoute({ kind: "market", sport });
          }}
          onFocusGame={onFocusGame}
          onBack={home}
          onAgent={(message) => {
            setRoute({ kind: "agent", message });
          }}
          onViewPositions={() => {
            setRoute({ kind: "profile" });
          }}
          onBrowseHistory={(league?: string) => {
            // A schedule league names itself (a soccer competition, men's or
            // women's college basketball); the NFL is its sport.
            setRoute({ kind: "history", league: league ?? route.sport });
          }}
          onCompare={(query, league) => {
            setRoute({
              kind: "compare",
              ...(query ? { query } : {}),
              ...(league ? { league } : {}),
            });
          }}
        />
      );
    case "compare":
      return (
        <ComparePage
          key={`${route.query ?? ""}:${route.league ?? ""}`}
          initialQuery={route.query}
          initialLeague={route.league}
          onBack={home}
          onOpenGame={(eventId, side, league, startsAtSec) => {
            // D-183 — a game off the NFL opens on its own league's page.
            const place = league ? leagueRoute(league) : null;
            setRoute({
              kind: "market",
              ...(place ?? { sport: DEFAULT_SPORT }),
              selectEventId: eventId,
              selectSide: side,
              ...(place && startsAtSec !== undefined ? { selectStartsAt: startsAtSec } : {}),
            });
          }}
        />
      );
    case "history":
      return (
        <HistoryPage
          league={route.league ?? null}
          onChangeLeague={(league) => {
            setRoute({ kind: "history", ...(league ? { league } : {}) });
          }}
          onBack={home}
        />
      );
    case "discover":
      return (
        <DiscoverPage
          filters={route.filters ?? {}}
          onChangeFilters={(filters) => {
            setRoute({ kind: "discover", filters });
          }}
          onOpenGame={(league, eventId, side, startsAt) => {
            const place = leagueRoute(league);
            if (!place) return;
            setRoute({
              kind: "market",
              ...place,
              selectEventId: eventId,
              ...(side !== null ? { selectSide: side } : {}),
              // A schedule league opens on the day the game is played.
              ...(league === "nfl" ? {} : { selectStartsAt: startsAt }),
            });
          }}
          onBack={home}
          onBrowseHistory={() => {
            setRoute({ kind: "history" });
          }}
        />
      );
    case "public-page":
      return (
        <PanelPage>
          <PublicPagePanel
            onClose={home}
            onOpenPublicPage={(handle) => {
              setRoute({ kind: "agent-public", handle });
            }}
          />
        </PanelPage>
      );
    case "support":
      return (
        // Support keeps its own input on its page: its conversation is not
        // one of the assistant's two.
        <PanelPage>
          <SupportPanel onClose={home} />
          <InputBar
            onSubmit={(text) => {
              window.dispatchEvent(new CustomEvent("mantua:support-input", { detail: text }));
            }}
            placeholder="Ask support a question or describe the problem"
          />
        </PanelPage>
      );
    case "combos":
      return (
        <PanelPage>
          <Suspense fallback={<PanelLoading />}>
            <ComboBuilder
              onClose={home}
              onBrowse={() => {
                setRoute({ kind: "market", sport: DEFAULT_SPORT });
              }}
            />
          </Suspense>
        </PanelPage>
      );
    default:
      return undefined;
  }
}

/** Full-page wrapper for the panels that used to live in the right column —
 *  a centered card; each panel keeps its own header and X-close home. As
 *  wide as the home page (owner, 2026-12-10): every panel spans the same
 *  columns as the home card row, from the agent card to the combo card. */
function PanelPage({ children }: { children: React.ReactNode }) {
  return (
    <div
      data-testid="panel-page"
      className="mx-auto flex h-full w-full max-w-6xl flex-col px-3 py-3 md:px-6 md:py-6"
    >
      <Card className="flex min-h-0 flex-1 flex-col overflow-hidden" style={{ padding: 0 }}>
        {children}
      </Card>
    </div>
  );
}

/** Where a league's games are shown: its own page, or for a soccer
 *  competition and college basketball, a page inside the sport's. */
function leagueRoute(league: string): { sport: SportId; scheduleLeague?: string } | null {
  if (isSportId(league)) return { sport: league };
  if (SOCCER_LEAGUES.some((l) => l.id === league))
    return { sport: "soccer", scheduleLeague: league };
  if (league === "ncaam" || league === "ncaaw") return { sport: "ncaab", scheduleLeague: league };
  return null;
}

/** What the home page's two intelligence cards do. */
/** The league a market route shows, for the assistant: its name and
 *  whether it has markets (a schedule-only league is asked about as facts). */
function routeLeague(sport: SportId, scheduleLeague: string | undefined) {
  const competition = scheduleLeague
    ? SOCCER_LEAGUES.find((l) => l.id === scheduleLeague)
    : undefined;
  const found = getSport(sport);
  return { label: competition?.label ?? found.label, tradable: found.coverage === "launch" };
}

/** The Featured Matchup as the assistant offers it, worded as the card is. */
function featuredOffer(featured: Featured) {
  const soccer = SOCCER_LEAGUES.some((l) => l.id === featured.league);
  const [first, second] = sidesInOrder(featured, soccer);
  return {
    matchup: `${first.name} ${soccer ? "vs" : "at"} ${second.name}`,
    league: featured.displayName,
    tradable: featured.marketsEnabled,
  };
}

interface HomeActions {
  onStartResearch: () => void;
  onLogin: () => void;
  onCreateAgent: () => void;
  onManageAgent: () => void;
}

/** Home page — the Mantua Intelligence cards across the top, then Today's League
 *  Matches (every league playing today, the NFL included) and the day's
 *  Featured Matchup, one game from any league. The footer (task 075 — the one front
 *  door: docs, social and the legal links the Terms gate depends on, none
 *  of it behind login) renders via `AppShell`'s `footer` slot, at the very
 *  bottom of the page. Chat starts from the floating Ask Mantua button. */
function HomeFullPage({
  setRoute,
  actions,
  onFeatured,
}: {
  setRoute: (r: Route) => void;
  actions: HomeActions;
  onFeatured: (featured: Featured | null) => void;
}) {
  return (
    <div className="mx-auto w-full max-w-6xl px-3 py-4 md:px-6 md:py-6">
      <MantuaIntelligence {...actions} />
      <div className="mt-5 grid items-start gap-5">
        <TodayOtherLeagues
          onOpenLeague={(sport) => {
            setRoute({ kind: "market", sport: sport.id });
          }}
        />
        <FeaturedMatchup
          onFeatured={onFeatured}
          onOpenGame={(sport, eventId, scheduleLeague) => {
            setRoute({
              kind: "market",
              sport: sport.id,
              selectEventId: eventId,
              ...(scheduleLeague ? { scheduleLeague } : {}),
            });
          }}
        />
      </div>
    </div>
  );
}

/** Task 071 (MX-008) — the phone profile: positions, portfolio, agent, account as tabs. */
function MobileProfileRoute({ setRoute }: { setRoute: (r: Route) => void }) {
  const { user, logout } = usePrivy();
  return (
    <MobileProfile
      walletAddress={user?.wallet?.address}
      onOpenAgent={() => {
        setRoute({ kind: "agent" });
      }}
      onOpenPublicPage={() => {
        setRoute({ kind: "public-page" });
      }}
      onSelectAsset={(symbol) => {
        setRoute({ kind: "asset", symbol });
      }}
      onLogout={() => {
        void logout();
        setRoute({ kind: "home" });
      }}
      onClose={() => {
        setRoute({ kind: "home" });
      }}
    />
  );
}

/** Task 071 — the URL's launch target as a Route (see lib/launch-route.ts). */
function launchRoute(search: string): Route | null {
  const target: LaunchTarget | null = parseLaunchParams(search);
  if (!target) return launchedFromInstalledApp(search) ? { kind: "home" } : null;
  switch (target.kind) {
    case "market": {
      // Every league with markets (D-183): a soccer competition or college
      // basketball opens inside its sport's page, on the game's day.
      const place = leagueRoute(target.league);
      if (!place) return null;
      return {
        kind: "market",
        ...place,
        ...(target.eventId ? { selectEventId: target.eventId } : {}),
        ...(target.side !== undefined ? { selectSide: target.side } : {}),
        ...(target.startsAt !== undefined && target.league !== "nfl"
          ? { selectStartsAt: target.startsAt }
          : {}),
      };
    }
    case "discover":
      return { kind: "discover", filters: { status: "open" } };
    case "compare":
      return { kind: "compare", ...(target.query ? { query: target.query } : {}) };
    case "profile":
    case "agent":
    case "home":
      return { kind: target.kind };
  }
}

/** Profile panel wrapper — owns the Privy handles the page needs. */
function ProfileRoute({ setRoute }: { setRoute: (r: Route) => void }) {
  const { user, logout } = usePrivy();
  return (
    <ProfilePage
      walletAddress={user?.wallet?.address}
      onOpenAgent={() => {
        setRoute({ kind: "agent" });
      }}
      onOpenPublicPage={() => {
        setRoute({ kind: "public-page" });
      }}
      onLogout={() => {
        void logout();
        setRoute({ kind: "home" });
      }}
      onClose={() => {
        setRoute({ kind: "home" });
      }}
    />
  );
}

/** Where each header nav item lands in the app shell. */
function navDestinationToRoute(destination: NavDestination): Route {
  switch (destination.kind) {
    case "market":
      return { kind: "market", sport: destination.sport };
    case "agent":
      return { kind: "agent" };
    case "combos":
      return { kind: "combos" };
  }
}

function promptToRoute(id: HomePromptId): Route {
  switch (id) {
    case "analyze":
      return { kind: "analyze" };
    case "agent":
      return { kind: "agent" };
    case "combos":
      return { kind: "combos" };
  }
}

/**
 * Re-export of the pure intent matcher from `lib/chat-intent.ts`.
 * The returned `Intent` goes through `intentToRoute()` below to land
 * on a concrete `Route`.
 */
function detectIntent(text: string): Intent | null {
  return detectIntentImpl(text);
}

/**
 * D-183 — a position command that names a team but no league ("bet on the
 * Celtics"): asks the server which league the team plays in. The intent
 * comes back unchanged (the NFL's page) when the lookup finds none or fails.
 */
async function withTeamLeague(intent: Extract<Intent, { kind: "position" }>): Promise<Intent> {
  if (!intent.team) return intent;
  try {
    const res = await api.get<{ league: string }>(
      `/api/sports/team-league?team=${encodeURIComponent(intent.team)}`,
    );
    const nav = leagueNav(res.league);
    return nav ? { ...intent, ...nav } : intent;
  } catch {
    return intent;
  }
}

/**
 * Map a parsed `Intent` (from the chat NLP layer) onto a concrete
 * `Route` (what `RouteContent` knows how to render). `portfolio` lands on
 * `profile` — the profile surfaces PortfolioCard + AssetsCard.
 */
function intentToRoute(intent: Intent): Route {
  switch (intent.kind) {
    case "home":
      return { kind: "home" };
    case "agent":
      return { kind: "agent", ...(intent.message ? { message: intent.message } : {}) };
    case "portfolio":
      return { kind: "profile" };
    case "market":
      return {
        kind: "market",
        sport: intent.sport,
        ...(intent.league ? { scheduleLeague: intent.league } : {}),
      };
    case "position":
      // Land on the league's market page (NFL when no league was named or
      // found for the team); a team hint preselects that game and side
      // (T-017), and a close opens the ticket on Sell.
      return {
        kind: "market",
        sport: intent.sport ?? "nfl",
        ...(intent.league ? { scheduleLeague: intent.league } : {}),
        ...(intent.team ? { selectTeam: intent.team } : {}),
        ...(intent.action === "close" ? { direction: "sell" as const } : {}),
      };
    case "discover":
      return { kind: "discover", filters: intent.filters };
    case "analyze":
      return { kind: "analyze", ...(intent.question ? { question: intent.question } : {}) };
  }
}
