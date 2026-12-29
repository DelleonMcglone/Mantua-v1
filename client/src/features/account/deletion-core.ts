/** The account deletion screen's reading of `/api/account/deletion`. */
export interface DeletionStatus {
  graceDays: number;
  request: {
    status: "scheduled" | "running";
    requestedAt: string;
    deletesAfter: string;
    waitingFor: { code: string; message: string }[];
  } | null;
}

/** The word that confirms. Typed exactly, so a stray tap cannot delete an account. */
export const CONFIRM_WORD = "DELETE";

export function deletionDate(iso: string, locale?: string): string {
  return new Date(iso).toLocaleDateString(locale, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

/** One sentence for an open request. */
export function statusLine(
  request: NonNullable<DeletionStatus["request"]>,
  locale?: string,
): string {
  if (request.status === "running") return "Your account is being deleted.";
  if (request.waitingFor.length > 0)
    return "Your account is ready to be deleted, but we are waiting for this:";
  return `Your account will be deleted after ${deletionDate(request.deletesAfter, locale)}.`;
}
