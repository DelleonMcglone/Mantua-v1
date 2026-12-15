/**
 * Fetch one SportsDataverse release file: look the asset up by release tag
 * (its size and last-modified time), refuse anything over the size cap,
 * download it and hash it. Unauthenticated GitHub calls, a generic
 * User-Agent, no key.
 */
import { createHash } from "node:crypto";
import { inflateRawSync } from "node:zlib";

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

async function releaseAssets(tag: string, fetchImpl: FetchLike, repo: string): Promise<RawAsset[]> {
  const key = `${repo}#${tag}`;
  const cached = releases.get(key);
  if (cached) return cached;
  const token = process.env["GITHUB_TOKEN"];
  const p = (async () => {
    const res = await fetchImpl(
      `https://api.github.com/repos/${repo}/releases/tags/${encodeURIComponent(tag)}`,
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
  releases.set(key, p);
  p.catch(() => releases.delete(key));
  return p;
}

/** A release asset by name; the repository defaults to SportsDataverse's. */
export async function findAsset(
  tag: string,
  name: string,
  fetchImpl: FetchLike = fetch,
  repo: string = SDV_REPO,
): Promise<ReleaseAsset | null> {
  const a = (await releaseAssets(tag, fetchImpl, repo)).find((x) => x.name === name);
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

/**
 * The one file inside a zip archive (Retrosheet publishes one text file per
 * zip). Reads the central directory, so sizes written after the data are
 * handled; refuses archives with more than one entry or an unknown method.
 */
export function unzipSingle(buf: Buffer): Buffer {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (eocd < 0) throw new Error("not a zip archive");
  const entries = buf.readUInt16LE(eocd + 10);
  if (entries !== 1) throw new Error(`zip has ${String(entries)} entries, expected 1`);
  const cd = buf.readUInt32LE(eocd + 16);
  if (buf.readUInt32LE(cd) !== 0x02014b50) throw new Error("zip central directory not found");
  const method = buf.readUInt16LE(cd + 10);
  const compressed = buf.readUInt32LE(cd + 20);
  const size = buf.readUInt32LE(cd + 24);
  if (size > MAX_FILE_BYTES) throw new Error("zip entry over the size cap");
  const local = buf.readUInt32LE(cd + 42);
  if (buf.readUInt32LE(local) !== 0x04034b50) throw new Error("zip local header not found");
  const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
  const data = buf.subarray(start, start + compressed);
  let out: Buffer;
  if (method === 0) out = data;
  else if (method === 8) out = inflateRawSync(data, { maxOutputLength: MAX_FILE_BYTES });
  else throw new Error(`zip compression method ${String(method)} not supported`);
  if (out.length !== size) throw new Error("zip entry size does not match its directory");
  return out;
}

/**
 * A file from a source's own site (not a GitHub release), with the generic
 * User-Agent. `updatedAt` is the server's Last-Modified time, else the
 * fetch time (never earlier than the file existed). The hash is of the
 * bytes as published; a .zip is unpacked to its one text file.
 */
export async function downloadUrl(
  url: string,
  name: string,
  fetchImpl: FetchLike = fetch,
): Promise<FetchedFile> {
  const res = await fetchImpl(url, {
    headers: { "User-Agent": USER_AGENT },
    redirect: "follow",
    signal: AbortSignal.timeout(120_000),
  });
  if (!res.ok) throw new Error(`${name}: HTTP ${String(res.status)}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > MAX_FILE_BYTES) throw new Error(`${name}: body over the size cap`);
  const modified = res.headers.get("last-modified");
  const updatedAt = modified ? new Date(modified) : new Date();
  const body = name.endsWith(".zip") ? unzipSingle(buf) : buf;
  return {
    asset: {
      name,
      size: buf.length,
      updatedAt: Number.isNaN(updatedAt.getTime()) ? new Date() : updatedAt,
      url,
    },
    // Retrosheet's zipped text is Latin-1; everything else here is UTF-8.
    text: body.toString(name.endsWith(".zip") ? "latin1" : "utf8"),
    sha256: createHash("sha256").update(buf).digest("hex"),
    bytes: buf.length,
  };
}
