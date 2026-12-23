import { getDataSource } from "./registry.ts";
import { isAuthorized } from "./rights-registry.ts";
import { rightsFor } from "./rights.ts";
import { PROVIDER_SOURCE } from "./use-check.ts";

export type FeaturePurpose = "model_training" | "evaluation";

// No switch or caller-provided approval. A display or storage grant is insufficient.
export function featureSource(provider: string, league: string, purpose: FeaturePurpose) {
  const source = Object.hasOwn(PROVIDER_SOURCE, provider) ? PROVIDER_SOURCE[provider] : provider;
  const entry = getDataSource(source);
  if (
    !entry?.leagues.includes(league) ||
    !["model_training", "evaluation"].includes(purpose) ||
    !isAuthorized(source, "ingest_store") ||
    !isAuthorized(source, purpose) ||
    rightsFor(source)?.derivatives.decision !== "approved"
  ) {
    throw new Error(`Feature use refused: ${source} / ${league} / ${purpose}`);
  }
  return source;
}
