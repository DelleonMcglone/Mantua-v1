import type { FactTable } from "./fact-card.ts";

/** Short cells stay on one line; a sentence wraps inside its column. */
const LONG_CELL = 28;
const cellClass = (value: string): string =>
  value.length > LONG_CELL ? "min-w-[180px]" : "whitespace-nowrap";

/**
 * One table of facts. A wide table scrolls inside its own box, which can be
 * focused and scrolled from the keyboard, so the page never scrolls
 * sideways. The first column names the row.
 */
function Rows({ table }: { table: FactTable }) {
  return (
    <>
      <div
        role="region"
        aria-label={table.heading}
        tabIndex={0}
        className="min-w-0 overflow-x-auto"
      >
        <table className="w-full border-collapse text-[12px]" data-testid="fact-table">
          <caption className="sr-only">{table.heading}</caption>
          <thead>
            <tr className="text-[10.5px] text-text-mute">
              {table.columns.map((c) => (
                <th
                  key={c.label}
                  scope="col"
                  className={`whitespace-nowrap py-1 pr-3 font-medium last:pr-0 ${c.numeric ? "text-right" : "text-left"}`}
                >
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.rows.map((row, r) => (
              <tr key={r} className="border-t border-dashed border-border-soft align-top">
                {row.map((value, c) =>
                  c === 0 ? (
                    <th
                      key={c}
                      scope="row"
                      className={`py-1.5 pr-3 text-left font-medium ${cellClass(value)}`}
                    >
                      {value}
                    </th>
                  ) : (
                    <td
                      key={c}
                      className={`py-1.5 pr-3 last:pr-0 ${cellClass(value)} ${table.columns[c]?.numeric ? "text-right font-mono" : ""}`}
                    >
                      {value}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {table.more > 0 && (
        <p className="mt-1 text-[11px] text-text-mute">and {String(table.more)} more</p>
      )}
    </>
  );
}

export function FactTableView({ table }: { table: FactTable }) {
  const heading = "text-[11px] uppercase tracking-wider text-text-mute";
  if (table.collapsed) {
    return (
      <details className="min-w-0">
        <summary className={`cursor-pointer py-3.5 md:py-1 ${heading}`}>{table.heading}</summary>
        <Rows table={table} />
      </details>
    );
  }
  return (
    <div className="min-w-0">
      <div className={heading}>{table.heading}</div>
      <Rows table={table} />
    </div>
  );
}
