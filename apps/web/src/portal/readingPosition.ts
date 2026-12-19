import { useLayoutEffect, type MouseEvent } from 'react';

// Only remember the public path and its on-screen position on this history entry.
// Invitation fragments and identity data never need to cross pages.
const catalogs = new Set(['/team', '/media', '/resources', '/news', '/events', '/search']);
const index = location.pathname.replace(/\/$/, '');
const marker = '#return=';

export function rememberRow(event: MouseEvent<HTMLElement>) {
  if (
    !catalogs.has(index) ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    event.shiftKey
  )
    return;
  const link = (event.target as Element).closest<HTMLAnchorElement>('a[href]');
  if (
    !link ||
    link.target ||
    link.hasAttribute('download') ||
    link.origin !== location.origin ||
    link.pathname === index
  )
    return;
  const row = { path: link.pathname, y: link.getBoundingClientRect().top };
  history.replaceState({ ...history.state, row }, '');
}

export function returnUrl(indexUrl: string) {
  return indexUrl + marker + encodeURIComponent(location.pathname);
}

export function useReadingPosition() {
  useLayoutEffect(() => {
    if (!catalogs.has(index)) return;
    const explicit = location.hash.startsWith(marker);
    if (location.hash && !explicit) return;
    const row = explicit
      ? { path: new URLSearchParams(location.hash.slice(1)).get('return') }
      : history.state?.row;
    if (!row?.path || typeof row.path !== 'string') return;
    const { row: previous, ...other } = history.state ?? {};
    if (explicit || previous) history.replaceState(other, '', location.pathname + location.search);
    const main = document.querySelector('main')!;
    function restore() {
      const target = Array.from(main.querySelectorAll<HTMLAnchorElement>('a[href]')).find(
        (a) => a.origin === location.origin && a.pathname === row.path,
      );
      if (!target) {
        if (main.querySelector('[aria-busy="true"]')) return false;
        main.querySelector<HTMLInputElement>('input[type=search]')?.focus({ preventScroll: true });
        return true;
      }
      target.focus({ preventScroll: true });
      const box = target.getBoundingClientRect();
      const top = Number.isFinite(row.y)
        ? Math.min(innerHeight - 48, Math.max(0, row.y))
        : Math.max(0, (innerHeight - box.height) / 2);
      window.scrollBy({ top: box.top - top, behavior: 'instant' });
      return true;
    }
    if (restore()) return;
    // Reviewed work entries load separately. Once the visitor interacts, never steal focus back.
    const controller = new AbortController();
    const observer = new MutationObserver(() => {
      if (restore()) cancel();
    });
    function cancel() {
      observer.disconnect();
      controller.abort();
    }
    for (const event of ['pointerdown', 'keydown', 'wheel']) {
      window.addEventListener(event, cancel, { once: true, passive: true, signal: controller.signal });
    }
    observer.observe(main, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['aria-busy'],
    });
    return cancel;
  }, []);
}
