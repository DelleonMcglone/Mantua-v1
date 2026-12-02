import type { ReactNode } from "react";
import { Tag } from "./SlateCard.tsx";
import {
  assessmentTone,
  gapLabel,
  type PaidOption,
  type ResearchDossier,
  type ResearchedQuestion,
} from "./slate-card-core.ts";

/**
 * Task 112 — the research dossier: "Research further" made into something
 * the reader can see done. One block per open question with what each
 * free read showed (Mantua's tables, Polymarket, Kalshi), whether the
 * question is answered, partial or still open, and the payable x402
 * services that could settle the rest — each with its price, offered as a
 * chip the chat turns into a paid call the model states the cost of.
 * Nothing here is a forecast change or a trade.
 */
function statusTone(s: ResearchedQuestion["status"]) {
  return s === "answered" ? "up" : s === "partial" ? "warn" : "down";
}

function sourceTone(source: string) {
  return source === "Mantua" || source === "Mantua pool" ? "neutral" : "up";
}

export function ResearchDossierCard({
  dossier,
  chips,
  payChip,
}: {
  dossier: ResearchDossier;
  chips: ReactNode;
  /** Renders the "pay to check" chip for one payable service. */
  payChip: (option: PaidOption, question: string) => ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3" data-testid="research-dossier-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-[13px] font-semibold">Research dossier · {dossier.matchup}</div>
        <span className="flex items-center gap-1">
          <Tag tone={assessmentTone(dossier.assessment)}>{dossier.assessment}</Tag>
          <span className="font-mono text-[11px] text-text-mute">
            gap {gapLabel(dossier.gapPoints)}
          </span>
        </span>
      </div>
      <div className="text-[11px] text-text-mute">
        {String(dossier.questions.length)} open question
        {dossier.questions.length === 1 ? "" : "s"} · free reads from Mantua&apos;s tables,
        Polymarket and Kalshi · nothing paid
        {dossier.paidServicesAvailable
          ? " · payable x402 services listed where free data cannot settle it"
          : " · paid services unavailable in this environment"}
      </div>

      {dossier.questions.map((q) => (
        <div
          key={q.question}
          className="rounded-sm border border-border-soft px-3 py-2.5 text-[12.5px]"
          data-testid="research-question"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-semibold">{q.question}</span>
            <Tag tone={statusTone(q.status)}>{q.status}</Tag>
          </div>
          <div className="mt-0.5 text-[11px] text-text-mute">{q.why}</div>
          {q.findings.length > 0 && (
            <ul className="mt-1.5 flex flex-col gap-1 text-text-dim">
              {q.findings.map((f) => (
                <li key={`${f.source}:${f.label}`} className="flex flex-col gap-0.5">
                  <span className="flex items-center gap-1.5">
                    <Tag tone={f.ok ? sourceTone(f.source) : "down"}>{f.source}</Tag>
                    <span className="text-text-mute">{f.label}</span>
                  </span>
                  <span>{f.summary}</span>
                </li>
              ))}
            </ul>
          )}
          {q.paidOptions.length > 0 && (
            <div className="mt-2">
              <div className="text-[10.5px] uppercase tracking-wider text-text-mute">
                Payable sources (x402, Arc)
              </div>
              <ul className="mt-1 flex flex-col gap-1">
                {q.paidOptions.map((o) => (
                  <li key={o.url} className="flex flex-wrap items-center gap-2 text-text-dim">
                    <span className="font-medium text-text">{o.name}</span>
                    <span className="font-mono text-[11px] text-text-mute">{o.price} per call</span>
                    {payChip(o, q.question)}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {q.status !== "answered" && q.paidOptions.length === 0 && (
            <div className="mt-1.5 text-[10.5px] text-text-mute">
              {dossier.paidServicesAvailable
                ? "No payable marketplace service matched this question."
                : "A payable marketplace service would be the next source; none is reachable here."}
            </div>
          )}
        </div>
      ))}

      {chips}

      <details className="text-[10.5px] text-text-mute">
        <summary className="cursor-pointer">How to read this</summary>
        <ul className="mt-1 flex list-disc flex-col gap-0.5 pl-4">
          {dossier.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}
