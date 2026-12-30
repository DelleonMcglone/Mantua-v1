/**
 * The one switch of the Sports Agent on the shared agent infrastructure
 * (D-204). Read here because `env.ts` is under the review freeze. Anything
 * but "1" is the chat as it was (`agent-chat.ts`): unset it to roll back.
 */
export const sportsAgentOnInfra = (value = process.env["AGENT_INFRA_AGENT"]): boolean =>
  value === "1";
