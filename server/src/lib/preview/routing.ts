/**
 * Plan B3 — simulated routing of a confirmed trade preview. SIMULATION ONLY:
 * the router and the executor of `external-exec-sim` run against one simulated
 * venue made here from the book recorded with the preview. Nothing reaches a
 * venue, the ledger or the paper engine, and it replaces neither the paper
 * order (Task 027) nor a chat paper trade (Task 109).
 *
 * One run for each confirmed preview, kept in the database order log under
 * the preview's id:
 *  - A run is started only by a preview whose first decision is "confirmed"
 *    and that has not expired. A run that exists is read back from its log,
 *    whatever the preview's state is by then; it is never decided again.
 *  - Deciding takes turns (`TURN`, a named lease all instances share). The
 *    account is read inside the turn and counts what earlier runs bought
 *    (`routing-account.ts`), and the order is logged before the turn ends, so
 *    two runs never use one room under a limit. The lease outlasts any
 *    preview, and no order is sent after its preview's expiry: a process that
 *    was held up cannot send on a turn it has lost. If it died just after it
 *    logged a send, and the database recorded that after the expiry, the send
 *    counts for nobody, and neither does one closed by "not sent". One rule
 *    (`databaseUnsent`) says so for other runs and when the run is finished,
 *    so what is counted is what can still fill.
 *  - Only a routed plan reaches the executor: a new order comes from
 *    `intentsFor` alone, a resumed one from the log that it was written to.
 *  - A simulated venue lives in memory, so a process that dies takes it with
 *    it. The next call makes the same venue again from the same recorded book
 *    and starting cash, and gives it the order that was logged as sent, as of
 *    when it was: the simulator gives the same order and the same fills, with
 *    the same ids, and the log takes each once. So no order stays of unknown
 *    fate, and no stop or write-off is needed to free one.
 *  - Instances that work on one run at once write to one log: the one that
 *    comes second at a place starts again from the log (`LogConflict`), as
 *    does one whose write failed (`LogFailure`), a bounded number of times.
 *  - The simulated venue starts with the paper equity, because the simulator
 *    takes the risk policy's limits as shares of the starting cash and the
 *    preview's own check takes them of equity. What may be spent is bounded
 *    apart from it: the router is given the free cash.
 *  - Every wait ends: the database's by the pool's limits, the simulated
 *    venue's at once, and the whole call at `LIMIT_MS` and at most two
 *    `GRACE_MS` more, counted from the request. From `LIMIT_MS` on nothing
 *    more is written, so the turn is given back with the answer. Only a write
 *    that is still out keeps it, since it may yet land: then other runs are
 *    told to try again until it is answered, or the lease ends, two minutes
 *    after the turn began. A decision takes about 135 answers of the database
 *    one after the other: from about 150 ms each it cannot be made in time.
 *    A call that gave up is finished by the next one.
 *  - Times are of two clocks. Expiry and the lease are read on the server
 *    that runs, a late send on the database's. The server's may be at most
 *    `COMMIT_GRACE_MS` (order-log-db.ts) behind the database's, less what a
 *    slow commit takes; further behind, two runs can use the same room.
 */

import { randomUUID } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import type { DB } from "../../db/client.ts";
import { venueBookSnapshots } from "../../db/schema/venue-data-books.ts";
import { getSpec } from "../contract-spec/store.ts";
import { paramsFor, scheduleAt, type FeeParams } from "../costs/schedule.ts";
import { versionsOf } from "../costs/store.ts";
import {
  createSimulatedVenue,
  Executor,
  fold,
  gatherVenueInputs,
  intentsFor,
  levelsFromBook,
  LogConflict,
  LogFailure,
  route,
  toMicro,
  type ExecEvent,
  type ExecLogStore,
  type ExecState,
  type SimulatedVenue,
} from "../external-exec-sim/index.ts";
import { databaseUnsent, databaseLog } from "../external-exec-sim/order-log-db.ts";
import { drizzleLeaseStore } from "../job-lease.ts";
import { MAX_STALE_MS } from "../market-intel/compare.ts";
import { storedComparisonLoader } from "../market-intel/loader.ts";
import { legOf, type ContractTerms } from "../market-intel/terms.ts";
import { makeBook } from "../venue-data/book.ts";
import { level } from "../venue-data/units.ts";
import { routingAccount, RUN_PREFIX } from "./routing-account.ts";
import { finished, inPlainWords, NOT_ROUTED, runView, type RoutingRun } from "./routing-view.ts";
import type { SourceSnapshot } from "./sources.ts";
import { decisionsOf, getPreview } from "./store.ts";
import type { Preview } from "./types.ts";

