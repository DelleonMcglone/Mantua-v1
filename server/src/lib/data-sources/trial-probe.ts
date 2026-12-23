// Operator-only product assessment. No persistence, outcome feeds or model inputs.
import { trialProbeAllowed, trialProducts } from "./rights-registry.ts";

export async function probeTrial(
  source: string,
  credential: string,
  request: typeof fetch = fetch,
) {
  const product = trialProducts.find((p) => p.source === source);
  if (!product || !trialProbeAllowed(source, Date.now()) || !credential.trim()) return "blocked";
  try {
    const response = await request("https://api.sportradar.com/" + product.path, {
      method: "GET",
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
      headers: { "x-api-key": credential, accept: "application/json" },
    });
    if (
      !response.ok ||
      !response.headers.get("content-type")?.toLowerCase().includes("application/json")
    ) {
      await response.body?.cancel();
      if (response.status === 401 || response.status === 403) return "access-denied";
      if (response.status === 429) return "rate-limited";
      return "unavailable";
    }
    const data: unknown = await response.json();
    if (!data || typeof data !== "object" || Array.isArray(data)) return "unexpected-shape";
    const fields = product.path.endsWith("/sports.json")
      ? ["sports"]
      : product.path.endsWith("/competitions.json")
        ? ["competitions"]
        : ["conferences", "divisions", "leagues", "teams"];
    return fields.some(
      (field) => Object.hasOwn(data, field) && Array.isArray(Reflect.get(data, field)),
    )
      ? "recognized"
      : "unexpected-shape";
  } catch {
    // Transport and parser errors can contain credentials, URLs or response text.
    return "unavailable";
  }
}
