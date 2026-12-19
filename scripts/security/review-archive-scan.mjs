#!/usr/bin/env node
// Scan an extracted review archive before it is shared.
//
//   node scripts/security/review-archive-scan.mjs <extracted-dir> [--json]
//
// Three passes over every text file:
//   secrets   credential shapes (keys, tokens, connection strings);
//   personal  email addresses, phone numbers, user identifiers;
//   data      large data files and licensed-provider payloads.
// It prints file, line and rule, never the matched value. Exit code 1 when a
// secret rule fires; personal and data hits are listed for a person to read.
import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";

const root = process.argv[2];
if (!root) {
  console.error("usage: review-archive-scan.mjs <extracted-dir>");
  process.exit(2);
}

const SECRET = [
  ["private-key-block", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["aws-access-key", /\bAKIA[0-9A-Z]{16}\b/],
  ["anthropic-key", /\bsk-ant-[A-Za-z0-9_-]{20,}/],
  ["openai-style-key", /\bsk-[A-Za-z0-9]{32,}\b/],
  ["stripe-key", /\b[sr]k_(live|test)_[A-Za-z0-9]{16,}/],
  ["github-token", /\bgh[pousr]_[A-Za-z0-9]{30,}|\bgithub_pat_[A-Za-z0-9_]{40,}/],
  ["slack-token", /\bxox[baprs]-[A-Za-z0-9-]{10,}/],
  ["circle-api-key", /\b(TEST|LIVE)_API_KEY:[0-9a-f]{32}:[0-9a-f]{32}\b/],
  ["vercel-token", /\bvercel_[A-Za-z0-9]{24,}\b/],
  [
    "neon-or-remote-postgres",
    /postgres(?:ql)?:\/\/[^\s:@/]+:[^\s@/]+@(?!localhost|127\.0\.0\.1|host\b|HOST\b|[a-z-]*example|db\b|\[)[A-Za-z0-9.-]+/,
  ],
  ["jwt", /\beyJ[A-Za-z0-9_-]{15,}\.eyJ[A-Za-z0-9_-]{15,}\.[A-Za-z0-9_-]{10,}/],
  ["telegram-bot-token", /\b\d{8,10}:AA[A-Za-z0-9_-]{33}\b/],
  // A secret-named variable assigned a literal: 32+ hex, or 0x + 32 bytes.
  // A 20-byte 0x value is an address (for example YES_TOKEN = 0x1111…).
  [
    "secret-assignment",
    /\b[A-Za-z0-9_]*(PRIVATE_KEY|SECRET|API_KEY|ENTITY_SECRET|TOKEN|PASSWORD|OPS_KEY)\b\s*[:=]\s*["']?(0x[0-9a-fA-F]{64}|(?!0x)[0-9a-fA-F]{32,})\b/,
  ],
  ["bearer-literal", /\bBearer\s+[A-Za-z0-9_\-.]{32,}/],
  ["keystore-json", /"crypto"\s*:\s*\{\s*"cipher"/],
];
// Anvil and Hardhat's published default keys, and the repo scanner's own tests.
const SECRET_ALLOW = [
  /0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80/,
  /0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d/,
  /0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a/,
];
const SECRET_SKIP_FILES = [/secret-scan\.test\.ts$/, /review-archive-scan\.mjs$/];

const PERSONAL = [
  ["email", /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g],
  ["phone", /(?<![\w.])\+?1?[ -.]?\(?\d{3}\)?[ -.]\d{3}[ -.]\d{4}(?![\w.])/g],
  ["privy-user-id", /\bdid:privy:[a-z0-9]{10,}/g],
];
const EMAIL_OK =
  /@(example\.(com|org|net)|test\.(com|local)|anthropic\.com|users\.noreply\.github\.com|mantua\.ai|localhost|sentry\.io|[0-9.x]+$)|noreply@|@2x\.|@types|@[a-z-]+\/|\.(png|jpg|svg)$/i;

const DATA_EXT = /\.(json|csv|tsv|ndjson|parquet|sqlite|db|xlsx)$/;
const PROVIDER = /sportradar|the-odds-api|odds-api|oddsapi/i;
const BINARY = /\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|mp4|webm|pdf|zip|gz|wasm)$/i;

const hits = { secrets: [], personal: [], data: [] };
let files = 0;
function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const st = lstatSync(p);
    // An archive of tracked files has no symlink out of the tree; never follow one.
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) walk(p);
    else scan(p, st.size);
  }
}
function scan(p, size) {
  files += 1;
  const rel = relative(root, p);
  if (/(^|\/)(\.env(\.(?!example$)[^/]*)?|.*\.(pem|key|p12|pfx|keystore))$/.test(rel)) {
    hits.secrets.push({ file: rel, line: 0, rule: "sensitive-file-name" });
  }
  if (DATA_EXT.test(rel) && size > 100 * 1024 && !/package-lock\.json$/.test(rel)) {
    hits.data.push({ file: rel, line: 0, rule: `large-data-file (${Math.round(size / 1024)} KB)` });
  }
  if (DATA_EXT.test(rel) && PROVIDER.test(rel)) {
    hits.data.push({ file: rel, line: 0, rule: "licensed-provider-data-file" });
  }
  if (BINARY.test(rel)) return;
  const text = readFileSync(p, "utf8");
  if (text.includes("\u0000")) return;
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.length > 20000) continue;
    if (
      !SECRET_SKIP_FILES.some((re) => re.test(rel)) &&
      !SECRET_ALLOW.some((re) => re.test(line))
    ) {
      for (const [rule, re] of SECRET) {
        if (re.test(line)) hits.secrets.push({ file: rel, line: i + 1, rule });
      }
    }
    for (const [rule, re] of PERSONAL) {
      for (const m of line.matchAll(re)) {
        if (rule === "email" && EMAIL_OK.test(m[0])) continue;
        if (rule === "phone" && !/\b(phone|tel|mobile|sms|call)\b/i.test(line)) continue;
        hits.personal.push({ file: rel, line: i + 1, rule });
      }
    }
  }
}
walk(root);

if (process.argv.includes("--json")) {
  console.log(JSON.stringify({ files, ...hits }, null, 2));
} else {
  console.log(`scanned ${files} files under ${root}`);
  for (const k of ["secrets", "personal", "data"]) {
    console.log(`\n${k}: ${hits[k].length}`);
    for (const h of hits[k]) console.log(`  ${h.file}${h.line ? `:${h.line}` : ""}  ${h.rule}`);
  }
}
process.exit(hits.secrets.length > 0 ? 1 : 0);
