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
import { chance, contracts, counted, dollars, easternTime, sentence, text } from "./fact-words.ts";

const usdc = (raw: unknown): number | null => {
  const s = str(raw);
  return s !== null && /^\d+$/.test(s) ? Number(s) / 1e6 : null;
};

const legsOf = (v: unknown): Rec[] | null => {
  const rows = rowsOf(v, (l) => (text(l["teamName"]) === null ? null : l));
  return rows === null || rows.length !== arr(v).length ? null : rows;
};
const legTable = (legs: readonly Rec[]): FactTable[] =>
  table<Rec>(
    "Legs",
    [
      {
        label: "Leg",
        cell: (l) => {
          const team = text(l["teamName"]);
          const other = text(l["opponentName"]);
          return l["outcomeIndex"] === 2 || other === null
            ? team
            : `${team ?? ""} to beat ${other}`;
        },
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
        cell: (l) => {
          const s = num(l["kickoffAt"]);
          return s === null || s <= 0 || s > 1e11
            ? null
            : easternTime(new Date(s * 1000).toISOString());
        },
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
  const fees = comboFeeLines(quote);
  const limits = rec(data["limits"]);
  const allowed = gate["ok"] === true;
  const previewId = str(data["previewId"]);
  const why = sentences(gate["reasons"]);
  return {
    ...card(`Combo: ${counted(legs.length, "leg")}`, {
      facts: [
        ...(allowed ? [] : ["Your limits do not allow this combo.", ...why]),
        ...(fees.length === 0 ? ["The fee could not be worked out just now. Ask again."] : []),
        ...sentences(data["rationale"]),
      ],
      pairs: pairs([
        ["Stake", dollars(stake)],
        ["Combined odds", `${odds.toFixed(2)}x`],
        ["Pays if every leg wins", dollars(pays)],
        ["Combo shares", contracts(usdc(data["sharesRaw"]))],
        ...fees.map((l): readonly [string, string] => [l.label, l.value]),
      ]),
      tables: legTable(legs),
      notes: [
        num(data["fairProbabilityBps"]) === null || num(data["premiumBps"]) === null
          ? null
          : sentence(premiumLine(quote)),
        "Every leg must win for the combo to pay. Legs are priced as independent games.",
        data["deployed"] === false ? "This combo's market is not open for trading yet." : null,
        limits === null
          ? null
          : `Your limits: ${dollars(limits["maxStakeUsd"]) ?? "no figure"} a combo, ${dollars(limits["openExposureUsd"]) ?? "no figure"} of ${dollars(limits["maxOpenExposureUsd"]) ?? "no figure"} in open combos used.`,
      ],
    }),
    ...(allowed && fees.length > 0 && previewId !== null
      ? { confirm: { label: "Confirm combo", previewId } }
      : {}),
  };
};

/** `mantua_execute_combo` → what was bought. */
export const comboPlaced: FactAdapter = (data, { args }) => {
  const shares = usdc(data["sharesRaw"]);
  const hash = str(data["txHash"]);
  if (shares === null || hash === null) return null;
  return {
    ...card("Combo placed", {
      pairs: pairs([
        ["Stake", dollars(args?.["stakeUsd"])],
        ["Combo shares", contracts(shares)],
        ["Pays if every leg wins", dollars(shares)],
      ]),
      notes: ["Bought from your agent wallet after your confirm."],
    }),
    tx: { hash, explorerUrl: str(data["explorer"]) },
  };
};
