import { leagueLabel } from "@/features/markets/sports.ts";
import { ExternalLink } from "lucide-react";
import {
  bookLabel,
  cents,
  costLabel,
  feeSourceLinks,
  marketLinkLabel,
  PLATFORM_COLOR,
  priceTimeLabel,
  usd,
  volumeLabel,
  type GameComparison,
  type PlatformMarket,
} from "./aggregator-core.ts";

const TH = "px-3 py-2 text-left text-[11px] font-medium uppercase tracking-wide text-text-mute";
const TD = "px-3 py-3 align-top text-[12.5px] text-text";

function PlatformName({ p }: { p: PlatformMarket }) {
  return (
    <span className="inline-flex items-center gap-2 font-semibold">
      <span
        aria-hidden
        className="h-2 w-2 shrink-0 rounded-full"
        style={{ background: PLATFORM_COLOR[p.platform] }}
      />
      {p.label}
    </span>
  );
}

/**
 * The same team's market on every platform, side by side: price, book,
 * fee (and whether its rates were confirmed), the all-in cost of the stake,
 * liquidity, volume, when the price was read and the way to the market. A platform with no market or no read still has its
 * row, saying which.
 */
export function ComparisonTable({
  game,
  stakeUsd,
  now,
  onOpenMantua,
}: {
  game: GameComparison;
  stakeUsd: number;
  now: number;
  onOpenMantua: () => void;
}) {
  return (
    <div className="overflow-x-auto rounded-md border border-border-soft bg-panel-solid">
      <table data-testid="comparison-table" className="w-full min-w-[980px] border-collapse">
        <caption className="sr-only">
          {game.side === "draw" ? "The Draw" : `${game.team} to win`}, compared across Mantua,
          Polymarket and Kalshi
        </caption>
        <thead>
          <tr className="border-b border-border-soft">
            <th scope="col" className={TH}>
              Platform
            </th>
            <th scope="col" className={TH}>
              Price
            </th>
            <th scope="col" className={TH}>
              Bid / ask
            </th>
            <th scope="col" className={TH}>
              Fee
            </th>
            <th scope="col" className={TH}>
              Cost for {usd(stakeUsd, 0)}
            </th>
            <th scope="col" className={TH}>
              Liquidity
            </th>
            <th scope="col" className={TH}>
              Volume
            </th>
            <th scope="col" className={TH}>
              Market
            </th>
          </tr>
        </thead>
        <tbody>
          {game.platforms.map((p) =>
            p.status === "ok" ? (
              <tr
                key={p.platform}
                data-testid={`platform-${p.platform}`}
                data-status="ok"
                className="border-b border-border-soft last:border-b-0"
              >
                <th scope="row" className={`${TD} text-left`}>
                  <PlatformName p={p} />
                  <div className="mt-1 text-[11px] font-normal text-text-mute">
                    {p.live ? "in play · " : ""}
                    {priceTimeLabel(p, now)}
                  </div>
                </th>
                <td className={TD}>
                  <span data-testid="price" className="font-mono text-[15px] font-semibold">
                    {cents(p.priceBps)}
                  </span>
                  <div className="mt-1 max-w-[150px] text-[11px] text-text-mute">
                    {p.priceBasis}
                  </div>
                </td>
                <td className={`${TD} font-mono`} data-testid="book">
                  {bookLabel(p)}
                </td>
                <td className={`${TD} max-w-[230px]`} data-testid="fee">
                  <span className="text-text-dim">{p.fee.rule}</span>
                  {(!p.fee.ratesConfirmed || p.fee.caveat) && (
                    <div data-testid="fee-caveat" className="mt-1 text-[11px] text-amber">
                      {p.fee.ratesConfirmed ? "Not fully confirmed" : "Unconfirmed rates"}
                      {p.fee.caveat ? `: ${p.fee.caveat}` : "."}
                    </div>
                  )}
                  {feeSourceLinks(p.fee).length > 0 && (
                    <div data-testid="fee-source" className="mt-1 text-[11px] text-text-mute">
                      {p.fee.ratesConfirmed ? "Source: " : "Rates from (not read first-hand): "}
                      {feeSourceLinks(p.fee).map((s, i) => (
                        <span key={s.href}>
                          {i > 0 ? ", " : ""}
                          <a
                            href={s.href}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="break-all text-accent hover:underline"
                          >
                            {s.text}
                          </a>
                        </span>
                      ))}
                    </div>
                  )}
                </td>
                <td className={TD} data-testid="cost">
                  <CostCell p={p} />
                </td>
                <td className={`${TD} font-mono`} data-testid="liquidity">
                  {usd(p.liquidityUsd, 0)}
                </td>
                <td className={`${TD} font-mono`} data-testid="volume">
                  {volumeLabel(p.volume)}
                </td>
                <td className={TD}>
                  {p.platform === "mantua" ? (
                    <button
                      type="button"
                      data-testid="open-mantua"
                      onClick={onOpenMantua}
                      className="font-medium text-accent hover:underline cursor-pointer"
                    >
                      Open on Mantua
                    </button>
                  ) : (
                    <a
                      href={p.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
                    >
                      {marketLinkLabel(p, leagueLabel(game.league ?? "nfl"))}
                      <ExternalLink className="h-3 w-3" aria-hidden />
                    </a>
                  )}
                </td>
              </tr>
            ) : (
              <tr
                key={p.platform}
                data-testid={`platform-${p.platform}`}
                data-status={p.status}
                className="border-b border-border-soft last:border-b-0"
              >
                <th scope="row" className={`${TD} text-left`}>
                  <PlatformName p={p} />
                </th>
                <td colSpan={7} className={`${TD} text-text-dim`}>
                  {p.status === "no_market" ? "No market found. " : "Unavailable. "}
                  <span className="text-text-mute">{p.note}</span>
                </td>
              </tr>
            ),
          )}
        </tbody>
      </table>
    </div>
  );
}

function CostCell({ p }: { p: Extract<PlatformMarket, { status: "ok" }> }) {
  const c = costLabel(p.cost);
  if (!c || !p.cost.available) {
    return (
      <span className="text-text-dim">
        Unavailable
        <span className="block text-[11px] text-text-mute">
          {p.cost.available ? "" : p.cost.reason}
        </span>
      </span>
    );
  }
  return (
    <>
      <span className="font-mono font-semibold">{c.total}</span>
      <span className="text-text-dim"> incl. {c.fee} fee</span>
      <div className="mt-1 font-mono text-[11.5px] text-text-dim">
        {p.cost.contracts.toLocaleString("en-US", { maximumFractionDigits: 2 })} contracts at{" "}
        {c.perContract} each, all in
      </div>
      <div className="mt-1 max-w-[210px] text-[11px] text-text-mute">
        Worked at the {p.cost.priceBasis}. {p.cost.note}
      </div>
    </>
  );
}
