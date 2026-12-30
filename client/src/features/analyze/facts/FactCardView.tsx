import type { ReactNode } from "react";
import { FactTableView } from "./FactTableView.tsx";
import type { FactCard } from "./fact-card.ts";

/** Said in place of a result that cannot be read. */
export function UnreadableFacts() {
  return (
    <p data-testid="fact-unreadable" className="text-[12px] text-text-mute">
      Mantua could not show this result.
    </p>
  );
}

/** Rows, sentences, tables and notes, without a frame or a title. */
export function FactBody({ card }: { card: FactCard }) {
  return (
    <>
      {card.pairs.length > 0 && (
        <dl className="text-[12.5px]">
          {card.pairs.map((p) => (
            <div
              key={p.label}
              className="flex justify-between gap-3 border-b border-dashed border-border-soft py-1.5 last:border-b-0"
            >
              <dt className="min-w-0 text-text-dim">{p.label}</dt>
              <dd className="m-0 min-w-0 max-w-[65%] break-words text-right">{p.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {card.facts.length === 1 ? (
        <p className="text-[12.5px] leading-relaxed break-words">{card.facts[0]}</p>
      ) : (
        card.facts.length > 1 && (
          <ul className="flex list-disc flex-col gap-1 pl-4 text-[12.5px] leading-relaxed">
            {card.facts.map((f, i) => (
              <li key={`${String(i)}-${f}`} className="break-words">
                {f}
              </li>
            ))}
          </ul>
        )
      )}
      {card.tables.map((t, i) => (
        <FactTableView key={`${String(i)}-${t.heading}`} table={t} />
      ))}
      {card.notes.length > 0 && (
        <div className="flex flex-col gap-0.5 text-[11px] leading-snug text-text-mute">
          {card.notes.map((n) => (
            <span key={n}>{n}</span>
          ))}
        </div>
      )}
    </>
  );
}

/**
 * One tool result in full: what was found, in words, as label and value
 * rows and as tables. Every value is drawn as text.
 */
export function FactCardView({ card, children }: { card: FactCard; children?: ReactNode }) {
  return (
    <section
      data-testid="fact-card"
      aria-label={card.title}
      className="flex min-w-0 flex-col gap-2.5 rounded-md border border-border-soft bg-bg-elev p-3.5"
    >
      <h3 className="text-[13px] font-semibold leading-snug break-words">{card.title}</h3>
      <FactBody card={card} />
      {children}
    </section>
  );
}
