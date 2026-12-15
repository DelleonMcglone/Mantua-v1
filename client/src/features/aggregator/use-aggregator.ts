import { useEffect, useState } from "react";
import { api } from "@/lib/api.ts";
import {
  aggregatePath,
  MIN_QUERY_CHARS,
  type AggregateResult,
  type HistoryResult,
} from "./aggregator-core.ts";

export interface AggregateState {
  loading: boolean;
  failed: boolean;
  result: AggregateResult | null;
}

/** `GET /api/markets/aggregate` for the submitted search; idle until one is submitted. */
export function useAggregate(query: string, stakeUsd: number, league?: string): AggregateState {
  const key =
    query.trim().length >= MIN_QUERY_CHARS ? aggregatePath(query, stakeUsd, league) : null;
  const [state, setState] = useState<{ key: string | null } & Omit<AggregateState, "loading">>({
    key: null,
    failed: false,
    result: null,
  });
  useEffect(() => {
    if (key === null) return;
    let cancelled = false;
    api
      .get<AggregateResult>(key)
      .then((result) => {
        if (!cancelled) setState({ key, failed: false, result });
      })
      .catch(() => {
        if (!cancelled) setState({ key, failed: true, result: null });
      });
    return () => {
      cancelled = true;
    };
  }, [key]);
  if (key === null) return { loading: false, failed: false, result: null };
  const current = state.key === key;
  return {
    loading: !current,
    failed: current && state.failed,
    result: current ? state.result : null,
  };
}

export interface HistoryState {
  loading: boolean;
  failed: boolean;
  history: HistoryResult | null;
}

/** The price history behind one result; `path` null keeps it idle. */
export function useAggregateHistory(path: string | null): HistoryState {
  const [state, setState] = useState<{ path: string | null } & Omit<HistoryState, "loading">>({
    path: null,
    failed: false,
    history: null,
  });
  useEffect(() => {
    if (path === null) return;
    let cancelled = false;
    api
      .get<HistoryResult>(path)
      .then((history) => {
        if (!cancelled) setState({ path, failed: false, history });
      })
      .catch(() => {
        if (!cancelled) setState({ path, failed: true, history: null });
      });
    return () => {
      cancelled = true;
    };
  }, [path]);
  if (path === null) return { loading: false, failed: false, history: null };
  const current = state.path === path;
  return {
    loading: !current,
    failed: current && state.failed,
    history: current ? state.history : null,
  };
}
