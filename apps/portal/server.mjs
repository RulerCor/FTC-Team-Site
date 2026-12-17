import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, existsSync, statSync, createReadStream, writeFileSync } from 'node:fs';
import { extname, resolve, join } from 'node:path';
import { check, openStore } from './store.mjs';

const env = process.env;
const root = resolve(env.PORTAL_WEB ?? 'apps/web/dist/landing');
const data = resolve(env.PORTAL_DATA ?? '.data/portal');
const port = Number(env.PORTAL_PORT ?? 15174);
const certDir = env.PORTAL_CERTS;
const origins = env.PORTAL_ORIGINS?.split(',') ?? ['http://127.0.0.1:' + port];
if (certDir && !origins.every((o) => o.startsWith('https://'))) throw Error('HTTPS origins required');
mkdirSync(join(data, 'files'), { recursive: true, mode: 0o700 });
const seeds = JSON.parse(readFileSync(new URL('./seed.json', import.meta.url)));
const store = openStore(join(data, 'site.sqlite'), seeds, env.PORTAL_BOOTSTRAP_HASH);
setInterval(store.prune, 3600000).unref();
const media = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
};
const types = {
  ...media,
  '.svg': 'image/svg+xml',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
};
const rates = new Map();
setInterval(() => rates.clear(), 600000).unref();
function rate(key, n) {
  const count = rates.get(key) ?? 0;
  check(count < n, '操作过于频繁，请稍后再试', 429);
  rates.set(key, count + 1);
}
async function read(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    check(size <= limit, '文件或内容过大', 413);
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
function sendFile(req, res, file) {
  check(existsSync(file) && statSync(file).isFile(), '内容未找到', 404);
  const size = statSync(file).size;
  res.setHeader('Content-Type', types[extname(file)] ?? 'application/octet-stream');
  res.setHeader('Accept-Ranges', 'bytes');
  let start = 0,
    end = size - 1;
  const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
  if (m) {
    start = Number(m[1]);
    if (m[2]) end = Math.min(end, Number(m[2]));
    check(start <= end, '文件范围错误', 416);
    res.statusCode = 206;
    res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
  }
  res.setHeader('Content-Length', end - start + 1);
  if (req.method === 'HEAD' || size === 0) return res.end();
  const stream = createReadStream(file, { start, end });
  stream.on('error', () => res.destroy()).pipe(res);
  res.on('close', () => stream.destroy());
}
const cookieName = certDir ? '__Host-portal' : 'test_portal';
function cookie(res, value) {
  const clearWorkspace = 'team_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0';
  const valueHeader =
    cookieName +
    '=' +
    value +
    '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' +
    (value ? 86400 : 0) +
    (certDir ? '; Secure' : '');
  res.setHeader('Set-Cookie', env.PORTAL_WORKSPACE === 'true' ? [valueHeader, clearWorkspace] : valueHeader);
}
async function request(req, res) {
  const json = (value) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(value));
  };
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' https:; frame-src 'self'; object-src 'none'; frame-ancestors 'self'; base-uri 'none'; form-action 'self'",
  );
  try {
    const origin = (certDir ? 'https://' : 'http://') + req.headers.host;
    check(origins.includes(origin), '站点地址无效', 421);
    const url = new URL(req.url, origin);
    const path = url.pathname;
    if (env.PORTAL_WORKSPACE === 'true') {
      if (path.startsWith('/api/v1/') || ['/openapi.json', '/health/live', '/health/ready'].includes(path)) {
        const upstream = http.request(
          {
            host: '127.0.0.1',
            port: Number(env.WORKSPACE_PORT || 18347),
            path: path + url.search,
            method: req.method,
            headers: { ...req.headers, connection: 'close', 'x-forwarded-for': req.socket.remoteAddress },
          },
          (response) => {
            res.writeHead(response.statusCode, response.headers);
            response.on('error', () => res.destroy()).pipe(res);
          },
        );
        upstream.setTimeout(35000, () => upstream.destroy());
        upstream.on('error', () => {
          if (res.headersSent) return res.destroy();
          res.statusCode = 503;
          json({ error: { message: '队员工作区暂时无法连接，请稍后重试' } });
        });
        req.on('aborted', () => upstream.destroy()).pipe(upstream);
        return;
      }
      if (path === '/work' || path.startsWith('/work/')) {
        check(req.method === 'GET' || req.method === 'HEAD', '请求类型错误', 405);
        if (path === '/work') return res.writeHead(308, { Location: '/work/' }).end();
        const file = path.slice(6);
        const asset = /^(?:assets\/)?[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/.test(file);
        return sendFile(
          req,
          res,
          join(resolve(env.WORKSPACE_WEB ?? 'apps/web/dist/work'), asset ? file : 'index.html'),
        );
      }
    }
    const session =
      (req.headers.cookie ?? '')
        .split(/;\s*/)
        .find((p) => p.startsWith(cookieName + '='))
        ?.slice(cookieName.length + 1) ?? '';
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (path === '/portal/session') return json({ user: store.who(session) ?? null });
      if (path === '/portal/site')
        return json({ ...store.portal(), workspace: env.PORTAL_WORKSPACE === 'true' });
      if (path === '/portal/desk')
        return json({ ...store.desk(store.who(session)), workspace: env.PORTAL_WORKSPACE === 'true' });
      if (/^\/files\/[a-f0-9]{64}\.[a-z0-9]+$/.test(path)) {
        const user = store.who(session);
        check(
          ['editor', 'admin'].includes(user?.role) ||
            store.published().some((e) => [e.image, e.url].includes(path)),
          '资料已撤下',
          404,
        );
        if (!media[extname(path)]) res.setHeader('Content-Disposition', 'attachment');
        return sendFile(req, res, join(data, path));
      }
      if (/^\/(?:assets\/)?[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$/.test(path))
        return sendFile(req, res, join(root, path));
      check(
        /^\/(?:((team|news|seasons|tool|events|media|resources|community|support|brand|manage|search)(\/[a-zA-Z0-9_-]+)?\/?))?$/.test(
          path,
        ),
        '页面不存在',
        404,
      );
      return sendFile(req, res, join(root, 'index.html'));
    }
    check(
      req.method === 'POST' && req.headers.origin === origin && req.headers['x-portal'] === '1',
      '请从本站提交',
      403,
    );
    const peer = req.socket.remoteAddress;
    const ip =
      peer === '127.0.0.1' && req.headers['x-forwarded-for']
        ? String(req.headers['x-forwarded-for']).split(',').at(-1).trim()
        : peer;
    if (path === '/portal/upload') {
      store.access(store.who(session), 'editor');
      const ext = url.searchParams.get('ext');
      check(
        /^(png|jpe?g|webp|mp4|webm|pdf|txt|md|pptx?|docx?|xlsx?|zip|step|stp|stl|obj|3mf|dxf|java)$/.test(
          ext,
        ),
        '暂不支持此文件类型',
      );
      const dataBytes = await read(req, 64 * 1024 * 1024);
      check(dataBytes.length, '文件为空');
      const file = createHash('sha256').update(dataBytes).digest('hex') + '.' + ext;
      writeFileSync(join(data, 'files', file), dataBytes, { mode: 0o600 });
      return json({ url: '/files/' + file });
    }
    check(req.headers['content-type'] === 'application/json', '仅接受 JSON', 415);
    const raw = await read(req, 256 * 1024);
    let b;
    try {
      b = JSON.parse(raw);
    } catch {
      check(false);
    }
    check(b && typeof b === 'object' && !Array.isArray(b));
    if (path === '/portal/invitation') {
      rate('invitation:' + ip, 24);
      return json(store.inspect(b.invite));
    }
    if (path === '/portal/login') {
      rate('auth:' + ip, 16);
      rate('auth', 300);
      const value = await store.login(b);
      store.logout(session);
      cookie(res, value);
      return json({ ok: true });
    }
    if (path === '/portal/logout') {
      store.logout(session);
      cookie(res, '');
      return json({ ok: true });
    }
    if (path === '/portal/submit') {
      rate('submit:' + ip, 30);
      rate('total', 1000);
      return json(store.submit(b));
    }
    check(path.startsWith('/portal/'), '接口不存在', 404);
    if (
      env.PORTAL_WORKSPACE === 'true' &&
      (['/portal/save', '/portal/sections', '/portal/resource-meta'].includes(path) ||
        (path === '/portal/review' && b.shared))
    ) {
      store.access(
        store.who(session),
        path === '/portal/save' ? 'editor' : path === '/portal/review' ? 'inbox' : 'admin',
      );
      const state = await fetch(
        'http://127.0.0.1:' + Number(env.WORKSPACE_PORT || 18347) + '/api/v1/public-index',
        {
          signal: AbortSignal.timeout(4000),
        },
      )
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      check(typeof state?.frozen === 'boolean', '暂时无法核对发布状态，请稍后重试', 503);
      check(!state.frozen, '管理员已暂停发布，仍可撤下内容', 409);
    }
    return json(store.change(store.who(session), path.slice(8), b));
  } catch (e) {
    if (res.headersSent) return res.destroy();
    res.statusCode = e.status ?? 500;
    if (!e.status) console.error(e.code || e.name);
    json({ error: e.status ? e.message : '服务繁忙，请稍后核对结果' });
  }
}
if (!certDir) {
  http.createServer(request).listen(port, '127.0.0.1');
} else {
  const pair = (id) => ({
    key: readFileSync(join(certDir, id + '.key')),
    cert: readFileSync(join(certDir, id + '.crt')),
  });
  let domainContext;
  const secure = https.createServer(
    {
      ...pair('ftc-ip'),
      minVersion: 'TLSv1.2',
      SNICallback: (host, done) => done(null, host === env.PORTAL_DOMAIN ? domainContext : undefined),
    },
    request,
  );
  const refresh = () => {
    secure.setSecureContext(pair('ftc-ip'));
    if (existsSync(join(certDir, 'ftc-domain.key')))
      domainContext = tls.createSecureContext(pair('ftc-domain'));
  };
  refresh();
  setInterval(() => {
    try {
      refresh();
    } catch {
      console.error('Certificate refresh failed');
    }
  }, 300000).unref();
  const redirect = http.createServer((req, res) => {
    const base = 'https://' + req.headers.host;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(400).end();
      return;
    }
    res
      .writeHead(308, {
        Location: (origins.includes(base) ? base : origins[0]) + (req.url.startsWith('/') ? req.url : '/'),
      })
      .end();
  });
  net
    .createServer((socket) => {
      socket.on('error', () => socket.destroy());
      socket.setTimeout(30000, () => socket.destroy());
      // Read one byte while paused so TLS receives the complete ClientHello.
      socket.once('readable', () => {
        const chunk = socket.read(1);
        if (!chunk) return socket.destroy();
        socket.unshift(chunk);
        (chunk[0] === 22 ? secure : redirect).emit('connection', socket);
        socket.resume();
      });
    })
    .listen(port, '0.0.0.0');
}
