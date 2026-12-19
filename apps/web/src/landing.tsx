import { DecisionLayer } from './decision';
import { rememberRow, useReadingPosition } from './portal/readingPosition';
import { createRoot } from 'react-dom/client';
import { ArrowLeft, ArrowUpRight, Menu, Search, UserRound } from 'lucide-react';
import { lazy, Suspense, useState, useEffect } from 'react';
import type { Site } from './api';
import { Hero } from './hero';
import { Dispatch, FrontPage } from './portal/front';
import { LogoContext } from './portal/logo';
import { Brand, Modal } from './shell';
import '@fontsource/barlow-condensed/latin-800.css';
import './theme.css';
import './frame.css';
import './portal/portal.css';
import { pages } from './portal/schema';
import { Find } from './portal/find';
import { usePublicIndex } from './portal/publicIndex';
import { type PublicData, request, reason } from './portal/client';
import { Team, News, Media, Resources } from './portal/library';
import { Seasons, Tool } from './portal/engineering';
import { Events, Support, BrandPage } from './portal/outreach';
import { Community } from './portal/community';
import type { PageProps } from './portal/model';
const Manage = lazy(() => import('./portal/manage'));
const [, page, slug = ''] = location.pathname.split('/');
const titles: Record<string, string> = { ...pages, manage: '网站管理', search: '站内搜索' };
const drawings: Record<string, string> = {
  search: 'finder',
  team: 'mecanum',
  news: 'bulletin',
  resources: 'plate',
  tool: 'pulley',
  seasons: 'gear',
  events: 'clock',
  brand: 'emblem',
  media: 'lens',
  community: 'speaker',
  support: 'coupler',
};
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
function Reviewed() {
  const { rows } = usePublicIndex(!slug);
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
  useReadingPosition();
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
  return (
    <LogoContext.Provider value={home?.url || '/orbit.svg'}>
      <header className={page ? '' : 'over'} id="top">
        <div className="top">
          <Brand site={site} />
          <nav className="port-nav" aria-label="主要栏目">
            <div className="navitem">
              <a href="/" aria-current={!page ? 'page' : undefined}>
                首页
              </a>
            </div>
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
            <a href="/search" aria-label="搜索" className="icon">
              <Search />
            </a>
            <a className="account" href="/manage" aria-label="登录与网站管理">
              <UserRound size={20} />
              <span>登录与管理</span>
            </a>
            <button
              className="port-menu"
              aria-haspopup="dialog"
              aria-expanded={open}
              aria-label="导航"
              onClick={() => set(true)}
            >
              <Menu aria-hidden />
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
      <main onClickCapture={rememberRow} data-page={page || 'home'}>
        {!page ? (
          <>
            <Hero
              prefix="FTC TEAM"
              site={site}
              dispatch={<Dispatch items={items} visible={visible} />}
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
            <FrontPage {...props} visible={visible} />
          </>
        ) : (
          <>
            <div className="mast">
              <div className="wrap">
                <a className="crumb" href="/">
                  <ArrowLeft size={18} aria-hidden /> 首页
                </a>
                <h1>{heading}</h1>
                {Object.hasOwn(drawings, page) && !slug && (
                  <div className={'drawing drawing-' + drawings[page]} aria-hidden>
                    {page === 'brand' && home?.url ? (
                      <img src={home.url} alt="" className="custom-mark" />
                    ) : (
                      <img src={'/assembly-' + drawings[page] + '.webp'} width={1360} height={612} alt="" />
                    )}
                  </div>
                )}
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
          <strong className="footer-name">{name}</strong>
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
createRoot(document.getElementById('root')!).render(
  <DecisionLayer>
    <Portal />
  </DecisionLayer>,
);
