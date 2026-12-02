import { binRows, forecastRows, provenanceRows } from "./forecast-record-rows.ts";
import { Section } from "./PublicAgentTables.tsx";
import type { PublicAgent } from "./reputation-core.ts";

/**
 * Task 107 (D-143, roadmap P2.3) — the forecast record on the public page:
 * how well the owner's forecasts scored, against what, from which model
 * versions and sources, with every outcome and the sentences that say what
 * the numbers cannot show. Rendered apart from the trading ledger so a
 * reader never mistakes a forecast score for money made.
 */

const TONE = { up: "text-green", down: "text-red", flat: "text-text" } as const;
const TH = "font-medium py-1";

export function ForecastRecord({ agent }: { agent: PublicAgent }) {
  const f = agent.forecasts;
  const bins = binRows(f);
  return (
    <Section
      title="Forecast record (not a trading record)"
      note={`${String(f.sample.records)} ledger row(s), ${String(f.sample.views)} view(s). Scored on settled pregame views; nothing is filtered by outcome.`}
    >
      <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-[13px]">
        {forecastRows(f).map((r) => (
          <div key={r.label} className="contents">
            <dt className="text-text-dim">{r.label}</dt>
            <dd className={`text-right font-mono ${TONE[r.tone ?? "flat"]}`}>{r.value}</dd>
          </div>
        ))}
      </dl>
      {bins.length > 0 && (
        <table className="mt-3 w-full text-[13px]">
          <thead className="text-[11px] uppercase tracking-wider text-text-mute">
            <tr>
              <th className={`text-left ${TH}`}>Predicted band</th>
              <th className={`text-right ${TH}`}>n</th>
              <th className={`text-right ${TH}`}>Mean predicted</th>
              <th className={`text-right ${TH}`}>Observed</th>
              <th className={`text-right ${TH}`}>Predicted − observed</th>
            </tr>
          </thead>
          <tbody>
            {bins.map((b) => (
              <tr key={b.band} className="border-t border-border-soft">
                <td className="py-1.5">{b.band}</td>
                <td className="py-1.5 text-right font-mono">{b.n}</td>
                <td className="py-1.5 text-right font-mono">{b.predicted}</td>
                <td className="py-1.5 text-right font-mono">{b.observed}</td>
                <td className="py-1.5 text-right font-mono">{b.gap}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <dl className="mt-3 grid grid-cols-1 gap-y-1 text-[12px] text-text-dim">
        {provenanceRows(f).map((r) => (
          <div key={r.label} className="flex gap-2">
            <dt className="shrink-0">{r.label}:</dt>
            <dd className="font-mono break-all">{r.value}</dd>
          </div>
        ))}
      </dl>
      <ul className="mt-3 list-disc pl-5 text-[12px] text-text-dim">
        {f.limitations.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </Section>
  );
}
