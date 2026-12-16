import { lazy, Suspense, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { path, query, labels, useApi, web, workspace, type Site, type Account, type Content } from './api';
import { Header, Brand, Links, Notice, AccountPanel } from './shell';
import { Collection, Article } from './content';
import '@fontsource/barlow-condensed/latin-800.css';
import './theme.css';
const Studio = lazy(() => import('./studio'));
function canOpen(user: Account, site: Site) {
  // Accounts also provides personal identity settings for non-admin users.
  if (path === '/accounts') return true;
  if (path === '/archive') return site.features.members && user.roles.includes('archivist');
  // Archivists edit public profiles via a document link from the private archive.
  return (
    user.roles.some((r) => r === 'publisher' || r === 'editor') ||
    (!!query.get('id') && !query.has('media') && user.roles.includes('archivist'))
  );
}
function App() {
  const site = useApi<Site>('/site'),
    user = useApi<Account>('/auth/me');
  const collection = ['/members', '/posts', '/seasons', '/resources', '/search'].includes(path);
  const work = ['/studio', '/archive', '/accounts'].includes(path),
    auth = path === '/auth/complete',
    team = path === '/resources' && query.has('team'),
    checkingUser = !user.value && !user.error;
  const detail = useApi<Content>(
    collection || work || auth || (checkingUser && path.startsWith('/resources/'))
      ? null
      : (user.value && path.startsWith('/resources/') ? '/team' : '') +
          '/resolve?path=' +
          encodeURIComponent(path),
  );
  const c = detail.value;
  const emptyHome = workspace && path === '/' && detail.error?.status === 404;
  const account = auth || emptyHome || work || (team && !user.value);
  useEffect(() => {
    document.title = [
      path !== '/' && (c?.title || labels[path.slice(1)]),
      site.value?.site?.title || 'FTC Team Site',
    ]
      .filter(Boolean)
      .join(' | ');
  }, [site.value, c]);
  if (!site.value || (path === '/' && !c && !detail.error) || (account && checkingUser))
    return site.error ? (
      <Notice error={site.error} />
    ) : (
      <div className="boot" role="status">
        <img src={web('/orbit.svg')} alt="正在加载" />
      </div>
    );
  const data = site.value;
  return (
    <>
      <Header site={data} user={user.value} home={path === '/' && c?.blocks?.[0]?.type === 'hero'} />
      <main>
        {account ? (
          <div className="wrap paper">
            <Suspense fallback={<Notice />}>
              {work && user.value && canOpen(user.value, data) ? (
                <Studio site={data} user={user.value} />
              ) : (
                <div className="stack">
                  <h1>{emptyHome ? '队内工作区' : team ? '队内资料' : labels[path.slice(1)]}</h1>
                  {work && user.value && <p role="alert">当前账号无权访问此页面。</p>}
                  {user.error && user.error.status !== 401 && <p role="alert">{user.error.message}</p>}
                  {auth && query.get('status')?.includes('pending') && <p>已提交申请，等待管理员确认。</p>}
                  <AccountPanel site={data} user={user.value} />
                </div>
              )}
            </Suspense>
          </div>
        ) : path === '/resources' && checkingUser ? (
          <Notice />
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
