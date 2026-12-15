/**
 * Which game and side a paper trade is for. The chat model either passes the
 * numeric event id with an outcome index, or just the team's name ("paper
 * trade the Bills with $25"): the team's live or next game is then looked up
 * and the side is that team's. A model that guesses an event id fails the
 * first call in front of the user, so the name is a first-class input.
 */

export type PaperSideLookup = (team: string) => Promise<Record<string, unknown>>;

export type PaperSide =
  | { ok: true; providerEventId: string; outcomeIndex: 0 | 1 | 2 }
  | { ok: false; reason: string };

const NUMERIC_ID = /^\d{1,32}$/;

export async function resolvePaperSide(
  input: Record<string, unknown>,
  lookup: PaperSideLookup,
): Promise<PaperSide | null> {
  const { providerEventId, outcomeIndex, team } = input;
  if (typeof providerEventId === "string" && NUMERIC_ID.test(providerEventId)) {
    // The usual path; the caller validates the outcome index.
    return outcomeIndex === 0 || outcomeIndex === 1 || outcomeIndex === 2
      ? { ok: true, providerEventId, outcomeIndex }
      : null;
  }
  if (typeof team !== "string" || team.trim() === "") return null;
  const found = await lookup(team.trim());
  const game = found["game"] as { providerEventId?: unknown } | undefined;
  if (
    found["status"] !== "ok" ||
    typeof game?.providerEventId !== "string" ||
    !NUMERIC_ID.test(game.providerEventId)
  ) {
    const note = typeof found["note"] === "string" ? ` ${found["note"]}` : "";
    return { ok: false, reason: `No game found for "${team.trim()}".${note}` };
  }
  return {
    ok: true,
    providerEventId: game.providerEventId,
    outcomeIndex: found["teamSide"] === "away" ? 1 : 0,
  };
}
