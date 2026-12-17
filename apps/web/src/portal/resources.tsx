import { useEffect, useState } from 'react';
import {
  Layers,
  Cpu,
  Cog,
  Megaphone,
  Monitor,
  Folder,
  Search,
  ArrowRight,
  ArrowUpRight,
  Download,
  Link2,
  Check,
  Pin,
  Plus,
  FileText,
  BookOpen,
  Box,
  Code2,
  Pencil,
  Settings2,
  LockKeyhole,
} from 'lucide-react';
import type { Entry, PageProps } from './model';
import { request, type User } from './client';
import { saveFile, downloadableBlock } from './downloads';
import './resources.css';

type Resource = Entry & { path?: string; summary?: string };
const icons: Record<string, typeof Folder> = {
  mechanical: Cog,
  electrical: Cpu,
  outreach: Megaphone,
  it: Monitor,
};
const emptySections: NonNullable<PageProps['sections']> = [];
const initial = { section: '', q: '', category: '', tag: '', sort: '' };
type Filter = typeof initial;
function query(filter: Filter) {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(filter)) if (v) p.set(k, v);
  return p.size ? '?' + p : '';
}
function useFilters() {
  const [filter, set] = useState(() => {
    const params = new URLSearchParams(location.search);
    return Object.fromEntries(Object.keys(initial).map((k) => [k, params.get(k) ?? ''])) as Filter;
  });
  function change(patch: Partial<Filter>) {
    const next = { ...filter, ...patch };
    history.replaceState(history.state, '', '/resources' + query(next));
    set(next);
  }
  return { filter, change };
}
const extract = (r: Resource) => r.body?.replace(/\r\n/g, '\n').match(downloadableBlock);
const hasFile = (r: Resource) => r.url?.startsWith('/files/') || !!extract(r);
const unique = (s: string[]) => Array.from(new Set(s.filter(Boolean)));
const manage = '/manage?kind=resource';
function Share({ href, title }: { href: string; title: string }) {
  const [status, set] = useState('');
  useEffect(() => {
    if (status) {
      const t = setTimeout(() => set(''), 2000);
      return () => clearTimeout(t);
    }
  }, [status]);
  return (
    <button
      aria-label={'复制链接 · ' + title}
      onClick={async () => {
        const url = new URL(href, location.origin).href;
        try {
          await navigator.clipboard.writeText(url);
          set('已复制');
        } catch {
          window.prompt('复制资料链接', url);
        }
      }}
    >
      <span aria-live="polite">{status}</span>
      {status ? <Check size={20} /> : <Link2 size={20} />}
    </button>
  );
}
function ResourceRow({
  r,
  section,
  canEdit,
  params,
}: {
  r: Resource;
  section: string;
  canEdit: boolean;
  params: string;
}) {
  const destination = r.path ? '/work' + r.path : r.kind === 'tool' ? '/tool/' + r.id : '/resources/' + r.id;
  const download = extract(r);
  const Glyph =
    r.category === '代码仓库'
      ? Code2
      : r.category === 'CAD 模型' || r.category === '3D 打印'
        ? Box
        : r.category === '技术教程'
          ? BookOpen
          : FileText;
  return (
    <article className="res-row">
      <a className="res-title" href={destination + (r.kind === 'resource' && !r.path ? params : '')}>
        <Glyph size={28} aria-hidden />
        <div>
          <div className="res-meta">
            {r.pinned && (
              <strong>
                <Pin size={16} /> 置顶
              </strong>
            )}
            {[section, r.category, r.date].filter(Boolean).join('　/　')}
          </div>
          <h3>{r.title}</h3>
          {r.kind === 'resource' && r.category === 'FAQ' && <p>{r.body}</p>}
        </div>
      </a>
      <div className="res-actions">
        {canEdit && r.kind === 'resource' && !r.path && (
          <a href={manage + '&edit=' + r.id} aria-label={'编辑 · ' + r.title}>
            <Pencil size={19} />
          </a>
        )}
        <Share href={destination} title={r.title} />
        {r.url?.startsWith('/files/') ? (
          <a download href={r.url} aria-label={'下载 · ' + r.title}>
            <Download size={19} />
            下载
          </a>
        ) : download ? (
          <button onClick={() => saveFile(download[1], download[2])} aria-label={'下载 · ' + download[1]}>
            <Download size={19} />
            下载
          </button>
        ) : r.url?.startsWith('https://') && r.kind !== 'tool' ? (
          <a href={r.url} target="_blank" rel="noopener noreferrer" aria-label={'打开原站 · ' + r.title}>
            原站
            <ArrowUpRight size={19} />
          </a>
        ) : (
          <a
            href={destination + (r.kind === 'resource' && !r.path ? params : '')}
            aria-label={'查看 · ' + r.title}
          >
            查看
            <ArrowRight size={19} />
          </a>
        )}
      </div>
    </article>
  );
}

