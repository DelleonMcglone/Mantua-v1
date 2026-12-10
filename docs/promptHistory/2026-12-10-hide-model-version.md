# 2026-12-10 — hide the model's version from the Analyst view (Task 122)

## Original prompt

> version task-004+0f45c5191a20
>
> - Served for this game: v_adjustments, version task-004+0f45c5191a20.
>   Mantua's model (v_adjustments) for NFL win probability.
>
> \- should not be something the user sees when reviewing an analyst

## Refined prompt

In the Analyst chat's win-probability chart, stop drawing the model's
version on a row, and stop drawing the status sentence that names the
served model and version together with the server's provenance
statement. Change only what the reader sees: the tool result, the row's
`version` field and server records stay as they are. Keep the sentence
that says the number is the market consensus when no model is served.

**Success:** neither pasted string appears in the chart; unit and
browser tests prove it; nothing server-side changes.
**Failure:** the text still drawn anywhere in the chart, or provenance
removed from data or logs.

## Why the refined prompt is better

The original names two strings but not where they come from or what
must stay. The refinement names the two places they are drawn, keeps
the data, and keeps the one status sentence a reader needs.

## Left as it was

The model row's label still reads "Mantua model (v_adjustments)": the
owner pasted the version tag and the status sentence, not the label.
