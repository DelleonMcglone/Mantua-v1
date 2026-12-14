import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api.ts";
import { INBOX_PREF_TOPICS, type InboxPrefs, type InboxPrefTopic } from "./inbox-core.ts";

export interface EmailPref {
  on: boolean;
  address: string | null;
}
const NO_EMAIL: EmailPref = { on: false, address: null };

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
  /** Email delivery: whether it is on, and the address it goes to (name hidden). */
  email: EmailPref;
  setEmail: (on: boolean) => void;
} {
  const [prefs, setPrefs] = useState<InboxPrefs>(ALL_ON);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [email, setEmailState] = useState<EmailPref>(NO_EMAIL);

  useEffect(() => {
    let live = true;
    api
      .get<{ topics: InboxPrefs; email?: EmailPref }>("/api/notifications/preferences")
      .then((res) => {
        if (!live) return;
        setPrefs({ ...ALL_ON, ...res.topics });
        setEmailState(res.email ?? NO_EMAIL);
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

  const setEmail = useCallback(
    (on: boolean) => {
      const before = email;
      setEmailState({ ...email, on });
      setFailed(false);
      api
        .patch<{ email: EmailPref }>("/api/notifications/preferences", { email: on })
        .then((res) => {
          setEmailState(res.email);
        })
        .catch(() => {
          setEmailState(before);
          setFailed(true);
        });
    },
    [email],
  );

  return { prefs, ready, failed, setTopic, email, setEmail };
}
