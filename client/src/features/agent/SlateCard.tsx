import type { ReactNode } from "react";
import {
  assessmentTone,
  gapLabel,
  hasKalshi,
  hasPolymarket,
  isResearchAssessment,
  kickoffShort,
  pctOf,
  priorityTone,
  referenceLabel,
  timeShort,
  type SlateResult,
  type Tone,
} from "./slate-card-core.ts";

/**
 * Task 110 — the slate intelligence card (spec §2): header, bottom line,
 * a like-for-like table, the top matchups worth researching, the other
 * games in a line each, live and completed games apart, the takeaway and
 * contextual follow-ups. `chips` renders the follow-up buttons (the chat
 * owns the send path); `analyzeChip` renders one per top matchup.
 */
export function Tag({ tone, children }: { tone: Tone; children: ReactNode }) {
  const cls =
    tone === "warn"
      ? "bg-yellow/15 text-yellow"
      : tone === "up"
        ? "bg-green/15 text-green"
        : tone === "down"
          ? "bg-red/15 text-red"
          : "bg-chip text-text-mute";
  return (
    <span className={`rounded-[3px] px-1.5 py-0.5 font-mono text-[10px] uppercase ${cls}`}>
      {children}
    </span>
  );
}

export function SlateCard({
  slate,
  chips,
  analyzeChip,
  researchChip,
}: {
  slate: SlateResult;
  chips: ReactNode;
  analyzeChip: (matchup: string) => ReactNode;
  /** Task 112 — rendered for Research further / Audit forecast matchups. */
  researchChip?: (matchup: string) => ReactNode;
}) {
  const h = slate.header;
  const poly = hasPolymarket(slate);
  const kalshi = hasKalshi(slate);
  const edge = h.gapName === "edge";
  return (
    <div className="flex flex-col gap-3" data-testid="slate-card">
      <div>
        <div className="text-[13px] font-semibold">
          {h.title} · {h.dateLabel}
        </div>
        <div className="mt-0.5 text-[11px] text-text-mute">
          Data checked {timeShort(h.dataCheckedAt)} · {String(h.counts.scheduled)} scheduled ·{" "}
          {String(h.counts.live)} live · {String(h.counts.completed)} completed · Mantua markets
          open: {String(h.mantuaMarketsOpen)}
          {h.kickoffFilter ? ` · ${h.kickoffFilter}` : ""}
          {poly ? ` · Polymarket matched: ${String(h.polymarketMatched ?? 0)}` : ""}
          {kalshi ? ` · Kalshi matched: ${String(h.kalshiMatched ?? 0)}` : ""}
        </div>
      </div>

      <p className="text-[13px] leading-relaxed text-text">
        <span className="font-semibold">Bottom line. </span>
        {slate.bottomLine}
      </p>

      {slate.overview.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-[12px]" data-testid="slate-table">
            <thead>
              <tr className="text-left text-[10.5px] uppercase tracking-wider text-text-mute">
                <th className="py-1 pr-2 font-medium">Matchup</th>
                <th className="py-1 pr-2 font-medium">Kickoff</th>
                <th className="py-1 pr-2 font-medium">Favourite</th>
                <th className="py-1 pr-2 text-right font-medium">Ref %</th>
                <th className="py-1 pr-2 text-right font-medium">Mantua %</th>
                <th className="py-1 pr-2 text-right font-medium">
                  {edge ? "Disagreement" : "Gap"}
                </th>
                {poly && <th className="py-1 pr-2 text-right font-medium">Poly %</th>}
                {poly && <th className="py-1 pr-2 text-right font-medium">Gap vs Poly</th>}
                {kalshi && <th className="py-1 pr-2 text-right font-medium">Kalshi %</th>}
                {kalshi && <th className="py-1 pr-2 text-right font-medium">Gap vs Kalshi</th>}
                <th className="py-1 font-medium">Priority</th>
              </tr>
            </thead>
            <tbody>
              {slate.overview.map((r) => (
                <tr key={r.providerEventId} className="border-t border-dashed border-border-soft">
                  <td className="py-1.5 pr-2 font-medium">{r.matchup}</td>
                  <td className="py-1.5 pr-2 text-text-dim">{kickoffShort(r.kickoffUtc)}</td>
                  <td className="py-1.5 pr-2">
                    {r.favorite ?? "—"}
                    {r.referenceSource && (
                      <span className="ml-1 text-[10px] text-text-mute">
                        {referenceLabel(r.referenceSource)}
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 pr-2 text-right font-mono">{pctOf(r.referenceBps)}</td>
                  <td className="py-1.5 pr-2 text-right font-mono">{pctOf(r.mantuaBps)}</td>
                  <td className="py-1.5 pr-2 text-right font-mono">{gapLabel(r.gapPoints)}</td>
                  {poly && (
                    <td
                      className="py-1.5 pr-2 text-right font-mono"
                      title={r.polymarket?.note ?? ""}
                    >
                      {r.polymarket ? pctOf(r.polymarket.bps) : "—"}
                      {r.polymarket?.live && (
                        <span className="ml-1 text-[9.5px] uppercase text-text-mute">live</span>
                      )}
                    </td>
                  )}
                  {poly && (
                    <td className="py-1.5 pr-2 text-right font-mono">
                      {gapLabel(r.polymarket?.gapPoints ?? null)}
                    </td>
                  )}
                  {kalshi && (
                    <td className="py-1.5 pr-2 text-right font-mono" title={r.kalshi?.note ?? ""}>
                      {r.kalshi ? pctOf(r.kalshi.bps) : "—"}
                    </td>
                  )}
                  {kalshi && (
                    <td className="py-1.5 pr-2 text-right font-mono">
                      {gapLabel(r.kalshi?.gapPoints ?? null)}
                    </td>
                  )}
                  <td className="py-1.5">
                    {r.priority ? <Tag tone={priorityTone(r.priority)}>{r.priority}</Tag> : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-1 text-[10.5px] text-text-mute">
            Same team on both sides. Book = sportsbook line, vig removed — a reference, not an
            executable Mantua price.{" "}
            {edge
              ? "Model disagreement = Mantua's model − reference, in points, the same calculation for every game. It is not an edge."
              : "Gap = Mantua − reference, in points."}
            {poly &&
              " Poly = Polymarket mid, read free from its public API; Gap vs Poly = Mantua − Polymarket. A game live on Polymarket shows its price but no gap."}
            {kalshi &&
              " Kalshi = the mid of Kalshi's yes bid and ask, read free from its public API; Gap vs Kalshi = Mantua − Kalshi."}
            {(poly || kalshi) &&
              " Like with like: a venue in play is compared with Mantua's in-play estimate in the live list below, never with a pregame line."}
          </div>
        </div>
      )}

      {slate.topMatchups.length > 0 && (
        <div className="flex flex-col gap-2">
          <div className="text-[11px] uppercase tracking-wider text-text-mute">
            Worth researching
          </div>
          {slate.topMatchups.map((t) => (
            <div
              key={t.providerEventId}
              className="rounded-sm border border-border-soft px-3 py-2.5 text-[12.5px]"
              data-testid="slate-top-matchup"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">
                  {t.matchup} — {t.label}
                </span>
                <span className="flex gap-1">
                  {t.priority && <Tag tone={priorityTone(t.priority)}>{t.priority}</Tag>}
                  {t.assessment && <Tag tone={assessmentTone(t.assessment)}>{t.assessment}</Tag>}
                </span>
              </div>
              <ul className="mt-1.5 flex flex-col gap-0.5 text-text-dim">
                <li>
                  <span className="text-text-mute">Market · </span>
                  {t.marketLine}
                </li>
                <li>
                  <span className="text-text-mute">Mantua · </span>
                  {t.mantuaLine}
                </li>
                {t.polymarketLine && (
                  <li>
                    <span className="text-text-mute">Polymarket · </span>
                    {t.polymarketLine}
                  </li>
                )}
                {t.kalshiLine && (
                  <li>
                    <span className="text-text-mute">Kalshi · </span>
                    {t.kalshiLine}
                  </li>
                )}
                {t.whyDisagree.length > 0 && (
                  <li>
                    <span className="text-text-mute">Why the models disagree · </span>
                    {t.whyDisagree.join("; ")}
                  </li>
                )}
                <li>
                  <span className="text-text-mute">What to verify · </span>
                  {t.whatToVerify}
                </li>
              </ul>
              {t.researchPlan && t.researchPlan.length > 0 && (
                <div
                  className="mt-1.5 text-[11px] text-text-mute"
                  data-testid="slate-research-plan"
                >
                  <span className="uppercase tracking-wider">Research plan · </span>
                  {t.researchPlan.map((s) => s.question).join(" · ")}
                  {" — checked against Mantua, Polymarket and Kalshi data."}
                </div>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                {analyzeChip(t.matchup)}
                {researchChip && isResearchAssessment(t.assessment)
                  ? researchChip(t.matchup)
                  : null}
              </div>
            </div>
          ))}
        </div>
      )}

      {slate.otherGames.length > 0 && (
        <details className="text-[12px]">
          <summary className="cursor-pointer text-[11px] uppercase tracking-wider text-text-mute">
            Other games · {String(slate.otherGames.length)}
          </summary>
          <ul className="mt-1.5 flex flex-col gap-1 text-text-dim">
            {slate.otherGames.map((g) => (
              <li key={g.providerEventId}>
                <span className="font-medium text-text">{g.matchup}</span> · {g.line}
              </li>
            ))}
          </ul>
        </details>
      )}

      {(slate.live.length > 0 || slate.completed.length > 0) && (
        <div className="text-[12px]">
          <div className="text-[11px] uppercase tracking-wider text-text-mute">
            Live and completed — listed apart from the pregame table
          </div>
          <ul className="mt-1.5 flex flex-col gap-1 text-text-dim">
            {[...slate.live, ...slate.completed].map((g) => (
              <li key={g.providerEventId} className="flex flex-wrap items-center gap-2">
                <Tag tone={g.status === "live" ? "up" : "neutral"}>{g.status}</Tag>
                <span className="font-medium text-text">{g.matchup}</span>
                <span className="font-mono">{g.score}</span>
                {g.status === "live" && typeof g.mantuaHomeBps === "number" && (
                  <span className="font-mono text-[11px] text-text-mute" data-testid="live-compare">
                    home · Mantua {pctOf(g.mantuaHomeBps)}
                    {g.polymarket
                      ? ` · Polymarket ${pctOf(g.polymarket.bps)}${
                          g.polymarket.gapPoints === null
                            ? ""
                            : ` (${gapLabel(g.polymarket.gapPoints)})`
                        }`
                      : ""}
                    {g.kalshi
                      ? ` · Kalshi ${pctOf(g.kalshi.bps)}${
                          g.kalshi.gapPoints === null ? "" : ` (${gapLabel(g.kalshi.gapPoints)})`
                        }`
                      : ""}
                  </span>
                )}
              </li>
            ))}
          </ul>
          {slate.live.length > 0 && (
            <div className="mt-1 text-[10.5px] text-text-mute">{slate.live[0]?.note}</div>
          )}
        </div>
      )}

      <div className="rounded-sm border border-border-soft px-3 py-2.5 text-[12.5px]">
        <div className="text-[11px] uppercase tracking-wider text-text-mute">Slate takeaway</div>
        <ul className="mt-1 flex flex-col gap-0.5 text-text-dim">
          <li>
            <span className="text-text-mute">Where to focus · </span>
            {slate.takeaway.focus}
          </li>
          <li>
            <span className="text-text-mute">What could change the read · </span>
            {slate.takeaway.couldChange}
          </li>
          <li>
            <span className="text-text-mute">What to do next · </span>
            {slate.takeaway.nextStep}
          </li>
        </ul>
      </div>

      {chips}

      <details className="text-[10.5px] text-text-mute">
        <summary className="cursor-pointer">How to read this</summary>
        <ul className="mt-1 flex list-disc flex-col gap-0.5 pl-4">
          {slate.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}
