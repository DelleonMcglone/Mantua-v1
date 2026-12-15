/**
 * Fetch one SportsDataverse release file: look the asset up by release tag
 * (its size and last-modified time), refuse anything over the size cap,
 * download it and hash it. Unauthenticated GitHub calls, a generic
 * User-Agent, no key.
 */
import { createHash } from "node:crypto";

export const SDV_REPO = "sportsdataverse/sportsdataverse-data";
export const MAX_FILE_BYTES = 50 * 1024 * 1024;
const USER_AGENT = "mantua-dev";

export interface ReleaseAsset {
  name: string;
  size: number;
  updatedAt: Date;
  url: string;
}

export interface FetchedFile {
  asset: ReleaseAsset;
  text: string;
  sha256: string;
  bytes: number;
}

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

type RawAsset = {
  name?: string;
  size?: number;
  updated_at?: string;
  browser_download_url?: string;
};

/**
 * A release's files, read once per tag per process: GitHub allows 60
 * unauthenticated API calls an hour, and a backfill asks for many seasons
 * of one release. `GITHUB_TOKEN`, when set, is sent to api.github.com
 * only (never to the download host), which raises the limit.
 */
const releases = new Map<string, Promise<RawAsset[]>>();

export function clearReleaseCache(): void {
  releases.clear();
}

async function releaseAssets(tag: string, fetchImpl: FetchLike): Promise<RawAsset[]> {
  const cached = releases.get(tag);
  if (cached) return cached;
  const token = process.env["GITHUB_TOKEN"];
  const p = (async () => {
    const res = await fetchImpl(
      `https://api.github.com/repos/${SDV_REPO}/releases/tags/${encodeURIComponent(tag)}`,
      {
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "application/vnd.github+json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal: AbortSignal.timeout(30_000),
      },
    );
    if (!res.ok) {
      const limited = res.status === 403 || res.status === 429;
      throw new Error(
        `release ${tag}: HTTP ${String(res.status)}${limited ? " (GitHub API rate limit; set GITHUB_TOKEN or wait an hour)" : ""}`,
      );
    }
    const body = (await res.json()) as { assets?: RawAsset[] };
    return body.assets ?? [];
  })();
  releases.set(tag, p);
  p.catch(() => releases.delete(tag));
  return p;
}

export async function findAsset(
  tag: string,
  name: string,
  fetchImpl: FetchLike = fetch,
): Promise<ReleaseAsset | null> {
  const a = (await releaseAssets(tag, fetchImpl)).find((x) => x.name === name);
  if (!a?.browser_download_url || typeof a.size !== "number" || !a.updated_at) return null;
  return { name, size: a.size, updatedAt: new Date(a.updated_at), url: a.browser_download_url };
}

export async function downloadAsset(
  asset: ReleaseAsset,
  fetchImpl: FetchLike = fetch,
): Promise<FetchedFile> {
  if (asset.size > MAX_FILE_BYTES) {
    throw new Error(
      `${asset.name} is ${String(asset.size)} bytes, over the ${String(MAX_FILE_BYTES)} cap`,
    );
  }
  const res = await fetchImpl(asset.url, {
    headers: { "User-Agent": USER_AGENT },
    redirect: "follow",
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`${asset.name}: HTTP ${String(res.status)}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_FILE_BYTES) throw new Error(`${asset.name}: body over the size cap`);
  return {
    asset,
    text: buf.toString("utf8"),
    sha256: createHash("sha256").update(buf).digest("hex"),
    bytes: buf.length,
  };
}
