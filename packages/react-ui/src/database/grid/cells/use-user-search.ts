import { useEffect, useMemo, useState } from "react";

import type { MentionEntry, MentionProvider } from "../../../editor-provider";

const USER_SEARCH_TIMEOUT_MS = 10_000;

function useUserSearch(provider: MentionProvider | undefined, query: string) {
  const request = useMemo(() => ({ provider, query }), [provider, query]);
  const [result, setResult] = useState<{ request: typeof request; entries: MentionEntry[] | null }>();

  useEffect(() => {
    if (provider === undefined) return;
    // The provider owns transport; its search API does not accept a cancellation signal.
    let pending = true;
    const settle = (entries: MentionEntry[] | null) => {
      if (!pending) return;
      pending = false;
      window.clearTimeout(timeout);
      setResult({ request, entries });
    };
    const timeout = window.setTimeout(() => settle(null), USER_SEARCH_TIMEOUT_MS);
    async function search(catalog: MentionProvider) {
      try {
        const entries = await catalog.searchUsers(query.replace(/^@/, ""));
        if (!pending) return;
        const users = entries.filter(({ id }) => typeof id === "string" && id.trim() !== "");
        settle(Array.from(new Map(users.map((entry) => [entry.id, entry])).values()));
      } catch {
        settle(null);
      }
    }
    // Rejections are represented as a result and never escape the search.
    void search(provider);
    return () => {
      pending = false;
      window.clearTimeout(timeout);
    };
  }, [provider, query, request]);

  return result?.request === request ? result.entries : undefined;
}

export { useUserSearch };
