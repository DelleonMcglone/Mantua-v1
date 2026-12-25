import { useEffect, useRef } from "react";
import { previewApi } from "./preview-api.ts";
import type { Preview } from "./preview-core.ts";

/**
 * Plan B2 — asks for a preview's portfolio change once the preview is on
 * the screen, so the analysis takes nothing from the minute the preview is
 * valid for. Only when the server said there is one to ask for. Leaving
 * the preview, or deciding on it, ends the request.
 * @param onRead given the preview with its change, whatever the answer was
 */
export function usePortfolioChange(
  opKey: string,
  p: Preview | null,
  onRead: (p: Preview) => void,
): void {
  const latest = useRef({ p, onRead });
  useEffect(() => {
    latest.current = { p, onRead };
  });
  const id = p?.portfolioChange?.status === "pending" ? p.id : null;
  useEffect(() => {
    if (id === null) return;
    const left = new AbortController();
    void previewApi.change(opKey, id, left.signal).then((portfolioChange) => {
      const now = latest.current;
      if (!left.signal.aborted && now.p?.id === id) now.onRead({ ...now.p, portfolioChange });
    });
    return () => {
      left.abort();
    };
  }, [opKey, id]);
}
