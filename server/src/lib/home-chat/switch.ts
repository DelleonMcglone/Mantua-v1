/**
 * The one switch of the home chat on the shared agent infrastructure
 * (capability plan B4, customer surface). Read from the environment here
 * because `env.ts` is under the review freeze, as `INFERENCE_GATE` is.
 * Anything but "1" is the chat as it was: unset it to roll back.
 */
export const homeChatOnInfra = (value = process.env["AGENT_INFRA_CHAT"]): boolean => value === "1";
