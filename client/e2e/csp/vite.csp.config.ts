import { appendFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { defineConfig, mergeConfig, type Plugin } from "vite";
import base from "../../vite.config.ts";

/**
 * SEC-014 — `vite preview` for the CSP suite: the production build served
 * with the EXACT enforced `Content-Security-Policy` that `vercel.json` ships,
 * except that `report-uri` points at a local collector (the specs' own
 * `**\/api/**` mocks would otherwise swallow the reports). Every violation
 * the browser reports is appended to `CSP_VIOLATIONS_FILE`; the suite's
 * teardown fails the run if that file has any line.
 */
export const COLLECTOR_PATH = "/__csp-report";

export function shippedCsp(): string {
  const vercel = JSON.parse(
    readFileSync(path.resolve(import.meta.dirname, "../../../vercel.json"), "utf8"),
  ) as { headers: { source: string; headers: { key: string; value: string }[] }[] };
  const all = vercel.headers.find((h) => h.source === "/(.*)");
  const csp = all?.headers.find((h) => h.key === "Content-Security-Policy")?.value;
  if (!csp) throw new Error("vercel.json ships no enforced Content-Security-Policy");
  return csp;
}

function collector(file: string): Plugin {
  return {
    name: "csp-violation-collector",
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url !== COLLECTOR_PATH || req.method !== "POST") {
          next();
          return;
        }
        let body = "";
        req.on("data", (chunk: Buffer) => {
          if (body.length < 16_384) body += chunk.toString("utf8");
        });
        req.on("end", () => {
          appendFileSync(file, `${body.replace(/\s+/g, " ")}\n`);
          res.statusCode = 204;
          res.end();
        });
      });
    },
  };
}

const file = process.env.CSP_VIOLATIONS_FILE;
if (!file) throw new Error("CSP_VIOLATIONS_FILE is not set");

export default mergeConfig(
  base,
  defineConfig({
    plugins: [collector(file)],
    preview: {
      headers: {
        "Content-Security-Policy": shippedCsp().replace(
          /report-uri [^;]+/,
          `report-uri ${COLLECTOR_PATH}`,
        ),
      },
    },
  }),
);
