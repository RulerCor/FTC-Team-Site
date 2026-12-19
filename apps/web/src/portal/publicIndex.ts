import { useEffect, useState } from 'react';

type PublicItem = {
  path: string;
  title: string;
  kind: string;
  summary: string;
  category?: string;
  tags?: string[];
};

// One reviewed, anonymous feed for the home page, the library, and the site search.
// It must never inherit a signed-in visitor's access to the team catalog.
export function usePublicIndex(enabled: boolean) {
  const [rows, show] = useState<PublicItem[]>([]);
  const [failed, fail] = useState(false);
  const [pending, wait] = useState(enabled);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const { signal } = controller;
    fetch('/api/v1/public-index', { credentials: 'omit', signal })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const { items } = await r.json();
        if (!Array.isArray(items)) throw new Error();
        if (!signal.aborted) show(items.filter((i) => i.path?.startsWith('/') && i.title));
      })
      .catch(() => {
        if (!signal.aborted) fail(true);
      })
      .finally(() => {
        if (!signal.aborted) wait(false);
      });
    return () => controller.abort();
  }, [enabled]);
  return { rows, pending, failed };
}
