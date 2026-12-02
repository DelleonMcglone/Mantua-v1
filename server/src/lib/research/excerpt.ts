/**
 * Task 030 — text handling for fetched content: sanitize it (it is
 * untrusted), bound it, and cut excerpts. An excerpt is a verbatim run of
 * the record's text, at most MAX_EXCERPT_WORDS words, so it can be
 * checked against the source and never amounts to a copy of the article.
 */

import { MAX_EXCERPT_WORDS } from "./types.ts";

/** Control, zero-width and bidi-override characters, which hidden instructions use. */
const hidden = (c: number): boolean =>
  c < 32 || c === 127 || (c >= 0x200b && c <= 0x200f) || (c >= 0x2028 && c <= 0x202e);
const stripHidden = (s: string): string =>
  s.replace(/./gsu, (ch) => (hidden(ch.codePointAt(0) ?? 0) ? " " : ch));

/** Longest text kept from one record (a headline plus a short description). */
export const MAX_RECORD_CHARS = 600;

/**
 * @param raw text from a source
 * @returns the text with markup, control characters and extra spaces removed, cut to MAX_RECORD_CHARS
 */
export function sanitize(raw: string): string {
  const s = stripHidden(raw)
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return s.length > MAX_RECORD_CHARS ? `${s.slice(0, MAX_RECORD_CHARS).trimEnd()}…` : s;
}

/** @returns the number of whitespace-separated words */
export const wordCount = (s: string): number => s.split(/\s+/).filter(Boolean).length;

const norm = (s: string): string =>
  s.toLowerCase().replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, " ").trim();

/**
 * @param excerpt a proposed excerpt
 * @param text the record's text
 * @returns null when the excerpt is a verbatim part of the text within the word limit, else why not
 */
export function excerptProblem(excerpt: string, text: string): string | null {
  const n = wordCount(excerpt);
  if (n === 0) return "the excerpt is empty";
  if (n > MAX_EXCERPT_WORDS)
    return `the excerpt has ${String(n)} words; the limit is ${String(MAX_EXCERPT_WORDS)}`;
  if (!norm(text).includes(norm(excerpt))) return "the excerpt is not in the source text";
  return null;
}

/**
 * @param text a record's text
 * @returns its first sentence, cut to the word limit: the default excerpt
 */
export function defaultExcerpt(text: string): string {
  const first = text.split(/(?<=[.!?])\s/)[0] ?? text;
  const words = first.split(/\s+/).filter(Boolean);
  return words.slice(0, MAX_EXCERPT_WORDS).join(" ");
}
