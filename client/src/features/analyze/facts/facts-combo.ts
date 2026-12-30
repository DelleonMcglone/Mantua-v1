/**
 * The combo as facts: the legs, the odds, the stake, what it pays and the
 * fee, or why it cannot be built. The fee lines are the combo ticket's own.
 * The card may offer Confirm only when every leg and the fee can be shown:
 * nobody is asked to confirm what they cannot read. Pure.
 */
import {
  comboFeeLines,
  oddsLabel,
  premiumLine,
  type ComboQuoteOk,
} from "../../combos/combo-core.ts";
import { arr, bps, num, rec, str, type Rec } from "../../visualizations/guards.ts";
import { card, pairs, rowsOf, table, type FactAdapter, type FactTable } from "./fact-card.ts";
import {
  chance,
  contracts,
  counted,
  dollars,
  easternTime,
  exactDollars,
  exactUnits,
  sentence,
  text,
} from "./fact-words.ts";
import { namedSide, type KnownNames } from "./known-names.ts";

const usdc = (raw: unknown): number | null => {
  const s = str(raw);
  return s !== null && /^\d+$/.test(s) ? Number(s) / 1e6 : null;
};

const legsOf = (v: unknown): Rec[] | null => {
  const rows = rowsOf(v, (l) => (text(l["teamName"]) === null ? null : l));
  return rows === null || rows.length !== arr(v).length ? null : rows;
};
const kickoffOf = (l: Rec): string | null => {
  const s = num(l["kickoffAt"]);
  return s === null || s <= 0 || s > 1e11 ? null : easternTime(new Date(s * 1000).toISOString());
};
/** "Harbor Gulls to beat Mesa Foxes", or null when the leg does not say what it is on. */
function legName(l: Rec): string | null {
  const team = text(l["teamName"]);
  const other = text(l["opponentName"]);
  if (team === null) return null;
  // A Draw leg names itself: "Draw (Harbor Gulls v Mesa Foxes)".
  if (l["outcomeIndex"] === 2) {
    const sides = /^Draw \((.+)\)$/.exec(team);
    return sides === null ? null : `Draw, ${sides[1]}`;
  }
  return other === null || (l["outcomeIndex"] !== 0 && l["outcomeIndex"] !== 1)
    ? null
    : `${team} to beat ${other}`;
}
const legTable = (legs: readonly Rec[]): FactTable[] =>
  table<Rec>(
    "Legs",
    [
      {
        label: "Leg",
        cell: (l) => legName(l) ?? (l["outcomeIndex"] === 2 ? "Draw" : text(l["teamName"])),
      },
      { label: "Price", numeric: true, cell: (l) => chance(l["priceBps"]) },
      {
        label: "Odds",
        numeric: true,
        cell: (l) => {
          const price = bps(l["priceBps"]);
          return price === null || price === 0 ? null : oddsLabel(price);
        },
      },
      {
        label: "Starts",
        cell: kickoffOf,
      },
    ],
    legs,
  );
const sentences = (v: unknown): string[] => arr(v).flatMap((x) => sentence(x) ?? []);

function refusal(data: Rec) {
  const why = [
    ...sentences(data["reasons"]),
    ...arr(data["violations"]).flatMap((v) => sentence(rec(v)?.["detail"]) ?? []),
  ];
  return card("No combo can be placed", {
    facts: why.length > 0 ? why : ["Mantua could not build this combo."],
    tables: legTable(legsOf(data["legs"]) ?? []),
  });
}

/** The ticket's fee lines, which round to the cent, with their amounts to the last digit. */
function exactFees(quote: ComboQuoteOk): [string, string | null][] {
  const stake = BigInt(quote.stakeRaw);
  const fee = BigInt(quote.fee.feeUsdcRaw);
  const usd = (raw: string | null): string | null => {
    const n = exactUnits(raw);
    return n === null ? null : `$${n}`;
  };
  const exact: Readonly<Partial<Record<string, string | null>>> = {
    Position: usd((stake - fee).toString()),
    Fee: usd(fee.toString()),
    Total: usd(stake.toString()),
    "Same legs as separate tickets": `${usd(quote.separateTicketsFeeUsdcRaw) ?? ""} fee`,
  };
  return comboFeeLines(quote).map((l) => [l.label, exact[l.label] ?? l.value]);
}

