import { useEffect, useState } from "react";
import { PanelHeader } from "@/components/shell/PanelHeader.tsx";
import { PanelSubHeader } from "@/components/shell/PanelSubHeader.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { api, ApiError } from "@/lib/api.ts";
import { handleProblem, type ProfileResponse } from "./public-page-core.ts";

/**
 * Task 070 / AE-005, D-151 — the user's control of their agent's public
 * page: claim a handle, name the agent, write a bio, make the page
 * public. Every change is one PATCH the server validates and audits.
 */

interface IdentityValues {
  handle: string;
  displayName: string;
  bio: string;
  isPublic: boolean;
}
const EMPTY_IDENTITY: IdentityValues = { handle: "", displayName: "", bio: "", isPublic: true };

export function PublicPagePanel({
  onClose,
  onOpenPublicPage,
}: {
  onClose?: () => void;
  onOpenPublicPage: (handle: string) => void;
}) {
  const [loaded, setLoaded] = useState<ProfileResponse | null>(null);
  const [identity, setIdentity] = useState<IdentityValues>(EMPTY_IDENTITY);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<ProfileResponse>("/api/agent/profile")
      .then((r) => {
        setLoaded(r);
        if (r.profile) {
          const { handle, displayName, bio, isPublic } = r.profile;
          setIdentity({ handle, displayName, bio, isPublic });
        }
      })
      .catch(() => {
        setLoaded({ profile: null, pageUrl: null });
      });
  }, []);

  const save = async () => {
    setSaving(true);
    setNotice(null);
    try {
      const r = await api.patch<ProfileResponse>("/api/agent/profile", identity);
      setLoaded(r);
      setNotice("Saved.");
    } catch (err) {
      setNotice(err instanceof ApiError ? err.message : "Could not save.");
    } finally {
      setSaving(false);
    }
  };

  const problem = handleProblem(identity.handle);
  const canSave = !saving && problem === null && identity.displayName.trim().length >= 2;
  const claimed = loaded?.profile ?? null;

  return (
    <>
      <PanelHeader />
      <PanelSubHeader
        title="Public page"
        subtitle="A public record of your agent's trades and forecasts, derived from chain-verified fills and never edited."
        {...(onClose ? { onClose } : {})}
      />
      <div className="flex-1 overflow-auto px-5 pb-6">
        <section className="rounded-md border border-border-soft px-4 py-3.5 flex flex-col gap-2.5">
          <h3 className="text-[11px] font-medium uppercase tracking-wider text-text-mute">
            Identity
          </h3>
          <label className="text-[12.5px] flex flex-col gap-1">
            <span className="text-text-dim">Handle (public URL /agents/…)</span>
            <Input
              value={identity.handle}
              onChange={(e) => {
                setIdentity({ ...identity, handle: e.target.value.toLowerCase() });
              }}
              placeholder="sideline_sage"
              maxLength={24}
            />
            {identity.handle && problem && <span className="text-[11px] text-red">{problem}</span>}
          </label>
          <label className="text-[12.5px] flex flex-col gap-1">
            <span className="text-text-dim">Display name</span>
            <Input
              value={identity.displayName}
              onChange={(e) => {
                setIdentity({ ...identity, displayName: e.target.value });
              }}
              maxLength={48}
            />
          </label>
          <label className="text-[12.5px] flex flex-col gap-1">
            <span className="text-text-dim">Bio</span>
            <Input
              value={identity.bio}
              onChange={(e) => {
                setIdentity({ ...identity, bio: e.target.value });
              }}
              maxLength={280}
            />
          </label>
          <label className="flex items-center gap-2 text-[12.5px]">
            <input
              type="checkbox"
              checked={identity.isPublic}
              onChange={(e) => {
                setIdentity({ ...identity, isPublic: e.target.checked });
              }}
            />{" "}
            Public performance page
          </label>
          <div className="flex items-center gap-3">
            <Button size="sm" variant="primary" disabled={!canSave} onClick={() => void save()}>
              Save
            </Button>
            {claimed && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  onOpenPublicPage(claimed.handle);
                }}
              >
                View public page
              </Button>
            )}
            {notice && <span className="text-[12px] text-text-dim">{notice}</span>}
          </div>
        </section>
      </div>
    </>
  );
}
