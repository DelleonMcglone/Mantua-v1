import type { ReactNode } from "react";
import { Tag } from "./SlateCard.tsx";
import {
  assessmentTone,
  gapLabel,
  type ResearchDossier,
  type ResearchedQuestion,
} from "./slate-card-core.ts";

/**
 * Task 112 — the research dossier: "Research further" made into something
 * the reader can see done. One block per open question with what each
 * free read showed (Mantua's tables, Polymarket, Kalshi), whether the
 * question is answered, partial or still open. Nothing here is a
 * forecast change or a trade.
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
}: {
  dossier: ResearchDossier;
  chips: ReactNode;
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
        {dossier.questions.length === 1 ? "" : "s"} · reads from Mantua&apos;s tables, Polymarket
        and Kalshi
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