/** The one venue there is. The id says it is simulated; the prices are the recorded venue's. */
const SOURCE_VENUE = "polymarket";
export const SIM_VENUE = "sim-polymarket";
/** The best levels the simulated venue is given: with one fill a level, it bounds a run's rows. */
const MAX_LEVELS = 100;
/** Longer than a preview is valid (60 s), so a turn cannot pass on while its order may still be sent. */
export const TURN = { name: "sim-routing", ttlMs: 120_000 } as const;
/** How long a call waits for its turn, how long it may work, and how long after that it is answered. */
const TURN_WAIT_MS = 5_000;
export const LIMIT_MS = 20_000;
const GRACE_MS = 1_000;
/** How often one call goes on after another writer, or a failed write, and after a pass that did not finish. */
const MAX_FAULTS = 20;
const MAX_PASSES = 5;

/** For tests: a log that fails, a venue with scripted faults. Production gives none. */
export interface RoutingHooks {
  log?: (l: ExecLogStore) => ExecLogStore;
  venue?: (v: SimulatedVenue) => void;
  limitMs?: number;
}

export type RoutingAnswer =
  | { status: "ran"; run: RoutingRun }
  /** Nothing was run and nothing was logged. */
  | { status: "refused"; reason: string }
  /** Another call has the turn, or this one ran out of time: ask again. */
  | { status: "busy"; reason: string }
  | { status: "unknown"; reason: string };

type Stored = NonNullable<Awaited<ReturnType<typeof getPreview>>>;
/** A call's turn at deciding, and how many of its writes have no answer yet. */
interface Turn {
  holder: string;
  held: boolean;
  writing: number;
}
interface Work {
  db: DB;
  p: Preview;
  src: SourceSnapshot;
  runId: string;
  log: ExecLogStore;
  hooks: RoutingHooks;
  turn: Turn;
  /** When the request came, on the process's own clock. */
  started: number;
  /** Whether the call's time is up: nothing is written from then on. */
  late: () => boolean;
}

/** Between two steps of a decision. The caller of `decide` reads the clock again and answers "busy". */
function inTime(w: Pick<Work, "late">): void {
  if (w.late()) throw new LogFailure(new Error("the time of the call is up"));
}
/** The log, closed for writing when the call's time is up: a call that gave up leaves nothing behind it. */
const closing = (l: ExecLogStore, late: () => boolean, turn: Turn): ExecLogStore => ({
  ...l,
  append: async (...a) => {
    inTime({ late });
    turn.writing += 1;
    try {
      await l.append(...a);
    } finally {
      turn.writing -= 1;
    }
  },
});

const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
const runIdOf = (previewId: string): string => `${RUN_PREFIX}${previewId}`;

/** The stored run of a preview; `run` is null when there is none. Null: no such preview. */
export async function storedRouting(
  db: DB,
  previewId: string,
): Promise<{ run: RoutingRun | null } | null> {
  const s = await getPreview(db, previewId);
  if (!s) return null;
  const events = await databaseLog(runIdOf(s.preview.id), db.$client).readAll();
  return { run: runView(s.preview, s.sources, events) };
}

/** Why a run may not be started from this preview now, or null. */
async function notStartable(db: DB, s: Stored, marketIntel: boolean): Promise<string | null> {
  const first = (await decisionsOf(db, s.preview.id)).at(0);
  if (!first) return "the trade preview was not confirmed";
  if (first.decision !== "confirmed") return `the trade preview was already ${first.decision}`;
  if (Date.now() >= s.frozen.expiresAt)
    return "the trade preview has expired: make a new one and confirm it";
  if (!marketIntel)
    return "the market intelligence switch is off, and routing needs it to check the contract";
  if (!Number.isInteger(s.preview.input.size)) return "only whole contracts can be routed";
  if (s.sources.contract.venue !== SOURCE_VENUE)
    return `no simulated venue exists for ${s.sources.contract.venue}`;
  return null;
}

type Asks = ReturnType<typeof levelsFromBook>["asks"];

/**
 * The asks recorded with the preview, or why they cannot be used.
 * @param started a run already made from this book is finished on it, also when it was set aside since
 */
