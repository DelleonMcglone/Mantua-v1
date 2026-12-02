/**
 * Social posts — the process's one set of reads, built from the
 * environment. A source without its credentials is "not connected"; with
 * neither, the chat is not given the tool at all.
 */

import { env } from "../../env.ts";
import { productionSocialDeps, type SocialConfig } from "./game-posts.ts";

/**
 * @param e the environment's social settings
 * @returns the credentials that are complete
 */
export function socialConfig(e: {
  X_API_BEARER_TOKEN?: string | undefined;
  REDDIT_CLIENT_ID?: string | undefined;
  REDDIT_CLIENT_SECRET?: string | undefined;
  REDDIT_USER_AGENT?: string | undefined;
}): SocialConfig {
  return {
    xBearer: e.X_API_BEARER_TOKEN,
    reddit:
      e.REDDIT_CLIENT_ID && e.REDDIT_CLIENT_SECRET && e.REDDIT_USER_AGENT
        ? {
            clientId: e.REDDIT_CLIENT_ID,
            clientSecret: e.REDDIT_CLIENT_SECRET,
            userAgent: e.REDDIT_USER_AGENT,
          }
        : undefined,
  };
}

const config = socialConfig(env);

/** True when at least one social source has its credentials. */
export const socialConnected = (): boolean =>
  config.xBearer !== undefined || config.reddit !== undefined;

export const productionSocial = productionSocialDeps(config);
