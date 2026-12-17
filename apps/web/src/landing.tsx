import { ThemeSwitch, useIon } from './appearance';
import { createRoot } from 'react-dom/client';
import { ArrowRight, ArrowUpRight, Menu, Search, UserRound, CalendarDays, FolderOpen } from 'lucide-react';
import { lazy, Suspense, useState, useEffect } from 'react';
import type { Site } from './api';
import { Hero } from './content';
import { LogoContext } from './portal/logo';
import { Brand, Modal } from './shell';
import '@fontsource/barlow-condensed/latin-800.css';
import './theme.css';
import './portal/portal.css';
import { pages, kinds } from './portal/schema';
import { type PublicData, request, reason } from './portal/client';
import { Team, News, Media, Resources, Memories } from './portal/library';
import { Seasons, Tool } from './portal/engineering';
import { Events, Support, BrandPage } from './portal/outreach';
import { Community } from './portal/community';
import type { PageProps } from './portal/model';
const Manage = lazy(() => import('./portal/manage'));
const [, page, slug = ''] = location.pathname.split('/');
const titles: Record<string, string> = { ...pages, manage: '网站管理', search: '站内搜索' };
const heading = Object.hasOwn(titles, page) ? titles[page] : '首页';
const sections: Record<string, React.ComponentType<PageProps>> = {
  team: Team,
  news: News,
  media: Media,
  seasons: Seasons,
  events: Events,
  support: Support,
  brand: BrandPage,
  resources: Resources,
  tool: Tool,
};
function Find({ items }: PageProps) {
  const [query, set] = useState('');
  const list = items.filter(
    (i) =>
      kinds[i.kind]?.[1] &&
      [i.title, i.body, i.extra, i.category, ...(i.tags ?? [])]
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <>
      <label>
        关键词
        <input autoFocus value={query} onChange={(e) => set(e.target.value)} type="search" />
      </label>
      <div className="entries">
        {list.map((i) => (
          <a href={'/' + kinds[i.kind][1] + '/' + i.id} className="entry" key={i.id}>
            <strong>{kinds[i.kind][0]}</strong>
            <h3>{i.title}</h3>
            <ArrowUpRight className="go" />
          </a>
        ))}
      </div>
      {!list.length && <p>没有找到相关内容，请更换关键词。</p>}
    </>
  );
}
function Reviewed() {
  const [rows, update] = useState<{ path: string; title: string; kind: string; summary: string }[]>([]);
  useEffect(() => {
    const cancel = new AbortController();
    fetch('/api/v1/public-index', { credentials: 'omit', signal: cancel.signal })
      .then((r) => r.json())
      .then((data) => {
        if (data.items) update(data.items);
      })
      .catch(() => {});
    return () => cancel.abort();
  }, []);
  const kind: Record<string, string> = {
    news: 'post',
    resources: 'resource',
    team: 'profile',
    seasons: 'season',
  };
  if (slug || (page && !kind[page])) return null;
  const visible = page ? rows.filter((i) => i.kind === kind[page]) : rows.slice(0, 6);
  if (!visible.length) return null;
  return (
    <section className="wrap piece paper">
      <h2>{page ? '更多' + pages[page] : '最新发布'}</h2>
      {visible.map((i) => (
        <a key={i.path} className="entry" href={'/work' + i.path}>
          <h3>{i.title}</h3>
          <p>{i.summary}</p>
          <ArrowUpRight className="go" />
        </a>
      ))}
    </section>
  );
}
function Shell({ items, wall, workspace, sections: departments }: PublicData) {
  const ion = useIon();
  const home = items.find((i) => i.kind === 'home'),
    name = home?.title || 'FTC Robotics',
    team = home?.category || 'FTC';
  const nav = items.find((i) => i.kind === 'navigation')?.tags ?? Object.keys(pages);
  const [open, set] = useState(false);
  const site: Site = {
    site: {
      title: name,
      teamNumber: team,
      logo: home?.url ? { url: home.url, thumbnail: home.url, alt: name } : undefined,
      summary: '',
    },
    navigation: { header: [], footer: [] },
    features: {},
    categories: [],
    currentSeason: null,
  };
  const props = { team, name, slug, items, sections: departments, workspace };
  const visible = Object.keys(pages).filter((id) => nav.includes(id));
  const links = (arr: string[]) =>
    arr.map((id) => (
      <a key={id} href={'/' + id} aria-current={page === id ? 'page' : undefined}>
        {pages[id]}
        <ArrowUpRight aria-hidden />
      </a>
    ));
  const current = items.find((i) => i.id === slug);
  useEffect(() => {
    document.title = [current?.title, page && heading, name + ' · FTC ' + team].filter(Boolean).join(' | ');
  }, [name, team, current]);
  const Section = Object.hasOwn(sections, page) ? sections[page] : undefined;
  const event = items
    .filter(
      (i) =>
        i.kind === 'event' && i.date && i.date >= new Date(Date.now() + 28800000).toISOString().slice(0, 10),
    )
    .sort((a, b) => a.date!.localeCompare(b.date!))[0];
  const picks = items
    .filter((i) => i.kind === 'news')
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    .slice(0, 3);
  return (
    <LogoContext.Provider value={home?.url || (ion ? '/orbit.svg' : '/eclipse.svg')}>
      <header className={page ? '' : 'over'} id="top">
        <div className="top">
          <Brand site={site} />
          <nav className="port-nav">
            {['team', 'seasons', 'events', 'resources', 'support']
              .filter((id) => visible.includes(id))
              .map((id) => (
                <div className="navitem" key={id}>
                  <a aria-current={page === id ? 'page' : undefined} href={'/' + id}>
                    {pages[id]}
                  </a>
                </div>
              ))}
          </nav>
          <div className="tools">
            <ThemeSwitch />
            <a href="/search" aria-label="搜索" className="icon">
              <Search />
            </a>
            <a className="account" href="/manage" aria-label="网站管理">
              <UserRound size={20} />
              <span>网站管理</span>
            </a>
            <button className="port-menu" aria-label="导航" onClick={() => set(true)}>
              <Menu />
              <span>菜单</span>
            </button>
          </div>
        </div>
      </header>
      {open && (
        <Modal title="全部栏目" close={() => set(false)}>
          <div className="port-directory">
            <a href="/">
              首页
              <ArrowUpRight />
            </a>
            {links(visible)}
            <a href="/manage">
              网站管理
              <ArrowUpRight />
            </a>
          </div>
        </Modal>
      )}
      <main data-page={page || 'home'}>
        {!page ? (
          <>
            <Hero
              site={site}
              city={home?.extra || ''}
              block={{
                id: 'intro',
                type: 'hero',
                heading: name,
                body: home?.body || 'FIRST 科技挑战赛机器人战队',
                image: home?.image ? { url: home.image, alt: '', thumbnail: home.image } : undefined,
                buttons: [
                  { label: '了解战队', href: '/team' },
                  { label: '探索赛季', href: '/seasons' },
                ].filter((a) => visible.includes(a.href.slice(1))),
              }}
            />
            <div id="feed">
              {event && visible.includes('events') && (
                <a href={'/events/' + event.id} className="port-next">
                  <div className="wrap">
                    <strong>
                      <CalendarDays size={21} />
                      下一场{event.category || '活动'}
                    </strong>
                    <time dateTime={event.date}>{event.date!.replaceAll('-', '.')}</time>
                    <h2>{event.title}</h2>
                    <ArrowUpRight size={30} />
                  </div>
                </a>
              )}
              <div className="wrap paper">
                {visible.includes('media') && <Memories {...props} />}
                {visible.includes('news') && !!picks.length && (
                  <section className="piece">
                    <div className="split">
                      <h2>战队动态</h2>
                      <a href="/news">
                        全部新闻 <ArrowRight />
                      </a>
                    </div>
                    {picks.map((i) => (
                      <a key={i.id} className="entry" href={'/news/' + i.id}>
                        {i.image && <img alt="" src={i.image} />}
                        <strong>{i.date}</strong>
                        <h3>{i.title}</h3>
                        <ArrowUpRight className="go" />
                      </a>
                    ))}
                  </section>
                )}
                {visible.includes('resources') && (
                  <section className="piece home-shelf">
                    <div className="split">
                      <h2>资料分享</h2>
                      <a href="/resources">
                        全部资料 <ArrowRight />
                      </a>
                    </div>
                    <div className="shelf-links">
                      {departments?.map((d) => (
                        <a key={d.id} href={'/resources?section=' + encodeURIComponent(d.id)}>
                          <FolderOpen aria-hidden />
                          <strong>{d.name}</strong>
                          <ArrowUpRight aria-hidden />
                        </a>
                      ))}
                    </div>
                  </section>
                )}
                {visible.includes('tool') && items.some((i) => i.kind === 'tool') && (
                  <section className="piece">
                    <a href="/tool" className="port-call">
                      <h2>{items.find((i) => i.kind === 'tool')!.title}</h2>
                      <ArrowUpRight size={36} />
                      <p>{items.find((i) => i.kind === 'tool')!.body}</p>
                    </a>
                  </section>
                )}
                <section className="piece">
                  <h2>探索战队</h2>
                  <div className="port-directory">{links(visible)}</div>
                </section>
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="mast">
              <div className="wrap">
                <a className="crumb" href="/">
                  FTC {team}
                </a>
                <h1>{heading}</h1>
              </div>
            </div>
            <div className="wrap paper">
              {page === 'community' ? (
                <Community {...props} wall={wall} />
              ) : page === 'manage' ? (
                <Suspense fallback={<p>正在加载…</p>}>
                  <Manage />
                </Suspense>
              ) : page === 'search' ? (
                <Find {...props} />
              ) : Section ? (
                <Section {...props} />
              ) : (
                <a href="/">返回首页</a>
              )}
            </div>
          </>
        )}
        {workspace && (!page || ['team', 'news', 'seasons'].includes(page)) && <Reviewed />}
      </main>
      <footer>
        <div className="wrap split">
          <Brand site={site} />
          <div className="row">
            {visible.includes('community') && <a href="/community">交流与报名</a>}
            {workspace && <a href="/work/">队员工作区</a>}
            <a href="/manage">网站管理</a>
            <a href="#top">返回顶部 ↑</a>
          </div>
        </div>
      </footer>
    </LogoContext.Provider>
  );
}
function Portal() {
  const [data, set] = useState<PublicData>(),
    [error, warn] = useState('');
  useEffect(() => {
    request<PublicData>('site')
      .then(set)
      .catch((e) => warn(reason(e)));
  }, []);
  if (error)
    return (
      <main className="wrap paper stack">
        <p role="alert">{error}</p>
        <button className="btn ink" onClick={() => location.reload()}>
          重新加载
        </button>
      </main>
    );
  return data ? (
    <Shell {...data} />
  ) : (
    <div className="boot" role="status">
      <img alt="正在加载" src="/orbit.svg" />
    </div>
  );
}
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});
createRoot(document.getElementById('root')!).render(<Portal />);
