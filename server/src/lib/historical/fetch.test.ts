import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";

import { MAX_FILE_BYTES, clearReleaseCache, downloadAsset, findAsset } from "./fetch.ts";

const release = {
  assets: [
    {
      name: "team_box_2025.csv",
      size: 5,
      updated_at: "2026-12-12T02:35:34Z",
      browser_download_url: "https://example.test/f.csv",
    },
    {
      name: "team_box_2025.parquet",
      size: 9,
      updated_at: "2026-12-12T02:35:41Z",
      browser_download_url: "https://example.test/f.parquet",
    },
  ],
};

void test("findAsset reads the release and returns the named asset with its time and size", async () => {
  clearReleaseCache();
  const seen: { url: string; ua: string | null }[] = [];
  const fake = (url: string, init?: RequestInit): Promise<Response> => {
    seen.push({ url, ua: new Headers(init?.headers).get("User-Agent") });
    return Promise.resolve(Response.json(release));
  };
  const a = await findAsset("espn_nba_team_boxscores", "team_box_2025.csv", fake);
  assert.deepEqual(a, {
    name: "team_box_2025.csv",
    size: 5,
    updatedAt: new Date("2026-12-12T02:35:34Z"),
    url: "https://example.test/f.csv",
  });
  assert.equal(
    seen[0]?.url,
    "https://api.github.com/repos/sportsdataverse/sportsdataverse-data/releases/tags/espn_nba_team_boxscores",
  );
  assert.equal(seen[0]?.ua, "mantua-dev");
  assert.equal(await findAsset("t", "missing.csv", fake), null);
});

void test("findAsset throws on an HTTP error, names the rate limit on a 403, and does not cache the failure", async () => {
  clearReleaseCache();
  const fake = (): Promise<Response> => Promise.resolve(new Response("", { status: 404 }));
  await assert.rejects(findAsset("t", "x", fake), /HTTP 404/);
  const limited = (): Promise<Response> => Promise.resolve(new Response("", { status: 403 }));
  await assert.rejects(findAsset("t", "x", limited), /rate limit/);
  const ok = (): Promise<Response> => Promise.resolve(Response.json(release));
  assert.equal((await findAsset("t", "team_box_2025.csv", ok))?.size, 5);
});

void test("findAsset reads each release once and sends a token only when GITHUB_TOKEN is set", async () => {
  clearReleaseCache();
  const auth: (string | null)[] = [];
  const fake = (_url: string, init?: RequestInit): Promise<Response> => {
    auth.push(new Headers(init?.headers).get("Authorization"));
    return Promise.resolve(Response.json(release));
  };
  const before = process.env["GITHUB_TOKEN"];
  delete process.env["GITHUB_TOKEN"];
  await findAsset("tag-a", "team_box_2025.csv", fake);
  await findAsset("tag-a", "team_box_2025.parquet", fake);
  process.env["GITHUB_TOKEN"] = "t0ken";
  await findAsset("tag-b", "team_box_2025.csv", fake);
  if (before === undefined) delete process.env["GITHUB_TOKEN"];
  else process.env["GITHUB_TOKEN"] = before;
  assert.deepEqual(auth, [null, "Bearer t0ken"]);
});

void test("downloadAsset hashes the bytes and refuses an asset over the cap without fetching", async () => {
  let calls = 0;
  const fake = (): Promise<Response> => {
    calls += 1;
    return Promise.resolve(new Response("a,b\n"));
  };
  const asset = {
    name: "f.csv",
    size: 4,
    updatedAt: new Date(0),
    url: "https://example.test/f.csv",
  };
  const got = await downloadAsset(asset, fake);
  assert.equal(got.text, "a,b\n");
  assert.equal(got.bytes, 4);
  assert.equal(got.sha256, createHash("sha256").update("a,b\n").digest("hex"));
  await assert.rejects(downloadAsset({ ...asset, size: MAX_FILE_BYTES + 1 }, fake), /over the/);
  assert.equal(calls, 1);
});