async function recordedAsks(
  w: Work,
  started: boolean,
): Promise<{ asks: Asks } | { reason: string }> {
  const { bookSnapshotId } = w.src.ids;
  if (bookSnapshotId === null) return { reason: "no book was recorded with the preview" };
  const t = venueBookSnapshots;
  const row = (
    await w.db
      .select()
      .from(t)
      .where(
        and(
          eq(t.id, bookSnapshotId),
          eq(t.venue, SOURCE_VENUE),
          eq(t.contractId, w.p.input.contractId),
          started ? undefined : isNull(t.quarantinedAt),
        ),
      )
  ).at(0);
  if (!row) return { reason: "the book recorded with the preview is not usable" };
  const asks = (row.asks as unknown[]).map((r) =>
    Array.isArray(r) && typeof r[0] === "string" && typeof r[1] === "string"
      ? level(r[0], r[1])
      : null,
  );
  const whole = asks.filter((l) => l !== null);
  // A level left out would change the price.
  if (whole.length < asks.length)
    return { reason: "a level of the recorded book could not be read" };
  return { asks: levelsFromBook(makeBook([], whole)).asks.slice(0, MAX_LEVELS) };
}

/** The venue's fee rules for the contract at a time, or why there are none. */
async function feesAt(
  w: Work,
  at: number,
): Promise<{ params: FeeParams; version: number } | { reason: string }> {
  const spec = await getSpec(w.db, w.p.input.contractId, at);
  const ref = spec?.spec.trading.feeScheduleRef;
  const v = scheduleAt(await versionsOf(w.db, SOURCE_VENUE), at);
  if (!v) return { reason: "no fee schedule is in force" };
  const f = paramsFor(v, ref?.status === "known" ? ref.value : null);
  return f.ok ? { params: f.params, version: v.version } : { reason: f.reason };
}

/** The simulated venue of a run. `at` holds its clock while a logged order is given to it again. */
function venueOf(
  w: Work,
  o: { asks: Asks; fees: { params: FeeParams; version: number }; cashMicro: bigint },
): { venue: SimulatedVenue; clock: { at: number | null } } {
  const clock: { at: number | null } = { at: null };
  const venue = createSimulatedVenue({
    venueId: SIM_VENUE,
    clock: { now: () => clock.at ?? Date.now() },
    feeParams: o.fees.params,
    feeScheduleRef: `${SOURCE_VENUE} fee schedule v${String(o.fees.version)}`,
    // How long the venue takes to settle is not known: no bound is set on it and no figure uses it.
    settlementMs: 0,
    quoteTtlMs: Math.max(0, w.p.expiresAt - Date.now()),
    startingCashMicro: o.cashMicro,
  });
  venue.setBook(w.p.input.contractId, [], o.asks);
  w.hooks.venue?.(venue);
  return { venue, clock };
}

const executorOf = (w: Work, venue: SimulatedVenue): Promise<Executor> =>
  Executor.open({
    clock: { now: () => Date.now() },
    log: w.log,
    // Every executor of a run is given the same full list: the one simulated venue.
    venues: [venue],
    venueAllowlist: [SIM_VENUE],
    // One order of the preview's size. The risk policy's limits apply beside these.
    limits: {
      maxOrderNotionalMicro: null,
      maxOpenOrders: 1,
      maxOpenNotionalMicro: null,
      maxPositionContracts: BigInt(w.p.input.size),
    },
    maxAttempts: 3,
    // The venue is in this process: a request lands at once.
    landingWindowMs: 1_000,
  });

/** The terms of the previewed contract as market intelligence reads them now, or why it is refused. */
async function termsOf(
  w: Work,
  now: number,
): Promise<{ terms: ContractTerms; gameId: string } | { reason: string }> {
  const spec = await getSpec(w.db, w.p.input.contractId, now);
  if (!spec || spec.version !== w.src.ids.specVersion)
    return { reason: "the contract's rules changed since the preview" };
  const id = spec.spec.identity;
  const outcome = legOf({
    spec: spec.spec,
    league: null,
    outcomes: null,
    leg: null,
    settlementCurrency: null,
    expiryMs: null,
    startsAtMs: null,
  });
  if (id.marketKind !== "moneyline" || outcome === null || id.canonicalGameId === null)
    return { reason: "only a contract on one team winning can be routed" };
  const found = await storedComparisonLoader(w.db)(
    { gameId: id.canonicalGameId, outcome, side: "buy", sizeContracts: w.p.input.size },
    [SOURCE_VENUE],
    now,
  );
  const aside = found?.setAside?.find((c) => c.contractId === w.p.input.contractId);
  if (aside) return { reason: `the contract cannot be used: ${aside.reasons.join("; ")}` };
  const c = found?.contracts.find((x) => x.terms.spec.identity.contractId === w.p.input.contractId);
  if (!c) return { reason: "the contract is not among the game's stored contracts" };
  const stale = c.feedStaleReasons ?? [];
  if (stale.length > 0) return { reason: `the market's data is not current: ${stale.join("; ")}` };
  return { terms: c.terms, gameId: id.canonicalGameId };
}

