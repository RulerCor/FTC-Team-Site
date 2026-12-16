import { lazy, Suspense, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { path, query, labels, useApi, type Site, type Account, type Content } from './api';
import { Header, Brand, Links, Notice, AccountPanel } from './shell';
import { Collection, Article } from './content';
import '@fontsource/barlow-condensed/latin-800.css';
import './theme.css';
const Studio = lazy(() => import('./studio'));
function App() {
  const site = useApi<Site>('/site'),
    user = useApi<Account>('/auth/me');
  const collection = ['/members', '/posts', '/seasons', '/resources', '/search'].includes(path);
  const work = ['/studio', '/archive'].includes(path),
    auth = path === '/auth/complete';
  const detail = useApi<Content>(
    collection || work || auth || (!user.value && !user.error && path.startsWith('/resources/'))
      ? null
      : (user.value && path.startsWith('/resources/') ? '/team' : '') +
          '/resolve?path=' +
          encodeURIComponent(path),
  );
  const c = detail.value;
  useEffect(() => {
    document.title = [
      path !== '/' && (c?.title || labels[path.slice(1)]),
      site.value?.site?.title || 'FTC Team Site',
    ]
      .filter(Boolean)
      .join(' | ');
  }, [site.value, c]);
  if (!site.value || (path === '/' && !c && !detail.error))
    return site.error ? (
      <Notice error={site.error} />
    ) : (
      <div className="boot" role="status">
        <img src="/orbit.svg" alt="正在加载" />
      </div>
    );
  const data = site.value;
  return (
    <>
      <Header site={data} user={user.value} home={path === '/' && c?.blocks?.[0]?.type === 'hero'} />
      <main>
        {auth || work ? (
          <div className="wrap paper">
            <Suspense fallback={<Notice />}>
              {auth || !user.value ? (
                <div className="stack">
                  <h1>队员账号</h1>
                  {query.get('status')?.includes('pending') && <p>已提交申请，等待管理员确认。</p>}
                  <AccountPanel site={data} user={user.value} />
                </div>
              ) : (
                <Studio site={data} user={user.value} />
              )}
            </Suspense>
          </div>
        ) : collection ? (
          <Collection site={data} signed={!!user.value} />
        ) : c ? (
          <Article site={data} content={c} />
        ) : (
          <Notice error={detail.error} />
        )}
      </main>
      <footer>
        <div className="wrap">
          <div className="split">
            <Brand site={data} />
            <div className="row">
              <Links links={data.navigation.footer} />
              {data.site?.contact && !data.site.contact.endsWith('@example.org') && (
                <a href={'mailto:' + data.site.contact}>联系战队</a>
              )}
            </div>
          </div>
          <p>{data.site?.summary}</p>
        </div>
      </footer>
    </>
  );
}
window.addEventListener('pageshow', (e) => {
  if (e.persisted) location.reload();
});
createRoot(document.getElementById('root')!).render(<App />);