export function ResourceShelf({
  items,
  sections = emptySections,
  workspace,
}: PageProps & { workspace?: boolean }) {
  const { filter, change } = useFilters();
  const { section, category, q, tag, sort } = filter;
  const [role, setRole] = useState('');
  const [extra, setExtra] = useState<Resource[]>([]);
  const [failed, fail] = useState(false);
  useEffect(() => {
    let active = true;
    request<{ user: User | null }>('session')
      .then(({ user }) => {
        if (active) setRole(user?.role ?? '');
      })
      .catch(() => {});
    if (workspace)
      fetch('/api/v1/public-index', { credentials: 'omit' })
        .then((r) => r.json())
        .then(({ items }) => {
          if (active)
            setExtra(
              items
                .filter((r: Resource) => r.kind === 'resource' && r.path)
                .map((r: Resource) => ({
                  ...r,
                  id: 'work:' + r.path,
                  section: sections.find((s) => s.name === r.category || r.tags?.includes(s.name))?.id,
                })),
            );
        })
        .catch(() => {
          if (active) fail(true);
        });
    return () => {
      active = false;
    };
  }, [workspace, sections]);
  const canEdit = role === 'admin' || role === 'editor';
  const resources: Resource[] = [
    ...items.filter((i) => i.kind === 'resource'),
    ...items.filter((i) => i.kind === 'tool').map((i) => ({ ...i, category: '工具推荐' })),
    ...extra,
  ];
  const byId = new Map(sections.map((s) => [s.id, s.name]));
  const sectionOf = (r: Resource) => (r.section && byId.has(r.section) ? r.section : 'general');
  const bins = [{ id: '', name: '全部资料' }, ...sections];
  if (resources.some((i) => sectionOf(i) === 'general')) bins.push({ id: 'general', name: '通用资料' });
  const group = resources.filter((r) => !section || sectionOf(r) === section);
  const categories = unique([
    ...group.map((i) => i.category ?? ''),
    ...(group.some(hasFile) ? ['文件下载'] : []),
    category,
  ]);
  const tags = unique([...group.flatMap((r) => r.tags ?? []), tag]);
  const terms = q.toLowerCase().trim().split(/\s+/);
  const results = group
    .filter((r) => {
      if (category && r.category !== category && !(category === '文件下载' && hasFile(r))) return false;
      if (tag && !r.tags?.includes(tag)) return false;
      const text = [
        r.title,
        r.category,
        r.extra,
        r.body,
        r.date,
        byId.get(r.section ?? ''),
        ...(r.tags ?? []),
        r.summary,
      ]
        .join(' ')
        .toLowerCase();
      return terms.every((t) => text.includes(t));
    })
    .sort(
      (a, b) =>
        Number(!!b.pinned) - Number(!!a.pinned) ||
        (sort === 'title'
          ? a.title.localeCompare(b.title, 'zh-CN')
          : sort === 'date'
            ? (b.date ?? '').localeCompare(a.date ?? '')
            : 0),
    );
  return (
    <div className="res-library">
      <aside>
        <div role="group" aria-label="资料分区" className="res-bins">
          {bins.map(({ id, name }) => {
            const Icon = id ? (icons[id] ?? Folder) : Layers;
            return (
              <button
                key={id}
                aria-pressed={section === id}
                onClick={() => change({ section: id, category: '', tag: '' })}
              >
                <Icon size={21} />
                <span>{name}</span>
                <b>{id ? resources.filter((r) => sectionOf(r) === id).length : resources.length}</b>
              </button>
            );
          })}
        </div>
        <div className="res-ops">
          {canEdit && (
            <>
              <a className="btn" href={manage + '&new=1' + (byId.has(section) ? '&section=' + section : '')}>
                <Plus size={20} />
                新建资料
              </a>
              <a href={manage}>
                <Settings2 size={20} />
                {role === 'admin' ? '管理资料与分区' : '管理资料'}
              </a>
            </>
          )}
          {workspace && (
            <a href="/work/resources?team=1">
              <LockKeyhole size={20} />
              队内资料
            </a>
          )}
          <a href="/community/contribute?ref=resources">
            <ArrowUpRight size={20} />
            投稿资料
          </a>
        </div>
      </aside>
      <div className="res-main">
        <div className="res-find" role="search">
          <label className="res-query">
            <Search size={22} />
            <input
              type="search"
              aria-label="搜索资料"
              placeholder="搜索资料、代码、关键词"
              value={q}
              onChange={(e) => change({ q: e.target.value })}
            />
          </label>
          <select
            aria-label="资料类型"
            value={category}
            onChange={(e) => change({ category: e.target.value })}
          >
            <option value="">全部类型</option>
            {categories.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
          <select aria-label="资料标签" value={tag} onChange={(e) => change({ tag: e.target.value })}>
            <option value="">全部标签</option>
            {tags.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </div>
        <div className="res-count">
          <strong role="status">{results.length} 条资料</strong>
          {(q || category || tag || section || sort) && (
            <button onClick={() => change(initial)}>清除筛选</button>
          )}
          <select value={sort} aria-label="排列方式" onChange={(e) => change({ sort: e.target.value })}>
            <option value="">默认排序</option>
            <option value="date">日期优先</option>
            <option value="title">按标题</option>
          </select>
        </div>
        {failed && <p role="alert">工作区资料暂时未载入，请稍后刷新。</p>}
        {!results.length && (
          <div className="res-empty">
            <h3>{!group.length ? '这个分区还没有资料' : '没有匹配的资料'}</h3>
            <button className="btn ink" onClick={() => change(initial)}>
              查看全部资料
            </button>
          </div>
        )}
        {results.map((r) => (
          <ResourceRow
            key={r.id}
            r={r}
            section={byId.get(r.section ?? '') ?? '通用资料'}
            canEdit={canEdit}
            params={query(filter)}
          />
        ))}
        <div className="row res-foot">
          <a href="/community/question?ref=resources">
            向战队提问 <ArrowUpRight size={19} />
          </a>
          <a href="/tool">
            开源工具 <ArrowUpRight size={19} />
          </a>
        </div>
      </div>
    </div>
  );
}
