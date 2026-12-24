/**
 * The four capability switches (capability plan section 14, A1). Every one
 * is off unless the owner sets it, is read on its own, and enables nothing
 * else. A capability that needs another asks for both and refuses with a
 * reason when one is off.
 *
 * Read on the server at the time of the request. The client learns of a
 * capability from the response only, so a stale page cannot turn one on.
 */
import { env } from "../env.ts";

export type Capability = "MARKET_INTEL" | "PORTFOLIO_INTEL" | "EXEC_SIM_ROUTING" | "AGENT_INFRA";
export type Audience = "operator" | "user";
export type CapabilitySettings = Readonly<Partial<Record<Capability, string | undefined>>>;

/** Capabilities that may never be opened to users, whatever the setting says. */
const OPERATOR_ONLY: ReadonlySet<Capability> = new Set(["EXEC_SIM_ROUTING", "AGENT_INFRA"]);

/**
 * @param capability which switch
 * @param audience who is asking: an authorized operator, or a user
 * @returns true only for a value that names this audience; anything else is off
 */
export function capabilityOn(
  capability: Capability,
  audience: Audience,
  settings: CapabilitySettings = env,
): boolean {
  const value = settings[capability];
  if (audience === "user") return value === "users" && !OPERATOR_ONLY.has(capability);
  return value === "operator" || (value === "users" && !OPERATOR_ONLY.has(capability));
}
