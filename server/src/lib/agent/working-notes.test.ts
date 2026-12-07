import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createNoteFilter, isWorkingNote, stripWorkingNotes } from "./working-notes.ts";

void describe("working notes never reach the chat (beta session 2026-12-06)", () => {
  void it("drops the note the tester saw", () => {
    const leaked =
      "Both candidates are the same franchise (Jacksonville), just two keys. Let me pull the matchup directly.";
    assert.equal(stripWorkingNotes(leaked), "");
  });

  void it("recognises narration of the work", () => {
    for (const s of [
      "Let me pull the matchup directly.",
      "I'll check the injury report next.",
      "Now I'll look up the schedule.",
      "I need to resolve the team first.",
      "Calling mantua_analyze_market for the Bears.",
      "The lookup returned two keys for Jacksonville.",
      "The tool returned an error, retrying.",
      "That call failed.",
      "The providerEventId is sr:match:123.",
    ]) {
      assert.equal(isWorkingNote(s), true, s);
    }
  });

  void it("keeps findings, offers and next steps for the user", () => {
    for (const s of [
      "The Bears are favoured at 60.8% on the sportsbook line.",
      "Jacksonville is 7-5 and has won three straight.",
      "Let me know how you would like to split the $100.",
      "I'll place it once you confirm.",
      "Reply confirm and I will place the trade.",
      "No Bears starters are listed as out.",
      "Researching the Browns game with Mantua's schedule, injury and market data.",
      "The market moved 3.5 points today.",
      "Both teams are coming off a loss.",
      "I can check the Kalshi price for you if you want.",
    ]) {
      assert.equal(isWorkingNote(s), false, s);
    }
  });

  void it("keeps the findings around a dropped note", () => {
    assert.equal(
      stripWorkingNotes(
        "The Bears are 8-4. Let me pull the matchup directly. Chicago is favoured at 61%.",
      ),
      "The Bears are 8-4. Chicago is favoured at 61%.",
    );
  });

  void it("filters a stream split anywhere, releasing whole sentences", () => {
    const text =
      "Both candidates are the same franchise, just two keys. Let me pull the matchup directly. Chicago is favoured at 60.8%.\nJacksonville is 7-5.";
    for (const size of [1, 3, 7, 50, 500]) {
      const f = createNoteFilter();
      let out = "";
      for (let i = 0; i < text.length; i += size) out += f.push(text.slice(i, i + size));
      out += f.flush();
      assert.equal(
        out,
        "Chicago is favoured at 60.8%.\nJacksonville is 7-5.",
        `chunk ${String(size)}`,
      );
    }
  });

  void it("does not split a decimal or hold back finished sentences", () => {
    const f = createNoteFilter();
    assert.equal(f.push("Chicago is at 60.8% today. Jack"), "Chicago is at 60.8% today. ");
    assert.equal(f.push("sonville is 7-5."), "");
    assert.equal(f.flush(), "Jacksonville is 7-5.");
  });
});
