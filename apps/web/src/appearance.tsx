import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { web } from './api';

const key = 'ftc-appearance';
const root = document.documentElement;
const listeners = new Set<() => void>();
function apply(lime: boolean) {
  root.dataset.theme = lime ? 'ion' : 'eclipse';
  const icon = document.querySelector<HTMLLinkElement>('link[rel=icon]');
  if (icon) icon.href = web(lime ? '/orbit.svg' : '/eclipse.svg');
  listeners.forEach((update) => update());
}
function subscribe(update: () => void) {
  listeners.add(update);
  return () => {
    listeners.delete(update);
  };
}
function restore() {
  try {
    apply(localStorage.getItem(key) === 'ion');
  } catch {
    apply(false);
  }
}
restore();
window.addEventListener('storage', (e) => {
  if (e.key === key || e.key === null) restore();
});
window.addEventListener('pageshow', (e) => {
  if (e.persisted) restore();
});
export function useIon() {
  return useSyncExternalStore(subscribe, () => root.dataset.theme === 'ion');
}
export function ThemeSwitch() {
  const ion = useIon();
  const label = '切换主题，当前为' + (ion ? '青柠轨道' : '赤红奇点');
  function switchTheme() {
    const next = !ion;
    const commit = () => {
      flushSync(() => apply(next));
      try {
        localStorage.setItem(key, next ? 'ion' : 'eclipse');
      } catch {
        /* Private browsing can disable storage. */
      }
    };
    if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      commit();
      return;
    }
    document.startViewTransition(async () => {
      commit();
      const hero = document.querySelector<HTMLImageElement>('.machine-cover .universe');
      if (hero)
        await Promise.race([
          hero.decode().catch(() => {}),
          new Promise((resolve) => setTimeout(resolve, 250)),
        ]);
    });
  }
  return (
    <button type="button" className="theme-switch" aria-label={label} title={label} onClick={switchTheme}>
      <span className="twin" aria-hidden />
      <span>切换主题</span>
    </button>
  );
}
