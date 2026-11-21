import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { requestJson, type HttpDeps } from "./http.ts";

const res = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers });

function deps(
  responses: Response[],
): HttpDeps & { calls: { url: string; init: RequestInit | undefined }[]; slept: number[] } {
  const calls: { url: string; init: RequestInit | undefined }[] = [];
  const slept: number[] = [];
  return {
    calls,
    slept,
    fetch: (url, init) => {
      calls.push({ url, init });
      const r = responses.shift();
      return r ? Promise.resolve(r) : Promise.reject(new Error("network down"));
    },
    sleep: (ms) => {
      slept.push(ms);
      return Promise.resolve();
    },
    userAgent: "Mantua/test",
  };
}

void describe("requestJson (Task 012 REST transport)", () => {
  void it("returns the JSON body and sends the honest User-Agent", async () => {
    const d = deps([res(200, { ok: 1 })]);
    assert.deepEqual(await requestJson(d, "https://x/api"), { ok: 1 });
    const h = new Headers(d.calls[0].init?.headers);
    assert.equal(h.get("user-agent"), "Mantua/test");
  });
  void it("POSTs a JSON body when given one", async () => {
    const d = deps([res(200, [])]);
    await requestJson(d, "https://x/books", { body: [{ token_id: "1" }] });
    const init = d.calls[0].init;
    assert.ok(init);
    assert.equal(init.method, "POST");
    assert.equal(init.body, '[{"token_id":"1"}]');
  });
  void it("backs off on 429, honouring Retry-After, then succeeds", async () => {
    const d = deps([res(429, {}, { "retry-after": "3" }), res(200, { ok: 2 })]);
    assert.deepEqual(await requestJson(d, "https://x/api"), { ok: 2 });
    assert.deepEqual(d.slept, [3000]);
  });
  void it("exponential backoff on 5xx and network errors, then gives up with the last error", async () => {
    const d = deps([res(503, {}), res(502, {})]);
    await assert.rejects(
      requestJson(d, "https://x/api", { retries: 3, baseDelayMs: 100 }),
      /network down/,
    );
    assert.deepEqual(d.slept, [100, 200, 400]);
    assert.equal(d.calls.length, 4);
  });
  void it("a 4xx other than 429 is not retried", async () => {
    const d = deps([res(404, {})]);
    await assert.rejects(requestJson(d, "https://x/api"), /404/);
    assert.deepEqual(d.slept, []);
  });
});
