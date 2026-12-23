import { setTimeout as delay } from "node:timers/promises";
import {
  trialProducts,
  trialTerms,
  trialProbeAllowed,
} from "../lib/data-sources/rights-registry.ts";
import { probeTrial } from "../lib/data-sources/trial-probe.ts";

const args = process.argv.slice(2);
if (!args.length) {
  console.log(
    JSON.stringify(
      {
        trialTerms,
        products: trialProducts.map(({ source, name, reference }) => ({
          source,
          name,
          reference,
          withinDates: trialProbeAllowed(source, Date.now()),
        })),
        modelEvaluation: false,
        liveTrading: false,
        promotion: false,
      },
      null,
      2,
    ),
  );
} else if (args.length === 1 && args[0] === "--check-access") {
  const credential = process.env.SPORTRADAR_TRIAL_API_KEY;
  if (!credential?.trim()) throw new Error("Dedicated Development trial credential required");
  for (const product of trialProducts) {
    const status = await probeTrial(product.source, credential);
    console.log(product.source, status);
    if (status !== "recognized") process.exitCode = 2;
    if (["blocked", "access-denied", "rate-limited"].includes(status)) break;
    await delay(1100);
  }
} else throw new Error("Expected no arguments or --check-access");
