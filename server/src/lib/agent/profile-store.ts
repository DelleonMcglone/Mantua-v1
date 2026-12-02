import { eq } from "drizzle-orm";
import { z } from "zod";
import type { DB } from "../../db/client.ts";
import { agentProfiles, type AgentProfile } from "../../db/schema/reputation.ts";
import { env } from "../../env.ts";

/**
 * Task 070 / AE-005, D-151 — persistence for the agent's public profile:
 * the one row a user writes (handle, name, bio, visibility). The ledger
 * the page shows is derived on read (`ledger-read.ts`), never stored here.
 */

export const handleSchema = z
  .string()
  .regex(/^[a-z0-9_]{3,24}$/, "3–24 lower-case letters, digits or underscores");

export const profilePatchSchema = z
  .object({
    handle: handleSchema.optional(),
    displayName: z.string().trim().min(2).max(48).optional(),
    bio: z.string().trim().max(280).optional(),
    isPublic: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "empty patch" });
export type ProfilePatch = z.infer<typeof profilePatchSchema>;

export interface ProfileView {
  handle: string;
  displayName: string;
  bio: string;
  walletAddress: string;
  isPublic: boolean;
  updatedAt: string;
}

export function viewFromRow(row: AgentProfile): ProfileView {
  return {
    handle: row.handle,
    displayName: row.displayName,
    bio: row.bio,
    walletAddress: row.walletAddress,
    isPublic: row.isPublic,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** The public page's URL for a handle. */
export function publicPageUrl(handle: string): string {
  return `${env.PUBLIC_APP_URL.replace(/\/$/, "")}/agents/${handle}`;
}

export async function readProfileByUser(db: DB, userId: string): Promise<AgentProfile | null> {
  const rows = await db
    .select()
    .from(agentProfiles)
    .where(eq(agentProfiles.userId, userId))
    .limit(1);
  return rows.at(0) ?? null;
}

export async function readProfileByHandle(db: DB, handle: string): Promise<AgentProfile | null> {
  const rows = await db
    .select()
    .from(agentProfiles)
    .where(eq(agentProfiles.handle, handle.toLowerCase()))
    .limit(1);
  return rows.at(0) ?? null;
}

/** A first write without the fields a profile cannot exist without. */
export class ProfileIncompleteError extends Error {
  constructor() {
    super("A new profile needs a handle and a display name.");
    this.name = "ProfileIncompleteError";
  }
}

/** Create or update the user's profile. A first write needs a handle and a name. */
export async function upsertProfile(
  db: DB,
  userId: string,
  walletAddress: string,
  patch: ProfilePatch,
): Promise<AgentProfile> {
  const existing = await readProfileByUser(db, userId);
  if (!existing) {
    const { handle, displayName } = patch;
    if (!handle || !displayName) {
      throw new ProfileIncompleteError();
    }
    const [row] = await db
      .insert(agentProfiles)
      .values({
        userId,
        walletAddress: walletAddress.toLowerCase(),
        handle,
        displayName,
        bio: patch.bio ?? "",
        isPublic: patch.isPublic ?? true,
      })
      .returning();
    return row;
  }
  const [row] = await db
    .update(agentProfiles)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(agentProfiles.id, existing.id))
    .returning();
  return row;
}
