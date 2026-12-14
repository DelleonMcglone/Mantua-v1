import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api.ts";
import { INBOX_PREF_TOPICS, type InboxPrefs, type InboxPrefTopic } from "./inbox-core.ts";

const ALL_ON = Object.fromEntries(INBOX_PREF_TOPICS.map((t) => [t, true])) as InboxPrefs;

/**
 * Which categories the signed-in user keeps under the bell (owner's spec,
 * 2026-12-13). A switch shows its new position at once and goes back if
 * the save fails.
 */
export function useInboxPrefs(): {
  prefs: InboxPrefs;
  ready: boolean;
  failed: boolean;
  setTopic: (topic: InboxPrefTopic, on: boolean) => void;
} {
  const [prefs, setPrefs] = useState<InboxPrefs>(ALL_ON);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    api
      .get<{ topics: InboxPrefs }>("/api/notifications/preferences")
      .then((res) => {
        if (!live) return;
        setPrefs({ ...ALL_ON, ...res.topics });
        setReady(true);
      })
      .catch(() => {
        // Signed out or offline: the switches stay hidden.
      });
    return () => {
      live = false;
    };
  }, []);

  const setTopic = useCallback(
    (topic: InboxPrefTopic, on: boolean) => {
      const before = prefs;
      const next = { ...prefs, [topic]: on };
      setPrefs(next);
      setFailed(false);
      api
        .patch<{ topics: InboxPrefs }>("/api/notifications/preferences", { topics: next })
        .catch(() => {
          setPrefs(before);
          setFailed(true);
        });
    },
    [prefs],
  );

  return { prefs, ready, failed, setTopic };
}
