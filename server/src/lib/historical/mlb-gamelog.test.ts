import assert from "node:assert/strict";
import { test } from "node:test";
import { deflateRawSync } from "node:zlib";

import { assertProfile, assertUse } from "../data-sources/registry.ts";
import { downloadUrl, unzipSingle } from "./fetch.ts";
import {
  TEAM_BOX_DATASETS,
  checkCompleteness,
  gameNumberGaps,
  parseDatasetCsv,
  parseRetrosheetGameLog,
} from "./team-box.ts";

/** A constructed game-log line in glfields.txt order (161 fields). */
function line(o: {
  date: string;
  num?: string;
  v: string;
  vNo: number;
  h: string;
  hNo: number;
  vs: number | string;
  hs: number;
}): string {
  const f: string[] = new Array<string>(161).fill('""');
  f[0] = `"${o.date}"`;
  f[1] = `"${o.num ?? "0"}"`;
  f[2] = '"Thu"';
  f[3] = `"${o.v}"`;
  f[4] = '"NL"';
  f[5] = String(o.vNo);
  f[6] = `"${o.h}"`;
  f[7] = '"NL"';
  f[8] = String(o.hNo);
  f[9] = String(o.vs);
  f[10] = String(o.hs);
  f[11] = "54";
  f[12] = '"N"';
  f[16] = '"SEO01"';
  f[17] = "15952";
  f[18] = "185";
  for (let i = 21; i <= 76; i += 1) f[i] = "1";
  f[21] = "33"; // visitors' at-bats
  f[22] = "7"; // visitors' hits
  f[45] = "0"; // visitors' errors (field 46)
  f[50] = "9"; // home hits (field 51)
  f[73] = "2"; // home errors (field 74)
  return f.join(",");
}
const LATER = new Date("2026-12-15T00:00:00Z");

void test("a game-log line becomes a visitors row and a home row that agree", () => {
  const p = parseRetrosheetGameLog(
    line({ date: "20240320", v: "LAN", vNo: 1, h: "SDN", hNo: 1, vs: 5, hs: 2 }),
    2024,
  );
  assert.deepEqual(p.rejected, []);
  assert.equal(p.rows.length, 2);
  const away = p.rows.at(0);
  const home = p.rows.at(1);
  assert.ok(away && home);
  assert.equal(away.providerGameId, "SDN202403200");
  assert.equal(away.providerTeamId, "LAN");
  assert.equal(away.providerOpponentId, "SDN");
  assert.equal(away.isHome, false);
  assert.equal(away.teamScore, 5);
  assert.equal(home.teamScore, 2);
  assert.equal(away.stats["at_bats"], 33);
  assert.equal(away.stats["hits"], 7);
  assert.equal(away.stats["errors"], 0);
  assert.equal(home.stats["hits"], 9);
  assert.equal(home.stats["errors"], 2);
  assert.equal(away.stats["attendance"], 15952);
  assert.equal(away.startTimeKnown, false);
  assert.equal(away.gameStartsAt.toISOString(), "2024-03-20T05:00:00.000Z");
  const c = checkCompleteness(p.rows, 0, TEAM_BOX_DATASETS.mlb, 2024, LATER);
  assert.equal(c.pairedGames, 1);
  assert.equal(c.status, "complete", c.findings.join());
});

void test("game-log lines from another year, with a bad score or too few fields are rejected", () => {
  const csv = [
    line({ date: "20230401", v: "LAN", vNo: 1, h: "SDN", hNo: 1, vs: 5, hs: 2 }),
    line({ date: "20240401", v: "LAN", vNo: 2, h: "SDN", hNo: 2, vs: "x", hs: 2 }),
    '"20240402","0","Tue","LAN"',
  ].join("\n");
  const p = parseRetrosheetGameLog(csv, 2024);
  assert.equal(p.rows.length, 0);
  assert.deepEqual(
    p.rejected.map((r) => r.reason),
    [
      "date 20230401 is not in 2024",
      "score missing or not a whole number",
      "4 fields, expected at least 77",
    ],
  );
});

void test("a skipped team game number is reported as a missing game", () => {
  const csv = [
    line({ date: "20240401", v: "LAN", vNo: 1, h: "SDN", hNo: 1, vs: 1, hs: 0 }),
    // LAN's game 2 and SDN's game 2 are missing from the file.
    line({ date: "20240403", v: "LAN", vNo: 3, h: "SDN", hNo: 3, vs: 1, hs: 0 }),
    line({ date: "20240403", num: "1", v: "NYA", vNo: 1, h: "BOS", hNo: 1, vs: 1, hs: 0 }),
  ].join("\n");
  const p = parseDatasetCsv(TEAM_BOX_DATASETS.mlb, csv, 2024);
  assert.deepEqual(gameNumberGaps(p.rows), ["LAN: 2", "SDN: 2"]);
  const c = checkCompleteness(p.rows, 0, TEAM_BOX_DATASETS.mlb, 2024, LATER);
  assert.equal(c.status, "incomplete");
  assert.match(c.findings.join(), /2 teams missing games by game number \(LAN: 2; SDN: 2\)/);
});

/** A one-entry zip archive, deflated, sizes in the central directory. */
function zipOf(name: string, body: Buffer): Buffer {
  const data = deflateRawSync(body);
  const n = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(8, 8);
  local.writeUInt16LE(n.length, 26);
  const cd = Buffer.alloc(46);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(8, 10);
  cd.writeUInt32LE(data.length, 20);
  cd.writeUInt32LE(body.length, 24);
  cd.writeUInt16LE(n.length, 28);
  cd.writeUInt32LE(0, 42);
  const cdStart = 30 + n.length + data.length;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(46 + n.length, 12);
  end.writeUInt32LE(cdStart, 16);
  return Buffer.concat([local, n, data, cd, n, end]);
}

void test("unzipSingle reads a one-entry zip and refuses what it cannot read", () => {
  const body = Buffer.from("hello, retrosheet\n");
  assert.equal(unzipSingle(zipOf("GL2024.TXT", body)).toString(), body.toString());
  assert.throws(() => unzipSingle(Buffer.from("not a zip")), /not a zip archive/);
});

void test("downloadUrl unpacks a zip, hashes the published bytes and keeps Last-Modified", async () => {
  const zip = zipOf("GL2024.TXT", Buffer.from("abc"));
  let ua: string | null = null;
  const f = await downloadUrl("https://example.test/gl2024.zip", "gl2024.zip", (_url, init) => {
    ua = new Headers(init?.headers).get("User-Agent");
    return Promise.resolve(
      new Response(zip, { headers: { "Last-Modified": "Fri, 11 Dec 2026 19:17:42 GMT" } }),
    );
  });
  assert.equal(ua, "mantua-dev");
  assert.equal(f.text, "abc");
  assert.equal(f.bytes, zip.length);
  assert.equal(f.asset.updatedAt.toISOString(), "2026-12-11T19:17:42.000Z");
  await assert.rejects(
    downloadUrl("https://example.test/x.zip", "x.zip", () =>
      Promise.resolve(new Response("", { status: 404 })),
    ),
    /x\.zip: HTTP 404/,
  );
});

void test("Retrosheet may be dry-run but not stored; the MLB Stats API may not even be profiled", () => {
  assert.equal(assertProfile("retrosheet").id, "retrosheet");
  assert.throws(() => assertUse("retrosheet", "ingest_store"), /status is candidate/);
  assert.throws(() => assertProfile("mlb-stats-api"), /commercial use not permitted/);
  // NCAA terms bar commercial use of scores and statistics.
  assert.throws(() => assertProfile("sdv-baseballr-ncaa"), /status is not_planned/);
});
