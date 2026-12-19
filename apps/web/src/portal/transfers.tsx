import { Check, Copy, Download, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

type Receipt = { key: string; url: string; state: 'copying' | 'copied' | 'manual' };

// A single active receipt per list prevents a late copy from claiming the wrong link.
export function useCopyReceipt() {
  const [receipt, set] = useState<Receipt>();
  const attempt = useRef(0);
  useEffect(() => {
    if (receipt?.state !== 'copied') return;
    const timer = setTimeout(() => set(undefined), 2300);
    return () => clearTimeout(timer);
  }, [receipt]);
  async function copy(key: string, url: string) {
    const ticket = ++attempt.current;
    set({ key, url, state: 'copying' });
    try {
      await navigator.clipboard.writeText(url);
      if (ticket === attempt.current) set({ key, url, state: 'copied' });
    } catch {
      if (ticket === attempt.current) set({ key, url, state: 'manual' });
    }
  }
  function clear() {
    attempt.current++;
    set(undefined);
  }
  return { receipt, copy, clear };
}

export function CopyLink({
  clipboard,
  id,
  href,
  title,
  caption = '复制',
}: {
  clipboard: ReturnType<typeof useCopyReceipt>;
  id: string;
  href: string;
  title: string;
  caption?: string;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const entry = useRef<HTMLInputElement>(null);
  const url = new URL(href, location.origin).href;
  const { receipt } = clipboard;
  const state = receipt?.key === id && receipt.url === url ? receipt.state : undefined;
  useEffect(() => {
    if (state === 'manual' && document.activeElement === trigger.current) entry.current?.select();
  }, [state]);
  function close() {
    clipboard.clear();
    trigger.current?.focus({ preventScroll: true });
  }
  return (
    <>
      <button
        className="copy-link"
        ref={trigger}
        aria-label={'复制链接 · ' + title}
        onClick={() => void clipboard.copy(id, url)}
        aria-busy={state === 'copying'}
      >
        {state === 'copied' ? <Check size={20} aria-hidden /> : <Copy size={19} aria-hidden />}
        <span role="status">{state === 'copied' ? '已复制' : state === 'copying' ? '复制中' : caption}</span>
      </button>
      {state === 'manual' && (
        <div
          className="manual-copy"
          onKeyDown={(e) => {
            if (e.key === 'Escape') close();
          }}
        >
          <label>
            请手动复制链接
            <input
              ref={entry}
              readOnly
              aria-label={title + '的链接'}
              value={url}
              onFocus={(e) => e.currentTarget.select()}
            />
          </label>
          <button aria-label="收起链接" onClick={close}>
            <X size={20} aria-hidden />
          </button>
        </div>
      )}
    </>
  );
}

// Browser downloads have no reliable file-written event. Report only the dispatch.
export function DownloadAction({
  filename,
  href,
  generate,
  className,
  caption = '下载',
}: {
  filename: string;
  href?: string;
  generate?: () => void;
  className?: string;
  caption?: string;
}) {
  const [status, report] = useState('');
  const timer = useRef<number>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  function send() {
    clearTimeout(timer.current);
    try {
      generate?.();
      report('已发起');
      timer.current = window.setTimeout(() => report(''), 2600);
    } catch {
      report('请重试');
    }
  }
  const content = (
    <>
      <Download size={19} aria-hidden />
      <span role="status">{status || caption}</span>
    </>
  );
  const props = {
    className: 'download-action ' + (className ?? ''),
    'aria-label': '下载 · ' + filename,
    onClick: send,
  };
  return href ? (
    <a {...props} href={href} download>
      {content}
    </a>
  ) : (
    <button type="button" {...props}>
      {content}
    </button>
  );
}
