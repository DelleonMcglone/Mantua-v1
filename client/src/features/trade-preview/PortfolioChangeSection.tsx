import { exactUsd, readAt, rowValue, type PortfolioChange } from "./preview-core.ts";

/**
 * Plan B2 — what the trade would do to the paper portfolio, beside the
 * portfolio as it is and beside no action, as the server sent it. It stands
 * after the recorded sections, says when it was read, and is not part of
 * what is confirmed. What the server could not read is "unavailable" with
 * the reason; the screen computes nothing.
 */
export function PortfolioChangeSection({ c }: { c: PortfolioChange }) {
  return (
    <section
      aria-labelledby="pv-portfolio-change"
      data-portfolio-change={c.status}
      className="rounded-md border border-border-soft px-3 py-3"
    >
      <h2 id="pv-portfolio-change" className="text-[15px] font-semibold">
        Portfolio change
      </h2>
      <p className="mt-1 text-xs text-text-dim">
        Paper portfolio{c.status === "pending" ? "" : `, read at ${readAt(c.asOf)}`}. For
        information: it is not part of the order you confirm.
      </p>
      {c.status === "pending" ? (
        <p role="status" className="mt-2 text-sm">
          Reading the paper portfolio. You can confirm without waiting for it.
        </p>
      ) : c.status === "unavailable" ? (
        <p className="mt-2 text-sm wrap-anywhere">
          <strong>Unavailable:</strong> {c.reason}
        </p>
      ) : (
        <Figures c={c} />
      )}
    </section>
  );
}

function Figures({ c }: { c: Extract<PortfolioChange, { status: "available" }> }) {
  const cell = "py-1 pl-3 text-right tabular-nums";
  return (
    <>
      {c.responses.length > 0 && (
        <ul className="mt-2 space-y-1">
          {c.responses.map((r) => (
            <li key={r} className="border-l-4 border-border-soft pl-2 text-sm wrap-anywhere">
              <strong>Warning:</strong> risk policy response in force, {r}
            </li>
          ))}
        </ul>
      )}
      <div
        className="mt-2 overflow-x-auto"
        role="group"
        aria-label="Portfolio change figures"
        tabIndex={0}
      >
        <table className="w-full text-sm">
          <caption className="sr-only">
            The paper portfolio with this trade, as it is now, and with no action
          </caption>
          <thead>
            <tr className="border-b border-border-soft text-text-dim">
              <th scope="col" className="py-1 text-left font-normal">
                Figure
              </th>
              <th scope="col" className={`${cell} font-normal`}>
                Proposed
              </th>
              <th scope="col" className={`${cell} font-normal`}>
                Current
              </th>
              <th scope="col" className={`${cell} font-normal`}>
                No action
              </th>
            </tr>
          </thead>
          <tbody>
            {c.rows.map((r) => (
              <tr key={r.key} data-change-row={r.key} className="border-b border-border-soft">
                <th scope="row" className="py-1 text-left font-normal text-text-dim">
                  {r.label}
                </th>
                <td className={cell}>{rowValue(r, r.proposed)}</td>
                <td className={cell}>{rowValue(r, r.current)}</td>
                <td className={cell}>{rowValue(r, r.noAction)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h3 className="mt-3 text-sm font-semibold">
        Paper portfolio now: {exactUsd(c.ledger.equityUsd)} in {c.accounts} account
        {c.accounts === 1 ? "" : "s"}
      </h3>
      <dl aria-label="What the paper portfolio is made of" className="mt-1 text-sm">
        {c.ledger.parts.map((x) => (
          <div key={x.name} className="flex justify-between gap-3 py-0.5">
            <dt className="text-text-dim">{x.name}</dt>
            <dd className="tabular-nums">{exactUsd(x.usd)}</dd>
          </div>
        ))}
      </dl>
      <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm wrap-anywhere">
        {c.tradeoffs.map((t) => (
          <li key={t.topic}>{t.text}</li>
        ))}
      </ul>
      <ul className="mt-2 list-disc space-y-0.5 pl-5 text-sm text-text-dim wrap-anywhere">
        <li>Cost of the trade used here: {exactUsd(c.change.addedCostUsd)}.</li>
        {c.notes.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
    </>
  );
}
