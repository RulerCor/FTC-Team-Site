import { returnUrl } from './readingPosition';
import { useState } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, Play, Search } from 'lucide-react';
import type { Entry, PageProps } from './model';
import './library.css';
import { saveFile, downloadableBlock } from './downloads';
import { DownloadAction } from './transfers';
import { ResourceShelf } from './resources';

const routes: Record<string, string> = {
  team: '/team',
  member: '/team',
  timeline: '/team',
  news: '/news',
  resource: '/resources',
  photo: '/media',
  video: '/media',
  season: '/seasons',
  robot: '/seasons',
  mechanism: '/seasons',
  event: '/events',
  tool: '/tool',
};
const labels: Record<string, string> = {
  team: '战队介绍',
  member: '队员',
  timeline: '战队时间轴',
  news: '战队动态',
  resource: '资料',
  photo: '照片',
  video: '视频',
  season: '赛季',
  robot: '机器人',
  mechanism: '机构',
  event: '活动',
  tool: '工具',
};
const detailLink = (item: Entry) => routes[item.kind] + '/' + encodeURIComponent(item.id);
const formLink = (form: string, id: string) => '/community/' + form + '?ref=' + encodeURIComponent(id);
const newest = (a: Entry, b: Entry) => (b.date ?? '').localeCompare(a.date ?? '', 'zh', { numeric: true });
const isLeader = (entry: Entry) => /^(领导团队|管理层|领导层|leadership)$/i.test(entry.category ?? '');

function publicUrl(value?: string) {
  if (!value || !/^(https:\/\/|\/files\/)/.test(value)) return;
  try {
    const parsed = new URL(value, 'https://local.invalid');
    if (value.startsWith('/') && !parsed.pathname.startsWith('/files/')) return;
    return value;
  } catch {
    return;
  }
}

function picture(entry: Entry) {
  return publicUrl(entry.image) || (entry.kind === 'photo' ? publicUrl(entry.url) : undefined);
}

