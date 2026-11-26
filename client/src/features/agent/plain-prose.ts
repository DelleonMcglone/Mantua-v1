/**
 * Display cleanup for assistant prose (owner, 2026-11-26):
 *  - the server's old "Checked against this turn's data" caveat is an
 *    operator signal, not for users. New turns no longer carry it; this also
 *    hides it on transcripts stored before that change.
 *  - em dashes used as clause punctuation read as a comma. The prompts ask
 *    the model not to write them; this catches the ones that get through.
 *    En dashes in ranges ("48.5–49.5") and minus signs ("−8.2") are kept.
 */
const CHECK_NOTE = /\n*_Checked against this turn's data:[^\n]*?\._?(?=\n|$)/g;

export function plainProse(text: string): string {
  return text
    .replace(CHECK_NOTE, "")
    .replace(/(^|\n)[ \t]*—[ \t]*/g, "$1")
    .replace(/[ \t]*—[ \t]*(?=[.,;:!?)]|$)/g, "")
    .replace(/[ \t]*—[ \t]*/g, ", ")
    .replace(/[ \t]+–[ \t]+/g, ", ");
}
