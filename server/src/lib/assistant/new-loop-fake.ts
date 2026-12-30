/**
 * Test support for the assistant's new loop: a model with the real adapter
 * and no rights screening, so both loops can be given the same scripted
 * replies and read the same results. Some results are withheld on the real
 * path, which would leave them out of the comparison. For tests only.
 */

import type { GatedModel } from "../agent-infra/gated-model.ts";
import { classifyFailure, USER_MESSAGES } from "../agent-infra/provider.ts";
import {
  assistantProvider,
  DESTINATION,
  PROVIDER_ID,
  type StoppableClient,
} from "./model-provider.ts";

export function asIfCleared(client: StoppableClient): GatedModel {
  const provider = assistantProvider(client);
  const at = { provider: PROVIDER_ID, destination: DESTINATION };
  return {
    complete: async (request) => {
      try {
        const response = await provider.complete(structuredClone(request));
        return { ok: true, response, ...at, violations: [], attempts: [] };
      } catch (e) {
        const kind = classifyFailure(e);
        return { ok: false, code: `provider_${kind}`, message: USER_MESSAGES[kind], attempts: [] };
      }
    },
  };
}
