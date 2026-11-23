import { API_BASE } from "@/lib/api.ts";
import type { Entry, Reply } from "./assistant-core.ts";

/**
 * Task 032 — the assistant API from the page. Operator endpoints: the key
 * is typed into the page, kept in memory only and sent as the bearer token.
 */
async function call<T>(key: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error ?? `HTTP ${String(res.status)}`);
  return data;
}

export const assistantApi = {
  send: (key: string, conversationId: string | null, message: string) =>
    call<Reply>(key, "/api/ops/assistant", { conversationId, message }),
  /** A conversation's turns, to resume it on this device. */
  resume: async (key: string, id: string): Promise<Entry[]> => {
    const r = await call<{
      turns: (Omit<Reply, "conversationId" | "links"> & { message: string })[];
    }>(key, `/api/ops/assistant/${encodeURIComponent(id)}`);
    return r.turns.map((t) => ({
      message: t.message,
      reply: { ...t, conversationId: id, links: [] },
    }));
  },
};
