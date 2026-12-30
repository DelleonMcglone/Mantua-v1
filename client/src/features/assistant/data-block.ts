/**
 * The figures behind an operator answer, as the server sends them: markdown
 * tables, each under a bold line naming its tool and result. Read into
 * headings, tables and plain lines so the page can draw real tables; every
 * cell stays text. Pure.
 */
import type { FactTable } from "../analyze/facts/fact-card.ts";

export type DataPart = { kind: "text"; text: string } | { kind: "table"; table: FactTable };

const isRow = (line: string): boolean => /^\|.*\|$/.test(line);
const isRule = (line: string): boolean => isRow(line) && /^[|\s:-]+$/.test(line);

/** The cells of "| a | b\|c |". */
const cells = (line: string): string[] =>
  line
    .slice(1, -1)
    .split(/(?<!\\)\|/)
    .map((c) => c.trim().replaceAll("\\|", "|"));

/** "**pnl** (R1)" → "pnl (R1)". */
const plain = (line: string): string => line.replaceAll("**", "");

/**
 * @param markdown the block as sent
 * @returns its parts in order; a line that is no table is kept as text
 */
export function dataParts(markdown: string): DataPart[] {
  const lines = markdown.split("\n").map((l) => l.trim());
  const out: DataPart[] = [];
  let source = "";
  let heading = "Figures";
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line === "") continue;
    if (isRow(line) && isRule(lines[i + 1] ?? "")) {
      const columns = cells(line).map((label) => ({ label }));
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && isRow(lines[i])) {
        const row = cells(lines[i]);
        rows.push(columns.map((_, c) => row[c] ?? ""));
        i += 1;
      }
      i -= 1;
      out.push({ kind: "table", table: { heading, columns, rows, more: 0, collapsed: false } });
      continue;
    }
    // The line over a table names it, and is drawn with it: the tool and
    // result in bold, or one of that result's lists ("rows:").
    const bold = line.startsWith("**");
    if (bold) source = plain(line);
    const next = lines.slice(i + 1).find((l) => l !== "");
    if ((bold || line.endsWith(":")) && next !== undefined && isRow(next)) {
      heading = bold ? source : [source, line.slice(0, -1)].filter((x) => x !== "").join(": ");
      continue;
    }
    out.push({ kind: "text", text: plain(line) });
  }
  return out;
}
