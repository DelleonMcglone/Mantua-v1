/**
 * The four capability switches (capability plan section 14, A1). Every one
 * is off unless the owner sets it, is read on its own, and enables nothing
 * else. A capability that needs another asks for both and refuses with a
 * reason when one is off.
 *
 * Read on the server, never by the client: a page learns of a capability from
 * the response only, so a stale one cannot turn it on. The settings are parsed
 * once, when the server starts, so a change takes effect with the next deploy.
 */
import { env } from "../env.ts";

export type Capability = "MARKET_INTEL" | "PORTFOLIO_INTEL" | "EXEC_SIM_ROUTING" | "AGENT_INFRA";
export type Audience = "operator" | "user";
export type CapabilitySettings = Readonly<Partial<Record<Capability, string | undefined>>>;

/** Capabilities that may never be opened to users, whatever the setting says. */
const OPERATOR_ONLY: ReadonlySet<Capability> = new Set(["EXEC_SIM_ROUTING", "AGENT_INFRA"]);

/**
 * @param capability which switch
 * @param audience who is asking. The caller has already proved it: this
 *   function authorizes nobody
 * @returns true only for a value that names this audience; anything else,
 *   an unknown audience included, is off
 */
export function capabilityOn(
  capability: Capability,
  audience: Audience,
  settings: CapabilitySettings = env,
): boolean {
  const value = settings[capability];
  const asked: string = audience; // a caller around the types is refused too
  if (asked === "user") return value === "users" && !OPERATOR_ONLY.has(capability);
  if (asked !== "operator") return false;
  return value === "operator" || (value === "users" && !OPERATOR_ONLY.has(capability));
}
