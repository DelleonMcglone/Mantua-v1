import { useState } from "react";
import { previewApi } from "../trade-preview/preview-api.ts";
import type { Preview } from "../trade-preview/preview-core.ts";
import { flowApi } from "./flow-api.ts";
import {
  targetOf,
  type DecisionView,
  type ListItem,
  type Origin,
  type Runnable,
  type Watched,
} from "./flow-core.ts";

/**
 * Task 033 — the flow page's state and actions, all through the one key
 * typed once: the decisions and watchlist, the decision open now, its
 * preview opened in place and its monitoring view. Each action reads the
 * server again afterwards, so the page always shows what chat sees.
 */
export function useFlow() {
  const [key, setKey] = useState("");
  const [ready, setReady] = useState(false);
  const [list, setList] = useState<ListItem[]>([]);
  const [watchlist, setWatchlist] = useState<Watched[]>([]);
  const [v, setV] = useState<DecisionView | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  // the preview shown now: the one opened, or the one its refresh made
  const [current, setCurrent] = useState<Preview | null>(null);
  const [monitor, setMonitor] = useState<Record<string, unknown> | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await f();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  };
  const lists = async () => {
    setList((await flowApi.list(key)).decisions);
    setWatchlist((await flowApi.watchlist(key)).watchlist);
  };
  const show = (view: DecisionView, resumed = false) => {
    setPreview(null);
    setCurrent(null);
    setMonitor(null);
    setV(view);
    setNote(resumed ? "Resumed the open decision on this game." : null);
  };
  const openGame = async (
    gameId: string,
    contractId: string | null,
    side: "yes" | "no" | null,
    origin: Origin,
  ) => {
    const r = await flowApi.open(key, { gameId, contractId, side, origin });
    show(r.view, r.resumed);
    await lists();
  };
  const openPreview = async (id: string) => {
    const p = (await previewApi.get(key, id)).preview;
    setPreview(p);
    setCurrent(p);
  };
  return {
    key,
    setKey,
    ready,
    list,
    watchlist,
    v,
    preview,
    current,
    previewShown: setCurrent,
    monitor,
    note,
    error,
    busy,
    start: () =>
      run(async () => {
        await lists();
        setReady(true);
        const t = targetOf(window.location.search);
        if (t?.kind === "decision") show(await flowApi.get(key, t.id));
        if (t?.kind === "game") await openGame(t.gameId, t.contractId, t.side, t.origin);
      }),
    select: (id: string) =>
      run(async () => {
        show(await flowApi.get(key, id));
      }),
    open: (g: string, c: string | null, s: "yes" | "no" | null, o: Origin) =>
      run(() => openGame(g, c, s, o)),
    fromPosition: (contractId: string) =>
      run(async () => {
        const ids = (await flowApi.byContract(key, contractId)).decisionIds;
        if (ids[0]) show(await flowApi.get(key, ids[0]));
        else setNote(`No decision is on ${contractId}.`);
      }),
    step: (kind: Runnable, contractId: string | null) =>
      run(async () => {
        if (!v) return;
        const r = await flowApi.step(key, v.decision.id, kind, contractId);
        setV(r.view);
        const made = kind === "preview" ? r.view.previews.at(-1) : undefined;
        if (made && !made.expired) await openPreview(made.id);
      }),
    openPreview: (id: string) => run(() => openPreview(id)),
    closePreview: () => {
      setPreview(null);
      setCurrent(null);
    },
    monitorNow: () =>
      run(async () => {
        if (v) setMonitor(await flowApi.monitor(key, v.decision.id));
      }),
    watchGame: () =>
      run(async () => {
        if (v)
          setWatchlist(
            (await flowApi.watch(key, "add", v.decision.gameId, v.contractId)).watchlist,
          );
      }),
    /** After a change made elsewhere on the page (preview, chat): read the decision again. */
    reload: () =>
      run(async () => {
        if (v) setV(await flowApi.get(key, v.decision.id));
        await lists();
      }),
  };
}
