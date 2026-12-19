import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { CONTACT_EMAIL } from "../../lib/contact.ts";

/**
 * The legal pages and the documentation name one contact channel: the
 * official email address. Discord is not a Mantua channel, so none of
 * these files may mention it, and each legal page that tells a user how
 * to reach us must render the shared email link.
 */
const LEGAL_DIR = import.meta.dirname;
const DOCS_DIR = join(import.meta.dirname, "..", "docs");

const sources = (dir: string): string[] =>
  readdirSync(dir)
    .filter((f) => /\.tsx?$/.test(f) && !f.endsWith(".test.ts"))
    .map((f) => join(dir, f));

void test("the legal pages and the documentation do not mention Discord", () => {
  for (const file of [...sources(LEGAL_DIR), ...sources(DOCS_DIR)]) {
    assert.doesNotMatch(readFileSync(file, "utf8"), /discord/i, file);
  }
});

void test("the contact address is a plain email address", () => {
  assert.match(CONTACT_EMAIL, /^[a-z0-9._-]+@mantua\.ai$/);
});

void test("each policy with a contact instruction uses the shared email link", () => {
  for (const name of ["PrivacyPage.tsx", "TermsLegalSections.tsx", "MarketIntegrityPage.tsx"]) {
    const text = readFileSync(join(LEGAL_DIR, name), "utf8");
    assert.match(text, /<ContactEmailLink \/>/, name);
  }
  const link = readFileSync(join(LEGAL_DIR, "LegalPage.tsx"), "utf8");
  assert.match(link, /mailto:\$\{CONTACT_EMAIL\}/);
  const docs = readFileSync(join(DOCS_DIR, "docs-content.tsx"), "utf8");
  assert.match(docs, /mailto:\$\{CONTACT_EMAIL\}/);
});