/** `mantua_build_combo` → the ticket to confirm, or why there is none. */
export const comboPreview: FactAdapter = (data) => {
  if (data["ok"] === false) return refusal(data);
  const legs = legsOf(data["legs"]);
  const stake = usdc(data["stakeRaw"]);
  const pays = usdc(data["potentialPayoutRaw"]);
  const odds = num(data["combinedOdds"]);
  const gate = rec(data["gate"]);
  if (
    data["ok"] !== true ||
    legs === null ||
    legs.length === 0 ||
    stake === null ||
    pays === null ||
    odds === null ||
    gate === null
  )
    return null;
  // The parts read below are the server's own quote; a damaged one throws and is "unreadable".
  const quote = data as unknown as ComboQuoteOk;
  const fees = exactFees(quote);
  const limits = rec(data["limits"]);
  const allowed = gate["ok"] === true;
  // The server buys only on a market it has: one that is open, or that this combo opens.
  const state = data["marketState"];
  const open = data["deployed"] === true && (state === null || state === "OPEN");
  const readable = legs.every((l) => legName(l) !== null && kickoffOf(l) !== null);
  const previewId = str(data["previewId"]);
  const why = sentences(gate["reasons"]);
  return {
    ...card(`Combo: ${counted(legs.length, "leg")}`, {
      facts: [
        ...(allowed ? [] : ["Your limits do not allow this combo.", ...why]),
        ...(open ? [] : ["This combo's market is not open for trading, so it cannot be placed."]),
        ...(readable
          ? []
          : [
              "Mantua could not name every game in this combo, so it cannot be confirmed. Ask again.",
            ]),
        ...(fees.length === 0 ? ["The fee could not be worked out just now. Ask again."] : []),
        ...sentences(data["rationale"]),
      ],
      pairs: pairs([
        ["Stake", `$${exactUnits(data["stakeRaw"]) ?? ""}`],
        ["Combined odds", `${odds.toFixed(2)}x`],
        ["Pays if every leg wins", `$${exactUnits(data["potentialPayoutRaw"]) ?? ""}`],
        ["Combo shares", exactUnits(data["sharesRaw"])],
        ...fees,
      ]),
      tables: legTable(legs),
      notes: [
        num(data["fairProbabilityBps"]) === null || num(data["premiumBps"]) === null
          ? null
          : sentence(premiumLine(quote)),
        "Every leg must win for the combo to pay. Legs are priced as independent games.",
        limits === null
          ? null
          : `Your limits: ${dollars(limits["maxStakeUsd"]) ?? "no figure"} a combo, ${dollars(limits["openExposureUsd"]) ?? "no figure"} of ${dollars(limits["maxOpenExposureUsd"]) ?? "no figure"} in open combos used.`,
      ],
    }),
    ...(allowed && open && readable && fees.length > 0 && previewId !== null
      ? { confirm: { label: "Confirm combo", previewId } }
      : {}),
  };
};

/** The legs of a placed combo: its own, else those it was quoted with, else those asked for. */
function placedLegs(data: Rec, quoted: readonly unknown[], args: Rec, names?: KnownNames) {
  const known = legsOf(data["legs"]) ?? legsOf(quoted) ?? [];
  if (known.length > 0) return legTable(known);
  return table<Rec>(
    "Legs",
    [
      {
        label: "Leg",
        cell: (l) => namedSide(names, l["providerEventId"], l["outcomeIndex"])?.line ?? null,
      },
    ],
    rowsOf(args["legs"], (l) =>
      namedSide(names, l["providerEventId"], l["outcomeIndex"]) === null ? null : l,
    ) ?? [],
  );
}

/** `mantua_execute_combo` → what was bought. */
export const comboPlaced: FactAdapter = (data, { args = {}, names }) => {
  const quoted = names?.combos.get((str(data["marketId"]) ?? "").toLowerCase());
  const stake = exactUnits(data["stakeRaw"]) ?? exactUnits(quoted?.stakeRaw) ?? null;
  const shares = usdc(data["sharesRaw"]);
  const hash = str(data["txHash"]);
  if (shares === null || hash === null) return null;
  return {
    ...card("Combo placed", {
      pairs: pairs([
        ["Stake", exactDollars(args["stakeUsd"]) ?? (stake === null ? null : `$${stake}`)],
        ["Combo shares", contracts(shares)],
        ["Pays if every leg wins", dollars(shares)],
      ]),
      tables: placedLegs(data, quoted?.legs ?? [], args, names),
      notes: ["Bought from your agent wallet after your confirm."],
    }),
    tx: { hash, explorerUrl: str(data["explorer"]) },
  };
};
