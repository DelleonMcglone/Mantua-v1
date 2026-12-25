import type { Page, Route } from "@playwright/test";
import type { Reply } from "../src/features/assistant/assistant-core.ts";
import type { DecisionView, Watched } from "../src/features/flow/flow-core.ts";
import { AT, SLATE, addStep as add, runStep, type FlowServer } from "./fixtures-flow-store.ts";
import type { Preview } from "../src/features/trade-preview/preview-core.ts";
import { PREVIEW, ROUTING_RUN } from "./fixtures-preview.ts";

/**
 * Task 033 — a stateful stand-in for the decisions API, the preview and the
 * assistant: one store both the page and "chat" write to, as the server
 * does. It records every request's key and what was confirmed, so the
 * journeys can check that nothing was entered twice and state is shared.
 */
export async function mockFlowApi(
  page: Page,
  opts: { call?: string; preview?: Preview; routing?: boolean } = {},
): Promise<FlowServer> {
  const s: FlowServer = { auth: [], confirms: 0, views: [] };
  const watch: Watched[] = [];
  const json = (route: Route, body: unknown, status = 200) => route.fulfill({ status, json: body });
  await page.route("**/api/ops/**", async (route) => {
    const req = route.request();
    s.auth.push(req.headers()["authorization"] ?? null);
    const path = new URL(req.url()).pathname;
    const body = req.method() === "POST" ? (req.postDataJSON() as Record<string, unknown>) : {};
    const byId = (id: string) => s.views.find((v) => v.decision.id === id);
    if (path === "/api/ops/watchlist") {
      if (req.method() === "POST")
        watch.push({
          gameId: String(body["gameId"]),
          contractId: null,
          since: 1,
          call: null,
          events: [],
        });
      return json(route, { watchlist: watch });
    }
    if (path === "/api/ops/decisions/slate") return json(route, SLATE);
    if (path === "/api/ops/decisions" && req.method() === "GET")
      return json(route, {
        decisions: s.views.map((v) => ({
          ...v.decision,
          createdAt: AT,
          status: v.status,
          next: v.next,
          last: v.timeline.at(-1)?.summary ?? null,
        })),
      });
    if (path === "/api/ops/decisions") {
      const same = s.views.find(
        (v) =>
          v.decision.gameId === body["gameId"] && v.contractId === (body["contractId"] ?? null),
      );
      if (same) return json(route, { resumed: true, view: same });
      const contractId = (body["contractId"] as string | null) ?? null;
      const v: DecisionView = {
        decision: {
          id: `D-e2e-${String(s.views.length + 1)}`,
          gameId: String(body["gameId"]),
          contractId,
          side: (body["side"] as "yes" | null) ?? null,
          origin: String(body["origin"]),
          conversationId: null,
        },
        status: "open",
        contractId,
        timeline: [],
        latest: {},
        next: "findings",
        previews: [],
        orders: [],
        positions: [],
        account: "paper",
      };
      add(v, "opened", "user", `opened from ${String(body["origin"])}`);
      s.views.push(v);
      return json(route, { resumed: false, view: v }, 201);
    }
    const m = /^\/api\/ops\/decisions\/([^/]+)(?:\/(steps|monitor))?$/.exec(path);
    const v = m ? byId(decodeURIComponent(m[1])) : undefined;
    if (m && !v) return json(route, { error: "no such decision" }, 404);
    if (v && m?.[2] === "steps") {
      const kind = String(body["kind"]);
      const contract = (body["contractId"] as string | null) ?? v.contractId;
      if (!contract && !["findings", "comparison"].includes(kind))
        return json(route, { error: "choose a contract on this game first" }, 409);
      if (contract) v.contractId = contract;
      runStep(v, kind, "user", opts.call);
      return json(route, { result: { ok: true }, view: v }, 201);
    }
    if (v && m?.[2] === "monitor")
      return json(route, {
        decision: v,
        position: v.positions[0] ?? null,
        pnl: null,
        exposure: { game: [] },
        risk: { warnings: [] },
        events: [],
        call: { call: opts.call ?? "Wait", wait: null },
        thesis: null,
        settled: null,
        account: "paper",
        loadMs: 42,
      });
    if (v) return json(route, v);
    if (path.startsWith("/api/ops/preview/")) {
      if (path.endsWith("/confirm")) {
        s.confirms += 1;
        const d = s.views.find((x) => x.previews.some((p) => p.id === PREVIEW.id));
        if (d) {
          add(d, "paper_order", "user", "paper order po-e2e-1 placed", { orderId: "po-e2e-1" });
          d.orders.push({ id: "po-e2e-1", state: "filled" });
          d.positions.push({ quantity: 10, averageCost: 0.42 });
          const p = d.previews.at(-1);
          if (p) p.decision = "confirmed";
        }
        return json(
          route,
          {
            status: "placed",
            orderId: "po-e2e-1",
            reasons: [],
            ...(opts.routing ? { simulatedRouting: true } : {}),
          },
          201,
        );
      }
      if (opts.routing && path.endsWith("/routing"))
        return json(route, { run: req.method() === "GET" ? null : ROUTING_RUN });
      return json(route, { preview: opts.preview ?? PREVIEW, decisions: [] });
    }
    if (path === "/api/ops/assistant") {
      const msg = String(body["message"]);
      const d = /decision (D-e2e-\d+)/.exec(msg)?.[1];
      const dv = d ? byId(d) : undefined;
      if (dv && /scenario/i.test(msg)) runStep(dv, "scenarios", "chat", opts.call);
      const reply: Reply = {
        conversationId: "AC-flow",
        mode: "model",
        text: dv
          ? `Ran the scenarios on ${dv.decision.gameId}: 6 scenarios run.`
          : "No decision named.",
        sources: dv
          ? [
              {
                resultId: "R1",
                tool: "decision_step",
                input: { decisionId: dv.decision.id, kind: "scenarios" },
              },
            ]
          : [],
        links: dv ? [{ label: "Open the decision", href: `/ops/flow?d=${dv.decision.id}` }] : [],
        focus: { gameIds: [], note: null },
      };
      return json(route, reply);
    }
    return json(route, { error: "not mocked" }, 404);
  });
  return s;
}
