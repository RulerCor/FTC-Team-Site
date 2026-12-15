import { strict as assert } from 'node:assert';
import { buildApp } from '../src/app.js';
import type { Settings } from '../src/core/config.js';
import type { Provider } from '../src/accounts/providers.js';

export function config(): Settings {
  return {
    mode: 'test',
    database: 'memory://',
    port: 8347,
    host: '127.0.0.1',
    apiOrigin: 'http://127.0.0.1:8347',
    features: { seasons: true, members: true, resources: true },
    oidc: [],
    owners: [],
  };
}
/** Optional, distinct disposable databases for integration suites. Never use the site's DATABASE_URL. */
export function testDatabase(suite: 'DATABASE' | 'ACCOUNTS' | 'SRC' | 'PORTABLE' | 'RESTORE' | 'OPS') {
  const raw = process.env[`FTC_TEST_${suite}_URL`];
  if (!raw) return 'memory://';
  const url = new URL(raw);
  assert.match(url.protocol, /^postgres(ql)?:$/);
  assert.equal(url.hostname, '127.0.0.1');
  assert.match(url.pathname, /^\/ftc8347_test_[a-z0-9]+$/);
  return url.href;
}
export const start = async (
  options: {
    providers?: Map<string, Provider>;
    config?: Settings;
    pg?: 'DATABASE' | 'ACCOUNTS' | 'SRC';
  } = {},
) => {
  let at = new Date('2026-09-01T06:00:00Z');
  const conf = options.config ?? config();
  if (options.pg) conf.database = testDatabase(options.pg);
  const { app, ctx } = await buildApp(conf, { providers: options.providers, now: () => new Date(at) });
  async function http(
    method: 'POST' | 'GET' | 'DELETE' | 'PUT' | 'PATCH',
    route: string,
    cookie?: string,
    body?: object,
    headers: Record<string, string> = {},
  ) {
    return app.inject({
      method,
      url: '/api/v1' + route,
      headers: { 'x-site-request': '1', ...(cookie ? { cookie } : {}), ...headers },
      payload: body,
    });
  }
  async function call(
    method: Parameters<typeof http>[0],
    route: string,
    cookie?: string,
    body?: object,
    status = 200,
    headers: Record<string, string> = {},
  ) {
    const response = await http(method, route, cookie, body, headers);
    assert.equal(
      response.statusCode,
      status,
      `${method} ${route}: ${response.statusCode} ${response.body.slice(0, 600)}`,
    );
    return response.json();
  }
  async function login(as: string) {
    const reply = await http('POST', '/auth/demo', undefined, { as });
    assert.equal(reply.statusCode, 200);
    return cookieOf(reply.headers['set-cookie'], 'team_session');
  }
  const [owner, editor, publisher, backup, member, archivist] = (await Promise.all(
    ['owner', 'editor', 'publisher', 'backup', 'member', 'archivist'].map(login),
  )) as [string, string, string, string, string, string];
  const create = (data: object, cookie = owner) => call('POST', '/editor/documents', cookie, data);
  const command = (
    d: { id: string; version: number },
    action: string,
    cookie = owner,
    extra: object = {},
    status = 200,
    key?: string,
  ) =>
    call(
      'POST',
      `/editor/documents/${d.id}/commands`,
      cookie,
      { action, expectedVersion: d.version, ...extra },
      status,
      key ? { 'idempotency-key': key } : {},
    );
  async function publish(data: object) {
    const d = await create(data);
    return command(d, 'publish');
  }
  const save = (d: { id: string; version: number }, data: object, cookie = owner, status = 200) =>
    call('PUT', `/editor/documents/${d.id}`, cookie, { expectedVersion: d.version, data }, status);
  async function upload(name: string, bytes: Buffer, status = 200) {
    const boundary = '----TESTupload8347';
    const payload = Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
      ),
      bytes,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    return call('POST', '/editor/assets', editor, payload, status, {
      'content-type': `multipart/form-data; boundary=${boundary}`,
    });
  }
  const approve = (id: string, scopes: string[], alt = '作品图', expiresAt = '2027-08-01T00:00:00Z') =>
    call('PUT', `/editor/assets/${id}/permission`, publisher, {
      action: 'approve',
      expectedVersion: 1,
      scopes,
      alt,
      evidence: 'test-license',
      credit: '演示队',
      people: 'none',
      reviewed: true,
      expiresAt,
    });
  return {
    app,
    ctx,
    owner,
    editor,
    publisher,
    backup,
    member,
    archivist,
    create,
    command,
    save,
    publish,
    call,
    http,
    login,
    upload,
    approve,
    move: (milliseconds: number) => {
      at = new Date(+at + milliseconds);
    },
    close: () => app.close(),
  };
};
export type Harness = Awaited<ReturnType<typeof start>>;
export function cookieOf(header: string | string[] | undefined, key: string) {
  const val = (Array.isArray(header) ? header : [header]).find((h) => h?.startsWith(`${key}=`));
  assert.ok(val, '缺少 Cookie ' + key);
  return val.split(';')[0]!;
}
export const text = { type: 'text', body: '示例内容' };
export const season = (slug: string) => ({
  kind: 'season',
  slug,
  title: '赛季' + slug,
  summary: '示例赛季',
  starts: '2026-09-01',
  ends: '2027-06-01',
  blocks: [text],
});
