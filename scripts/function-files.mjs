// The repository files the server reads at run time (`docs/**` settings,
// policies and schedules), for the one-file bundle in `api/`.
//
// A source file names them relative to itself:
//   new URL("../../../../docs/risk/policy.json", import.meta.url)
// In the bundle `import.meta.url` is `api/_server.mjs`, so the same text
// points outside the function, and Vercel ships only what `includeFiles` in
// vercel.json names. `docsPlugin` rewrites each path for the bundle's place;
// `checkFunctionFiles` fails the build when one is still wrong, is not in the
// repository or would not be shipped.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, matchesGlob, relative, resolve, sep } from "node:path";

const DOCS_PATH = /(["'`])((?:\.\.\/)+docs\/)/g;
const BUNDLED_URL = /new URL\(\s*(["'`])([^"'`]+)\1,\s*import\.meta\.url,?\s*\)/g;

/** @param {string} root the repository @param {string} outDir where the bundle goes */
export const docsPlugin = (root, outDir) => ({
  name: "function-docs",
  setup(build) {
    build.onLoad({ filter: /[\\/]server[\\/]src[\\/].*\.ts$/ }, ({ path }) => {
      const text = readFileSync(path, "utf8");
      if (!text.includes("import.meta.url")) return undefined;
      const contents = text.replace(DOCS_PATH, (all, quote, up) => {
        const target = resolve(dirname(path), up);
        if (target !== join(root, "docs")) return all;
        return `${quote}${relative(outDir, target).split(sep).join("/")}/`;
      });
      return { contents, loader: "ts" };
    });
  },
});

/**
 * @param {string} code the bundle
 * @param {string} root the repository
 * @param {string} outDir where the bundle goes
 * @param {string} includeFiles the function's `includeFiles` in vercel.json
 * @returns {string[]} the repository paths the bundle reads; a name filled in at run time stays `${…}`
 */
export function checkFunctionFiles(code, root, outDir, includeFiles) {
  const paths = [...code.matchAll(BUNDLED_URL)].map((m) =>
    relative(root, resolve(outDir, m[2])).split(sep).join("/"),
  );
  const uses = code.split("import.meta.url").length - 1;
  const banner =
    code.split("createRequire").length > 1
      ? (code.match(/__cr\(import\.meta\.url\)/g) ?? []).length
      : 0;
  if (paths.length + banner !== uses)
    throw new Error("the bundle uses import.meta.url in a way this check does not know");
  for (const p of paths) {
    const known = p.includes("${") ? dirname(p.slice(0, p.indexOf("${") + 1)) : p;
    if (!known.startsWith("docs/") || !existsSync(join(root, known)))
      throw new Error(`the bundle reads ${p}, which is not in the repository`);
    if (!matchesGlob(p.replaceAll(/\$\{[^}]*\}/g, "x"), includeFiles))
      throw new Error(`the bundle reads ${p}, which vercel.json does not ship (includeFiles)`);
  }
  return [...new Set(paths)].sort();
}