/** Write one event of the run itself, not the executor's. */
const add = (w: Work, e: ExecEvent, after: number): Promise<void> =>
  w.log.append(e, after, {}).catch((x: unknown) => {
    throw x instanceof LogConflict ? x : new LogFailure(x);
  });

/**
 * Decide the run: route once, log the answer and send the routed order. Called
 * in the turn only, on a log without a decision.
 * @returns why nothing could be decided (nothing is logged then), or null
 */
async function decide(w: Work, events: readonly ExecEvent[], s: ExecState): Promise<string | null> {
  const { contractId, kind, limitPrice, size } = w.p.input;
  const at = Date.now();
  const received = w.src.ids.bookReceivedAt;
  if (received === null || at - received > MAX_STALE_MS)
    return "the book recorded with the preview is too old";
  const limit = kind === "limit" ? limitPrice : w.src.executable.worstPrice;
  if (limit === null) return "the preview has no price to route within";
  const book = await recordedAsks(w, false);
  if ("reason" in book) return book.reason;
  const fees = await feesAt(w, at);
  if ("reason" in fees) return fees.reason;
  const contract = await termsOf(w, at);
  if ("reason" in contract) return contract.reason;
  inTime(w);
  const account = await routingAccount(
    w.db,
    w.p.id,
    w.p.input.accountId,
    contract.gameId,
    fees.params,
    at,
  );
  if (!account.ok) return account.reason;
  inTime(w);
  // A run that stopped after its starting cash was logged goes on with that cash.
  const cashMicro = s.baselines.get(SIM_VENUE)?.cashMicro ?? account.equityMicro;
  const { venue } = venueOf(w, { asks: book.asks, fees, cashMicro });
  const terms = new Map([[SIM_VENUE, contract.terms]]);
  const { inputs } = await gatherVenueInputs([venue], contractId, terms);
  const now = Date.now();
  const d = route(
    {
      // The operator's key was checked by the route; nobody else can start a simulated run.
      user: { id: "operator", eligible: true },
      venueAllowlist: [SIM_VENUE],
      contractId,
      asked: contract.terms,
      exposure: account.exposure,
      side: "buy",
      qty: BigInt(size),
      limitPriceMicro: toMicro(limit),
      now,
      venues: inputs.map((v) => ({ ...v, freeCashMicro: account.freeMicro })),
      maxQuoteAgeMs: 5_000,
      maxSlippageMicro: null,
      maxSettlementMs: null,
      allowPartial: true,
      minFillQty: 1n,
      minSplitBenefitMicro: 0n,
    },
    { now: () => Date.now() },
  );
  if (d.kind === "no_trade") {
    const why = d.reasons.filter((r) => r.stage !== "decision").at(-1);
    const said = d.reasons.at(-1)?.detail ?? d.code;
    const more =
      account.ownFilled > 0
        ? `; the paper order of this preview has already filled ${String(account.ownFilled)} contracts, and they are counted`
        : "";
    const reason =
      d.code === "exposure_limit" || d.code === "exposure_unknown" || d.code === "no_usable_venue"
        ? `${said}: ${why?.detail ?? d.code}${more}`
        : said;
    await add(w, { type: "blocked", key: NOT_ROUTED, reason, at: now }, events.length);
    return null;
  }
  const e = await executorOf(w, venue);
  await e.init();
  for (const i of intentsFor(d, w.runId, true))
    await e.submit({ ...i, validUntil: Math.min(i.validUntil, w.p.expiresAt) });
  return null;
}

/** Finish the orders a log holds: the venue is made again, then asked. */
async function finish(w: Work, events: readonly ExecEvent[], s: ExecState): Promise<string | null> {
  const orders = [...s.orders.values()];
  const base = s.baselines.get(SIM_VENUE);
  const at = Math.max(...orders.map((o) => o.attemptedAt)) || Date.now();
  const book = await recordedAsks(w, true);
  if ("reason" in book) return book.reason;
  const fees = await feesAt(w, at);
  if ("reason" in fees) return fees.reason;
  const unsent = await databaseUnsent(w.runId, w.db.$client);
  const lost = orders.find((o) => o.attemptOpen && unsent.has(o.key));
  if (lost) {
    // Its venue went with the process that wrote it, and it is not given to a new one.
    await add(w, { type: "not_sent", key: lost.key, at: Date.now() }, events.length);
    return null;
  }
  const { venue, clock } = venueOf(w, {
    asks: book.asks,
    fees,
    cashMicro: base?.cashMicro ?? 0n,
  });
  for (const o of orders) {
    const sent =
      !unsent.has(o.key) &&
      o.attempts > 0 &&
      (o.status !== "not_placed" || o.inDoubt || o.attemptOpen);
    if (!sent) continue;
    const { key, contractId, side, qty, limitPriceMicro, tif } = o.intent;
    clock.at = o.attemptedAt;
    await venue.submitOrder({ clientOrderId: key, contractId, side, qty, limitPriceMicro, tif });
    clock.at = null;
  }
  const e = await executorOf(w, venue);
  for (const o of orders) await e.submit(o.intent);
  await e.reconcile();
  return null;
}

