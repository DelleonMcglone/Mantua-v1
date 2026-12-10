import { VizFrame, Marker } from "./VizFrame.tsx";
import { pct, pp } from "./viz-format.ts";
import type { ModelComparison as Viz, ModelRole } from "./visualization-types-models.ts";

/** What each row is, in the words beside it. */
const ROLE_MARK: Record<ModelRole, string> = {
  baseline: "baseline, a reference",
  production: "production model",
  score: "shown as the Mantua score",
  model: "model, not a price",
  blend: "display only",
};

const ROLE_COLOR: Record<ModelRole, string> = {
  baseline: "var(--text-dim)",
  production: "var(--accent-2)",
  score: "var(--accent-2)",
  model: "var(--accent-2)",
  blend: "var(--agent)",
};

/**
 * Task 119 — one game's probability by model (specification §6.2): the
 * sportsbook consensus as the baseline, the model the analysis serves
 * with its version and role, and the blend when the result carries one.
 * Each row writes its number and its gap to the baseline. It opens
 * collapsed: the probability bar above already shows the same sources
 * for both teams.
 */
export function ModelComparison({ viz }: { viz: Viz }) {
  return (
    <VizFrame viz={viz}>
      <details data-testid="model-comparison">
        <summary className="cursor-pointer text-[12px] text-accent">
          Show or hide the models
        </summary>
        <ul className="m-0 mt-2.5 flex list-none flex-col gap-2.5 p-0">
          {viz.rows.map((r) => (
            <li key={r.role} className="flex flex-col gap-1" data-model-role={r.role}>
              <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-text-dim">
                <span className="min-w-0 break-words">{r.label}</span>
                <Marker tone={r.role === "production" ? "accent" : "neutral"}>
                  {ROLE_MARK[r.role]}
                </Marker>
                {r.version ? (
                  <span className="min-w-0 break-all font-mono text-[10.5px] text-text-mute">
                    version {r.version}
                  </span>
                ) : null}
              </div>
              <div
                role="img"
                aria-label={`${r.label}: ${viz.outcome} ${pct(r.bps)}${
                  r.gapPoints === null ? "" : `, ${pp(r.gapPoints)} against the baseline`
                }`}
                className="flex items-center gap-2"
              >
                <span className="flex h-2.5 min-w-0 flex-1 overflow-hidden rounded-full bg-chip">
                  <span
                    className="h-full"
                    style={{ width: `${String(r.bps / 100)}%`, background: ROLE_COLOR[r.role] }}
                  />
                </span>
                <span className="w-[46px] shrink-0 text-right font-mono text-[12px] font-semibold text-text">
                  {pct(r.bps)}
                </span>
                <span
                  data-testid="model-gap"
                  className="w-[62px] shrink-0 text-right font-mono text-[11px] text-text-dim"
                >
                  {r.gapPoints === null ? "baseline" : pp(r.gapPoints)}
                </span>
              </div>
            </li>
          ))}
        </ul>
        {viz.withheld.length > 0 ? (
          <ul
            data-testid="model-withheld"
            className="m-0 mt-2.5 flex list-none flex-col gap-1 p-0 text-[11.5px] text-text-dim"
          >
            {viz.withheld.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        ) : null}
      </details>
    </VizFrame>
  );
}