function Attachment({ item }: { item: Entry }) {
  const url = publicUrl(item.url);
  if (!url || (item.kind === 'photo' && url === picture(item))) return null;
  const local = url.startsWith('/');
  const pdf = /\.pdf(?:$|[?#])/i.test(url);
  const host = local ? '' : new URL(url).hostname;
  const name =
    item.kind === 'video'
      ? '打开视频'
      : pdf
        ? '阅读 PDF'
        : host === 'github.com'
          ? '查看代码仓库'
          : host === 'ftc-events.firstinspires.org'
            ? '查看 FIRST 官方记录'
            : local
              ? '打开文件'
              : '访问原站';
  return (
    <div className="row lib-actions">
      <a className="btn ink" href={url}>
        {name}
        {host && host !== 'ftc-events.firstinspires.org' && ' · ' + host} <ArrowUpRight aria-hidden />
      </a>
      {local && item.kind !== 'video' && (
        <DownloadAction className="btn outline" filename={item.title} href={url} caption="下载文件" />
      )}
    </div>
  );
}

function Reading({ body }: { body: string }) {
  // Named code fences are optional. Ordinary editor text stays plain text.
  const blocks = body.replace(/\r\n/g, '\n').split(downloadableBlock);
  return (
    <div className="lib-reading">
      {blocks.map((part, i) => {
        if (i % 3 === 1)
          return (
            <div className="lib-source" key={i}>
              <DownloadAction
                className="btn"
                filename={part}
                caption={'下载 ' + part}
                generate={() => saveFile(part, blocks[i + 1])}
              />
              <pre>
                <code>{blocks[i + 1]}</code>
              </pre>
            </div>
          );
        if (i % 3 === 2 || !part.trim()) return null;
        return part
          .trim()
          .split(/\n{2,}/)
          .map((paragraph, j) => (
            <p className="copy" key={i + '-' + j}>
              {paragraph}
            </p>
          ));
      })}
    </div>
  );
}

function Connections({ item, items }: { item: Entry; items: Entry[] }) {
  const links = items
    .filter(
      (other) =>
        other.id !== item.id &&
        Object.hasOwn(routes, other.kind) &&
        (other.id === item.related ||
          other.related === item.id ||
          (item.kind === 'news' && other.kind === 'news' && item.related && other.related === item.related)),
    )
    .sort(newest);
  if (!links.length) return null;
  return (
    <section className="piece lib-connections">
      <h2>{item.category === '项目跟进' ? '项目记录' : '相关内容'}</h2>
      {links.map((link) => (
        <a key={link.id} href={detailLink(link)} className="lib-link">
          <span>{[link.date, labels[link.kind]].filter(Boolean).join(' · ')}</span>
          <strong>{link.title}</strong>
          <ArrowRight aria-hidden />
        </a>
      ))}
    </section>
  );
}

function Detail({
  list,
  items,
  slug,
  path,
  back,
}: {
  list: Entry[];
  items: Entry[];
  slug: string;
  path: string;
  back: string;
}) {
  const item = list.find((entry) => entry.id === slug);
  const backLink = (
    <a className="lib-back" href={returnUrl(path)}>
      <ArrowLeft aria-hidden />
      返回{back}
    </a>
  );
  if (!item)
    return (
      <section className="piece lib-root">
        {backLink}
        <h2>未找到这条内容</h2>
        <p>链接可能有误，或内容已撤下。</p>
      </section>
    );
  const url = publicUrl(item.url);
  const image = picture(item);
  const video = item.kind === 'video' && url && /\.(mp4|webm|ogv|mov)(?:$|[?#])/i.test(url);
  const meta = [item.date, item.category || labels[item.kind], item.extra, ...(item.tags ?? [])].filter(
    Boolean,
  );
  return (
    <div className="lib-root">
      {backLink}
      <article className="piece">
        <h2>{item.title}</h2>
        <p className="lib-meta">{meta.join(' · ')}</p>
        {video ? (
          <video
            className="lib-view"
            controls
            playsInline
            preload="metadata"
            poster={image}
            src={url}
            aria-label={item.title}
          />
        ) : (
          image && (
            <a className="lib-original" href={image} aria-label={'查看原图 · ' + item.title}>
              <img className="lib-view" src={image} alt={item.title} />
            </a>
          )
        )}
        {item.body && <Reading body={item.body} />}
        <Attachment item={item} />
        {item.kind === 'resource' && url?.startsWith('/files/') && /\.pdf(?:$|[?#])/i.test(url) && (
          <iframe className="lib-pdf" title={item.title} src={url} loading="lazy" />
        )}
        {item.kind === 'resource' && (
          <div className="row lib-actions">
            <a className="btn outline" href={formLink('feedback', item.id)}>
              反馈资料问题
            </a>
            <a className="btn outline" href={formLink('question', item.id)}>
              向战队提问
            </a>
          </div>
        )}
        {item.kind === 'news' && item.category === '项目跟进' && (
          <a className="btn outline" href={formLink('engineering', item.id)}>
            提出工程问题
          </a>
        )}
      </article>
      <Connections item={item} items={items} />
    </div>
  );
}

export function Team({ items, team, name, slug }: PageProps) {
  const list = items.filter((item) => routes[item.kind] === '/team');
  if (slug) return <Detail {...{ list, items, slug }} path="/team" back="战队介绍" />;
  const intro = list.filter((item) => item.kind === 'team');
  const history = list.filter((item) => item.kind === 'timeline').sort((a, b) => newest(b, a));
  const members = list.filter((item) => item.kind === 'member');
  return (
    <div className="lib-root">
      <section className="piece lib-intro">
        <div className="lib-number" data-long={team.length > 5 || undefined} aria-label={'FTC ' + team}>
          <span>FTC</span>
          <strong>#{team}</strong>
        </div>
        <div>
          <h2>{intro[0]?.title || name}</h2>
          {intro[0]?.body && <p className="copy">{intro[0].body}</p>}
          {intro[0] && <Attachment item={intro[0]} />}
        </div>
      </section>
      {intro[0] && picture(intro[0]) && (
        <img className="lib-view" src={picture(intro[0])} alt={intro[0].title} />
      )}
      {intro.slice(1).map((item) => (
        <section key={item.id} className="piece">
          <h2>{item.title}</h2>
          {picture(item) && <img loading="lazy" className="lib-view" src={picture(item)} alt={item.title} />}
          <p className="copy">{item.body}</p>
          <Attachment item={item} />
        </section>
      ))}
      {history.length > 0 && (
        <section className="piece">
          <div className="split">
            <h2>战队时间轴</h2>
            <a href="/seasons">
              赛季档案 <ArrowRight aria-hidden />
            </a>
          </div>
          <ol className="lib-timeline">
            {history.map((item) => (
              <li key={item.id}>
                <a href={detailLink(item)}>
                  <strong>{item.date}</strong>
                  <div>
                    <h3>{item.title}</h3>
                    {item.body && <p>{item.body}</p>}
                  </div>
                  <ArrowRight aria-hidden />
                </a>
              </li>
            ))}
          </ol>
        </section>
      )}
      {[true, false].map((leader) => {
        const group = members.filter((item) => isLeader(item) === leader);
        if (!group.length) return null;
        return (
          <section className="piece" key={String(leader)}>
            <h2>{leader ? '领导团队' : '队员'}</h2>
            <div className="lib-members">
              {group.map((item) => (
                <a href={detailLink(item)} key={item.id}>
                  {picture(item) && <img loading="lazy" src={picture(item)} alt="" />}
                  <div>
                    <h3>
                      {item.title} <ArrowUpRight aria-hidden />
                    </h3>
                    <strong>{[item.extra, ...(item.tags ?? [])].filter(Boolean).join(' · ')}</strong>
                    {item.body && <p className="lib-preview">{item.body}</p>}
                  </div>
                </a>
              ))}
            </div>
          </section>
        );
      })}
      <section className="piece">
        <h2>加入战队</h2>
        {!members.length && (
          <p className="copy">队员简介尚未公开。想了解分工或参与方式，可以直接向战队提问。</p>
        )}
        <div className="row">
          <a className="btn ink" href={formLink('join', intro[0]?.id || team)}>
            申请加入 {team}
          </a>
          <a className="btn outline" href={formLink('question', intro[0]?.id || team)}>
            向战队提问
          </a>
        </div>
      </section>
    </div>
  );
}

function Photos({ list, query = '' }: { list: Entry[]; query?: string }) {
  return (
    <div className="lib-gallery">
      {list.map((item) => (
        <a key={item.id} href={detailLink(item) + query}>
          <div className="lib-frame">
            {picture(item) && <img loading="lazy" alt="" src={picture(item)} />}
            {item.kind === 'video' && (
              <span>
                <Play aria-hidden />
                视频
              </span>
            )}
          </div>
          <h3>{item.title}</h3>
          <p>{[item.date, item.category, item.extra, ...(item.tags ?? [])].filter(Boolean).join(' · ')}</p>
        </a>
      ))}
    </div>
  );
}

export function Memories({ items }: PageProps) {
  const list = items
    .filter((entry) => entry.kind === 'photo' && picture(entry))
    .sort(newest)
    .slice(0, 3);
  if (!list.length) return null;
  return (
    <section className="piece lib-root lib-strip">
      <div className="split">
        <h2>战队影像</h2>
        <a href="/media?type=photo">
          查看相册 <ArrowRight aria-hidden />
        </a>
      </div>
      <Photos list={list} />
    </section>
  );
}

function Rows({ list, query }: { list: Entry[]; query: string }) {
  return (
    <div className="lib-rows">
      {list.map((item) => {
        const link = detailLink(item) + query;
        return (
          <a href={link} key={item.id} className="lib-row">
            {picture(item) && <img src={picture(item)} loading="lazy" alt="" />}
            <div>
              <p className="lib-meta">
                {[item.category || labels[item.kind], item.date, ...(item.tags ?? [])]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              <h3>{item.title}</h3>
              {item.body && <p className="lib-preview">{item.body.split('\n')[0]}</p>}
            </div>
            <ArrowRight aria-hidden />
          </a>
        );
      })}
    </div>
  );
}

const indexNames = { '/resources': '资料库', '/news': '新闻公告', '/media': '影像中心' };
const unique = (values: string[]) => Array.from(new Set(values.filter(Boolean)));
type Filters = { q: string; category: string; tag: string; type: string };
const clear: Filters = { q: '', category: '', tag: '', type: '' };
function filterQuery(filters: Filters) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  return params.size ? '?' + params.toString() : '';
}

function Catalog({ items, slug, path }: PageProps & { path: keyof typeof indexNames }) {
  const list = items
    .filter((entry) => routes[entry.kind] === path && (entry.kind !== 'photo' || picture(entry)))
    .sort(newest);
  const media = path === '/media';

  const [filters, setFilters] = useState<Filters>(() => {
    const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
    return {
      q: params.get('q') ?? '',
      category: params.get('category') ?? '',
      tag: params.get('tag') ?? '',
      type: media ? (params.get('type') ?? '') : '',
    };
  });
  function change(patch: Partial<Filters>) {
    const next = { ...filters, ...patch };
    setFilters(next);
    if (location.pathname === path || location.pathname === path + '/') {
      history.replaceState(history.state, '', path + filterQuery(next) + location.hash);
    }
  }
  const query = filterQuery(filters);
  const back = indexNames[path];
  if (slug) return <Detail {...{ list, items, slug, back }} path={path + query} />;
  const { q, category, tag, type } = filters;
  const typed = list.filter((item) => !type || type === item.kind);
  const groups = unique([...typed.map((item) => item.category || ''), category]);
  const tags = unique([...typed.flatMap((item) => item.tags ?? []), tag]);
  const terms = q.toLowerCase().trim().split(/\s+/);
  function matchesFilter(item: Entry) {
    if (category && category !== item.category) return false;
    if (tag && !item.tags?.includes(tag)) return false;
    const fields = [item.title, item.body, item.date, item.category, item.extra, ...(item.tags ?? [])]
      .join(' ')
      .toLowerCase();
    return terms.every((word) => fields.includes(word));
  }
  const matches = typed.filter(matchesFilter);
  const total = matches.length;
  return (
    <div className="lib-root">
      {media && (
        <div className="lib-switch" role="group" aria-label="媒体类型">
          {['', 'photo', 'video'].map((value) => (
            <button
              type="button"
              key={value}
              aria-pressed={type === value}
              onClick={() => change({ type: value, category: '', tag: '' })}
            >
              {value ? (value === 'photo' ? '图片相册' : '视频中心') : '全部'}
            </button>
          ))}
        </div>
      )}
      {list.length > 0 ? (
        <div>
          <div>
            <div className="lib-filters" role="search" aria-label={back}>
              <label className="lib-search">
                {'搜索' + back}
                <span>
                  <Search size={20} aria-hidden />
                  <input
                    type="search"
                    placeholder="标题、正文或标签"
                    maxLength={120}
                    value={q}
                    onChange={(e) => change({ q: e.target.value })}
                  />
                </span>
              </label>
              {groups.length > 0 && (
                <label>
                  分类
                  <select value={category} onChange={(e) => change({ category: e.target.value, tag: '' })}>
                    <option value="">全部分类</option>
                    {groups.map((group) => (
                      <option key={group}>{group}</option>
                    ))}
                  </select>
                </label>
              )}
              {tags.length > 0 && (
                <label>
                  标签
                  <select value={tag} onChange={(e) => change({ tag: e.target.value })}>
                    <option value="">全部标签</option>
                    {tags.map((value) => (
                      <option key={value}>{value}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <div className="split lib-count">
              <h2 className="result-count">
                <span role="status">{total ? '共 ' + total + ' 条' : '没有匹配的内容'}</span>
              </h2>
              {Object.values(filters).some(Boolean) && (
                <button
                  type="button"
                  onClick={() => {
                    change(clear);
                    document
                      .querySelector<HTMLInputElement>('.lib-search input')
                      ?.focus({ preventScroll: true });
                  }}
                >
                  清除筛选
                </button>
              )}
            </div>
            {media ? <Photos list={matches} query={query} /> : <Rows list={matches} query={query} />}
          </div>
        </div>
      ) : (
        <p className="copy">
          {media
            ? type === 'video'
              ? '暂无公开视频。'
              : type === 'photo'
                ? '暂无公开照片。'
                : '暂无公开照片或视频。'
            : '暂无公开内容。'}
        </p>
      )}
      <div className="row lib-actions">
        <a className="btn ink" href="/seasons">
          赛季档案
        </a>
        <a className="btn outline" href="/events">
          战队活动
        </a>
        {!media && (
          <a className="btn outline" href={formLink('engineering', 'news')}>
            提出工程问题
          </a>
        )}
      </div>
    </div>
  );
}
export function Resources(props: PageProps & { workspace?: boolean }) {
  const { items, slug } = props;
  if (slug)
    return (
      <Detail
        list={items.filter((i) => i.kind === 'resource')}
        items={items}
        slug={slug}
        path={'/resources' + location.search}
        back="资料库"
      />
    );
  return <ResourceShelf {...props} />;
}
export function News(props: PageProps) {
  return <Catalog {...props} path="/news" />;
}
export function Media(props: PageProps) {
  return <Catalog {...props} path="/media" />;
}
