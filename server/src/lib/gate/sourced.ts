/**
 * Task 011 — the report's "every number links to its source run" check.
 * A table body row with any digit, or a prose line with a decimal number
 * or a percentage, must carry a link to a run file (a path under
 * benchmarks/ or a .json file). Returns the offending lines. Pure.
 */

const RUN_LINK = /\]\([^)]*(benchmarks\/|\.json)[^)]*\)/;
const SEPARATOR = /^\|[\s|:-]+\|$/;

export function unsourced(md: string): string[] {
  const bad: string[] = [];
  let fence = false;
  let header = false;
  for (const raw of md.split("\n")) {
    const line = raw.trim();
    if (line.startsWith("```")) fence = !fence;
    if (fence || !line || line.startsWith("#")) {
      header = false;
      continue;
    }
    if (line.startsWith("|")) {
      if (SEPARATOR.test(line)) continue;
      // the first row of a table is its header
      const isHeader = !header;
      header = true;
      if (!isHeader && /\d/.test(line) && !RUN_LINK.test(line)) bad.push(line);
      continue;
    }
    header = false;
    if (/\d\.\d|\d%/.test(line) && !RUN_LINK.test(line)) bad.push(line);
  }
  return bad;
}
