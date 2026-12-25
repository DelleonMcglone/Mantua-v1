import { ErrorBoundary } from "@/components/ErrorBoundary.tsx";
import { PortfolioChangeSection } from "./PortfolioChangeSection.tsx";
import { shown, spoken, type Preview, type Section } from "./preview-core.ts";

/**
 * Task 028 — the preview's sections in the server's order. Each section is
 * a labelled region; each number is a term and value pair whose value
 * carries a screen-reader label with its source; each warning starts with
 * the word "Warning", so colour is never the only signal. Money at risk
 * and maximum loss are shown at the same weight as expected value. When the
 * server sends a portfolio change it follows the recorded sections, apart
 * from them.
 */
export function PreviewSections({ p }: { p: Preview }) {
  const change = p.portfolioChange;
  return (
    <div className="space-y-4">
      {p.callNotice && (
        <p
          role="note"
          aria-label="Mantua's call"
          className="rounded-md border border-border-soft border-l-4 bg-bg-elev px-3 py-2 text-sm text-text"
        >
          <strong>Note:</strong> {p.callNotice}
        </p>
      )}
      {p.changes.length > 0 && (
        <section
          aria-labelledby="pv-changes"
          className="rounded-md border border-border-soft px-3 py-2"
        >
          <h2 id="pv-changes" className="text-sm font-semibold">
            What changed since the last preview
          </h2>
          <ul className="mt-1 list-disc pl-5 text-sm">
            {p.changes.map((c) => (
              <li key={c.key}>
                {c.label}: {String(c.before ?? "—")} → {String(c.after ?? "—")}
              </li>
            ))}
          </ul>
        </section>
      )}
      {p.sections.map((s, k) => (
        <SectionView
          key={s.id}
          s={s}
          n={k + 1}
          extra={
            s.id === "size"
              ? change && change.status !== "pending"
                ? change.optimizer
                : null
              : null
          }
        />
      ))}
      {change && (
        // it is extra: whatever goes wrong in it, the preview and its confirmation stay
        <ErrorBoundary key={p.id} label="Portfolio change" onClose={() => undefined}>
          <PortfolioChangeSection c={change} />
        </ErrorBoundary>
      )}
    </div>
  );
}

function SectionView({ s, n, extra }: { s: Section; n: number; extra: string | null }) {
  // plan B2: the optimizer's one line, where the size already is
  const notes = extra === null ? s.notes : [...s.notes, extra];
  const head = `pv-${s.id}`;
  return (
    <section
      aria-labelledby={head}
      data-section={s.id}
      className="rounded-md border border-border-soft px-3 py-3"
    >
      <h2 id={head} className="text-[15px] font-semibold">
        {n}. {s.title}
      </h2>
      {s.warnings.length > 0 && (
        <ul className="mt-2 space-y-1">
          {s.warnings.map((w) => (
            <li key={w} className="border-l-4 border-border-soft pl-2 text-sm text-text">
              <strong>Warning:</strong> {w}
            </li>
          ))}
        </ul>
      )}
      {s.numbers.length > 0 && (
        <dl className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
          {s.numbers.map((x) => (
            <div
              key={x.key}
              className="flex justify-between gap-3 border-b border-border-soft py-1"
            >
              <dt className="text-text-dim">{x.label}</dt>
              <dd aria-label={spoken(x)} data-number={x.key} className="tabular-nums text-right">
                {shown(x)}
                <span className="ml-1 text-xs text-text-mute">({x.source.task})</span>
              </dd>
            </div>
          ))}
        </dl>
      )}
      {notes.length > 0 && (
        <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-text-dim">
          {notes.map((t) => (
            <li key={t} className={t === extra ? "wrap-anywhere" : undefined}>
              {t}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
