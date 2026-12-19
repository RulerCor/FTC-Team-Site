import { ArrowUpRight, Search } from 'lucide-react';
import { useRef, useState } from 'react';
import { kinds, pages } from './schema';
import type { PageProps } from './model';
import { usePublicIndex } from './publicIndex';
import './find.css';

const workKinds: Record<string, string> = {
  post: 'news',
  profile: 'team',
  resource: 'resources',
  season: 'seasons',
};
const normalize = (v: string) => v.normalize('NFKC').toLowerCase().trim();
export function Find({ items, sections, workspace }: PageProps & { workspace?: boolean }) {
  const { rows, pending, failed } = usePublicIndex(!!workspace);
  const params = new URLSearchParams(location.search);
  const input = useRef<HTMLInputElement>(null);
  const [query, set] = useState(() => params.get('q')?.slice(0, 100) ?? '');
  const [scope, select] = useState(() => params.get('in') ?? '');
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  const departments = new Map(sections?.map((s) => [s.id, s.name]));
  const records = [
    ...items
      .filter((i) => kinds[i.kind]?.[1])
      .map((i) => ({
        title: i.title,
        kind: kinds[i.kind][0],
        group: kinds[i.kind][1],
        href: '/' + kinds[i.kind][1] + '/' + encodeURIComponent(i.id),
        content: [i.category, departments.get(i.section ?? ''), i.body, i.extra, i.date, ...(i.tags ?? [])],
      })),
    ...rows.map((i) => ({
      title: i.title,
      kind: '工作区发布',
      group: workKinds[i.kind] ?? 'work',
      href: '/work' + i.path,
      content: [i.category, i.summary, ...(i.tags ?? [])],
    })),
  ];
  const groups = [...new Set(records.map((i) => i.group))];
  const matches = records.filter((i) => {
    if (!terms.length) return true;
    const haystack = normalize([i.title, i.kind, pages[i.group], ...i.content].join(' '));
    return terms.every((t) => haystack.includes(t));
  });
  const score = (title: string) => terms.filter((t) => normalize(title).includes(t)).length;
  const visible = matches
    .filter((i) => !scope || scope === i.group)
    .sort((a, b) => score(b.title) - score(a.title));

  function update(q: string, group: string) {
    set(q);
    select(group);
    const next = new URLSearchParams();
    if (q) next.set('q', q);
    if (group) next.set('in', group);
    history.replaceState(history.state, '', '/search' + (next.size ? '?' + next : ''));
  }
  return (
    <div className="site-find">
      <div role="search" className="find-fields">
        <label>
          <Search aria-hidden />
          <input
            ref={input}
            autoFocus={!params.has('q') && !history.state?.row}
            aria-label="关键词"
            type="search"
            placeholder="搜索战队、赛季、新闻或资料"
            maxLength={100}
            value={query}
            onChange={(e) => update(e.target.value, scope)}
          />
        </label>
        <select aria-label="搜索栏目" value={scope} onChange={(e) => update(query, e.target.value)}>
          <option value="">全部栏目（{matches.length}）</option>
          {groups.map((g) => (
            <option key={g} value={g}>
              {pages[g] ?? '工作区'}（{matches.filter((i) => i.group === g).length}）
            </option>
          ))}
          {scope && !groups.includes(scope) && <option value={scope}>未找到栏目</option>}
        </select>
      </div>
      <div className="split find-tally">
        <strong role="status">{pending ? '正在读取公开目录…' : visible.length + ' 条结果'}</strong>
        {(query || scope) && (
          <button
            onClick={() => {
              update('', '');
              input.current?.focus();
            }}
          >
            清除筛选
          </button>
        )}
      </div>
      {failed && <p role="alert">工作区公开目录暂时无法读取，以下仅显示官网内容。</p>}
      <div className="entries" aria-busy={pending}>
        {visible.map((i) => (
          <a key={i.href} href={i.href} className="entry">
            <span>{i.kind}</span>
            <h2>{i.title}</h2>
            <ArrowUpRight aria-hidden className="go" />
          </a>
        ))}
        {!pending && !visible.length && <p>没有找到相关内容。可以减少关键词，或切换到全部栏目。</p>}
      </div>
    </div>
  );
}