async function drive(w: Work, s: Stored, marketIntel: boolean): Promise<RoutingAnswer> {
  const lease = drizzleLeaseStore(w.db);
  const { turn } = w;
  const took = (): number => performance.now() - w.started;
  let faults = 0;
  let passes = 0;
  for (;;) {
    const events = await w.log.readAll();
    const state = fold(events);
    const orders = state.orders.size > 0;
    const run = runView(w.p, w.src, events);
    if (run && (finished(state) || passes >= MAX_PASSES)) return { status: "ran", run };
    if (w.late())
      return { status: "busy", reason: "the simulated run took too long: ask again to finish it" };
    try {
      if (orders) {
        passes += 1;
        const why = await finish(w, events, state);
        if (why !== null)
          return { status: "refused", reason: `the run cannot be finished: ${why}` };
        continue;
      }
      const why = await notStartable(w.db, s, marketIntel);
      if (why !== null) return { status: "refused", reason: why };
      if (!(await lease.acquire(TURN.name, turn.holder, new Date(), TURN.ttlMs))) {
        if (took() > TURN_WAIT_MS)
          return { status: "busy", reason: "another simulated run is being decided: try again" };
        await wait(100);
        continue;
      }
      turn.held = true;
      try {
        const now = await w.log.readAll();
        const again = fold(now);
        if (again.orders.size === 0 && again.blocked.length === 0) {
          const no = await decide(w, now, again);
          if (no !== null) return { status: "refused", reason: no };
        }
      } finally {
        // If it cannot be given back it ends by itself.
        turn.held = false;
        await lease.release(TURN.name, turn.holder).catch(() => undefined);
      }
    } catch (e) {
      if (!(e instanceof LogConflict || e instanceof LogFailure)) throw e;
      faults += 1;
      if (faults > MAX_FAULTS) throw e;
      await wait(10 * faults);
    }
  }
}

/**
 * Run the simulated routing of a preview, or give the run it has.
 * @param db the Drizzle client
 * @param previewId the preview. The caller has authenticated the operator
 * @param marketIntel whether contract comparison is switched on for the operator
 * @param hooks tests only
 */
export async function runRouting(
  db: DB,
  previewId: string,
  marketIntel: boolean,
  hooks: RoutingHooks = {},
): Promise<RoutingAnswer> {
  const started = performance.now();
  const limit = hooks.limitMs ?? LIMIT_MS;
  const late = (): boolean => performance.now() - started > limit;
  const turn: Turn = { holder: randomUUID(), held: false, writing: 0 };
  const work = async (): Promise<RoutingAnswer> => {
    const s = await getPreview(db, previewId);
    if (!s) return { status: "unknown", reason: `unknown trade preview ${previewId}` };
    const runId = runIdOf(s.preview.id);
    const log = databaseLog(runId, db.$client);
    const w: Work = {
      db,
      p: s.preview,
      src: s.sources,
      runId,
      log: closing(hooks.log ? hooks.log(log) : log, late, turn),
      hooks,
      turn,
      started,
      late,
    };
    const a = await drive(w, s, marketIntel);
    return a.status === "refused" ? { ...a, reason: inPlainWords(w.p, w.src, a.reason) } : a;
  };
  let timer: NodeJS.Timeout | undefined;
  const gaveUp = new Promise<RoutingAnswer>((resolve) => {
    const answer = (): void => {
      resolve({ status: "busy", reason: "the simulated run took too long: ask again" });
    };
    timer = setTimeout(() => {
      // Nothing more is written from here on, so the turn is given back, unless a write is still
      // out: it may yet land, and the next run would not have counted it.
      if (!turn.held || turn.writing > 0) answer();
      else {
        timer = setTimeout(answer, GRACE_MS);
        drizzleLeaseStore(db).release(TURN.name, turn.holder).then(answer, answer);
      }
    }, limit + GRACE_MS);
  });
  try {
    return await Promise.race([work(), gaveUp]);
  } finally {
    clearTimeout(timer);
  }
}
