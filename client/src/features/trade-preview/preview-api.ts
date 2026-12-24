import { API_BASE } from "@/lib/api.ts";
import {
  changeUnavailable,
  readChange,
  routingRunOf,
  withReadableChange,
  type Confirm,
  type Preview,
  type ReadChange,
  type RoutingRun,
} from "./preview-core.ts";

/**
 * Task 028 — the trade preview API from the screen. These are operator
 * endpoints: the owner types the operator key into the screen, it is kept
 * in memory for the page's life only (never stored), and it is sent as
 * the bearer token. Paper accounts only; there is no live option.
 */

export interface CreateBody {
  contractId: string;
  accountId: string;
  kind: "market" | "limit";
  limitPrice: number | null;
  size: number | null;
}
export interface ConfirmResult {
  status: "refused" | "invalid" | "blocked" | "placed" | "rejected";
  reasons: string[];
  orderId?: string;
  /** Plan B3: the simulated routing of this preview can be asked for */
  simulatedRouting?: true;
}

async function call<T>(
  key: string,
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    ...(signal === undefined ? {} : { signal }),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  // a refused, invalid or blocked confirmation is an answer, not an error
  if (!res.ok && !(path.endsWith("/confirm") && "status" in data))
    throw new Error(data.error ?? `HTTP ${String(res.status)}`);
  return data;
}

export const previewApi = {
  /** A stored preview, e.g. one the assistant created (Task 032) */
  get: async (key: string, id: string) => {
    const r = await call<{ preview: Preview; simulatedRouting?: true }>(
      key,
      `/api/ops/preview/${encodeURIComponent(id)}`,
    );
    return { ...r, preview: withReadableChange(r.preview) };
  },
  /** `create_preview` */
  create: async (key: string, b: CreateBody) =>
    withReadableChange(await call<Preview>(key, "/api/ops/preview", b)),
  /** `refresh_preview`, with any edits */
  refresh: async (key: string, id: string, edits: { size?: number; limitPrice?: number | null }) =>
    withReadableChange(
      await call<Preview>(key, `/api/ops/preview/${encodeURIComponent(id)}/refresh`, edits),
    ),
  /** Plan B2: what the trade would do to the paper portfolio. Never fails: a failure is its reason. */
  change: (key: string, id: string, signal: AbortSignal): Promise<ReadChange> =>
    call<unknown>(
      key,
      `/api/ops/preview/${encodeURIComponent(id)}/portfolio-change`,
      undefined,
      signal,
    ).then(readChange, () => changeUnavailable("it could not be read from the server")),
  /** `confirm_paper_order` */
  confirm: (key: string, id: string, c: Confirm & { acknowledgePass?: boolean }) =>
    call<ConfirmResult>(key, `/api/ops/preview/${encodeURIComponent(id)}/confirm`, c),
  abandon: (key: string, id: string) =>
    call<{ abandoned: string }>(key, `/api/ops/preview/${encodeURIComponent(id)}/abandon`, {}),
  /** The stored simulated routing of a confirmed preview, or null */
  routing: async (key: string, id: string): Promise<{ run: RoutingRun | null }> => {
    const r = await call<{ run?: unknown } | null>(
      key,
      `/api/ops/preview/${encodeURIComponent(id)}/routing`,
    );
    return { run: r?.run === null ? null : routingRunOf(r?.run) };
  },
  /** Run it once, or get the run there is */
  runRouting: async (key: string, id: string): Promise<{ run: RoutingRun }> => {
    const r = await call<{ run?: unknown } | null>(
      key,
      `/api/ops/preview/${encodeURIComponent(id)}/routing`,
      {},
    );
    return { run: routingRunOf(r?.run) };
  },
};
