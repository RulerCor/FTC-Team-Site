import { afterEach, beforeEach, describe, it } from 'node:test';
import { strict as assert } from 'node:assert';
import { generateKeyPairSync, sign } from 'node:crypto';
import type { CustomFetch } from 'openid-client';
import { githubProvider, oidcProvider, type Provider } from '../src/accounts/providers.js';
import { cookieOf, start, config, type Harness } from './helper.js';
import { buildApp } from '../src/app.js';

const school: Provider = {
  id: 'school',
  issuer: 'https://school.invalid',
  label: 'Mock School',
  async authorize(input) {
    return `https://school.invalid/authorize?state=${input.state}`;
  },
  async subject(_flow, url) {
    return url.searchParams.get('code')!;
  },
};
const other = { ...school, id: 'other', issuer: 'https://alt.invalid' };
let h: Harness;
async function begin(provider: string, body: object = {}, cookie?: string) {
  const start = await h.http('POST', `/auth/${provider}/start`, cookie, body);
  assert.equal(start.statusCode, 200);
  const guard = cookieOf(start.headers['set-cookie'], 'team_auth_flow');
  const state = new URL(start.json().url).searchParams.get('state');
  const url = `/auth/${provider}/callback?state=${state}&code=`;
  return async (subject: string) => h.http('GET', url + subject, cookie ? `${cookie}; ${guard}` : guard);
}
async function invite(label: string) {
  return h.call('POST', '/admin/invitations', h.owner, {
    type: 'join',
    label,
    roles: ['editor'],
    termEnd: '2027-10-01T00:00:00Z',
  });
}
async function newEditor(label: string, subject: string) {
  const invitation = await invite(label);
  const join = await (await begin('school', { invitation: invitation.code }))(subject);
  assert.equal(join.json().status, 'pending');
  assert.equal((await (await begin('school'))(subject)).json().error.code, 'AWAITING_APPROVAL');
  const pending = (await h.call('GET', '/admin/accounts?state=pending', h.owner)).items.find(
    (i: { label: string }) => i.label === label,
  );
  await h.call('PATCH', `/admin/accounts/${pending.id}`, h.backup, {
    state: 'active',
    expectedVersion: 1,
    termEnd: '2027-10-01T00:00:00Z',
    roles: ['editor'],
    reason: '机构复核',
  });
  const auth = await (await begin('school'))(subject);
  return { id: pending.id, cookie: cookieOf(auth.headers['set-cookie'], 'team_session'), invitation };
}

describe('邀请、绑定、角色与交接', () => {
  // Separate application instances keep the synthetic clock and per-process login quotas independent.
  beforeEach(async () => {
    h = await start({
      pg: 'ACCOUNTS',
      providers: new Map([
        ['school', school],
        ['other', other],
      ]),
    });
  });
  afterEach(async () => {
    await h?.close();
  });
  it('独立网站在第三方登录失败或取消后返回已配置的前端，仅携带错误码', async () => {
    h.ctx.config.webOrigin = 'https://site.example.org';
    const cancelled = await (await begin('school'))('');
    assert.equal(cancelled.statusCode, 303);
    assert.equal(cancelled.headers.location, 'https://site.example.org/auth/complete?error=LOGIN_CANCELLED');
    const unknown = await (await begin('school'))('unknown');
    assert.equal(unknown.statusCode, 303);
    assert.equal(
      unknown.headers.location,
      'https://site.example.org/auth/complete?error=INVITATION_REQUIRED',
    );
    assert.equal(unknown.headers['referrer-policy'], 'no-referrer');
  });
  it('初始管理员只能通过预置身份进入正式接口，不提供演示登录', async () => {
    const conf = config();
    conf.mode = 'development';
    conf.owners = [
      { label: '甲', provider: 'school', subject: '901' },
      { label: '乙', provider: 'other', subject: '902' },
    ];
    const { app } = await buildApp(conf, {
      providers: new Map([
        ['school', school],
        ['other', other],
      ]),
    });
    try {
      const start = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/school/start',
        headers: { origin: conf.apiOrigin },
        payload: {},
      });
      const state = new URL(start.json().url).searchParams.get('state');
      const auth = await app.inject({
        url: `/api/v1/auth/school/callback?state=${state}&code=901`,
        headers: { cookie: cookieOf(start.headers['set-cookie'], 'team_auth_flow') },
      });
      assert.equal(auth.json().status, 'signed_in');
      assert.equal(
        (
          await app.inject({
            method: 'POST',
            url: '/api/v1/auth/demo',
            headers: { origin: conf.apiOrigin },
            payload: { as: 'owner' },
          })
        ).statusCode,
        404,
      );
    } finally {
      await app.close();
    }
  });
  it('未邀请不授予账号；完成邀请后须单独复核，一次有效，停权立即失效', async () => {
    const cb = await begin('school');
    assert.equal((await cb('visitor')).statusCode, 403);
    assert.equal((await cb('visitor')).statusCode, 400);
    const user = await newEditor('测试编辑1', 'one');
    await h.call('GET', '/editor/documents', user.cookie);
    assert.equal(
      (await (await begin('school', { invitation: user.invitation.code }))('two')).statusCode,
      410,
    );
    await h.call('PATCH', `/admin/accounts/${user.id}`, h.owner, {
      expectedVersion: 2,
      state: 'disabled',
      termEnd: null,
      roles: ['member'],
      reason: '离任',
    });
    await h.call('GET', '/auth/me', user.cookie, undefined, 401);
    assert.equal((await (await begin('school'))('one')).json().error.code, 'ACCOUNT_DISABLED');
  });
  it('同一主体字符串不跨来源合并，主动绑定后可使用备用来源；不允许解绑最后一种方式', async () => {
    const user = await newEditor('双登录', 'a2');
    const first = await h.call('GET', '/auth/me', user.cookie);
    await h.call('DELETE', '/auth/identities/' + first.identities[0].id, user.cookie, undefined, 409);
    assert.equal((await (await begin('other'))('a2')).statusCode, 403);
    assert.equal((await (await begin('other', { bind: true }, user.cookie))('a2')).json().status, 'linked');
    const alt = await (await begin('other'))('a2');
    const c = cookieOf(alt.headers['set-cookie'], 'team_session');
    assert.equal((await h.call('GET', '/auth/me', c)).id, user.id);
    await h.call('DELETE', '/auth/identities/' + first.identities[0].id, c);
    await h.call('GET', '/auth/me', user.cookie, undefined, 401);
    await h.call('POST', '/auth/logout', c);
    await h.call('GET', '/auth/me', c, undefined, 401);
  });
  it('身份换绑需本人验证与管理员确认，保留用户编号但废止旧身份', async () => {
    const user = await newEditor('恢复身份', 'a3');
    const me = await h.call('GET', '/auth/me', user.cookie);
    const invitation = await h.call('POST', '/admin/invitations', h.owner, {
      type: 'recovery',
      userId: user.id,
    });
    const callback = await (await begin('other', { invitation: invitation.code }))('new-3');
    assert.equal(callback.json().status, 'recovery_pending');
    await h.call('POST', `/admin/invitations/${invitation.id}/confirm-recovery`, h.backup, {
      replaceIdentityId: me.identities[0].id,
      reason: '已复核',
    });
    await h.call('GET', '/auth/me', user.cookie, undefined, 401);
    const alt = await (await begin('other'))('new-3');
    assert.equal(
      (await h.call('GET', '/auth/me', cookieOf(alt.headers['set-cookie'], 'team_session'))).id,
      user.id,
    );
    assert.equal((await (await begin('school'))('a3')).statusCode, 403);
  });
  it('仅管理员不能日常发布，不能自提权，不能正常交接到单人；审计按角色隔离', async () => {
    const list = await h.call('GET', '/admin/accounts', h.backup);
    const backup = list.items.find((x: { label: string }) => x.label === 'backup');
    const patch = {
      expectedVersion: backup.version,
      state: 'active',
      termEnd: null,
      roles: ['editor'],
      reason: '交接角色',
    };
    await h.call('PATCH', `/admin/accounts/${backup.id}`, h.backup, patch, 403);
    await h.call('PATCH', `/admin/accounts/${backup.id}`, h.owner, patch, 409);
    await h.call('POST', '/editor/documents', h.backup, { kind: 'page', title: '不可发布' }, 403);
    await h.call('GET', '/admin/audit?scope=accounts', h.publisher, undefined, 403);
    assert.ok((await h.call('GET', '/admin/audit?scope=accounts', h.backup)).items.length > 1);
    await h.call('GET', '/admin/invitations', h.backup);
  });
  it('待复核时撤销邀请会释放登录身份，重新邀请仍需确认', async () => {
    const invitation = await invite('待取消');
    const pending = await (await begin('school', { invitation: invitation.code }))('cancel');
    assert.equal(pending.json().status, 'pending');
    await h.call('DELETE', '/admin/invitations/' + invitation.id, h.backup);
    const again = await newEditor('已重新邀请', 'cancel');
    assert.equal((await h.call('GET', '/auth/me', again.cookie)).label, '已重新邀请');
  });
  it('过期邀请不启用；过期任期使原有登录失效', async () => {
    const inv = await invite('即将过期');
    const user = await newEditor('短任期', 'temporary');
    await h.call('PATCH', `/admin/accounts/${user.id}`, h.owner, {
      expectedVersion: 2,
      state: 'active',
      roles: ['member'],
      termEnd: new Date(+h.ctx.now() + 1000).toISOString(),
      reason: '临时授权',
    });
    const session = cookieOf(
      (await (await begin('school'))('temporary')).headers['set-cookie'],
      'team_session',
    );
    h.move(1000);
    await h.call('GET', '/auth/me', session, undefined, 401);
    h.move(72 * 3600 * 1000);
    assert.equal((await (await begin('school', { invitation: inv.code }))('late')).statusCode, 410);
  });
});

describe('第三方适配器的离线协议校验', () => {
  const flow = {
    state: 'test-state',
    nonce: 'test-nonce',
    verifier: 'a'.repeat(48),
    redirect: 'https://team.invalid/callback',
  };
  const responseUrl = new URL(flow.redirect + '?state=test-state&code=fixture');
  it('GitHub 只使用公开稳定的数字 ID，授权请求不额外申请范围', async () => {
    const mock: typeof fetch = async (input, init) => {
      if (String(input).includes('access_token')) {
        assert.equal((init?.body as URLSearchParams).get('code_verifier'), flow.verifier);
        return Response.json({ access_token: 'only-a-fixture' });
      }
      assert.equal(String(input), 'https://api.github.com/user');
      return Response.json({ id: 8347, login: 'can-change' });
    };
    const gh = githubProvider({ clientId: 'fixture', clientSecret: 'fixture' }, mock);
    const url = new URL(await gh.authorize(flow));
    assert.equal(url.searchParams.has('scope'), false);
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(await gh.subject(flow, responseUrl), '8347');
  });
  it('OIDC 运行真实发现、PKCE、签名和身份声明验证（本地合成提供商）', async () => {
    const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const base = 'https://oidc.invalid';
    const enc = (obj: object) => Buffer.from(JSON.stringify(obj)).toString('base64url');
    let postAuth = false;
    const mock: CustomFetch = async (url, options) => {
      if (url.endsWith('openid-configuration'))
        return Response.json({
          issuer: base,
          authorization_endpoint: base + '/authorize',
          token_endpoint: base + '/token',
          jwks_uri: base + '/keys',
          response_types_supported: ['code'],
          id_token_signing_alg_values_supported: ['RS256'],
          code_challenge_methods_supported: ['S256'],
          token_endpoint_auth_methods_supported: ['client_secret_basic', 'client_secret_post'],
        });
      if (url.endsWith('/keys'))
        return Response.json({
          keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'one', alg: 'RS256', use: 'sig' }],
        });
      const body = new URLSearchParams(String(options.body));
      assert.equal(body.has('client_secret'), postAuth);
      assert.equal(body.get('code_verifier'), flow.verifier);
      const iat = Math.floor(Date.now() / 1000);
      const msg =
        enc({ alg: 'RS256', kid: 'one' }) +
        '.' +
        enc({ iss: base, aud: 'site-test', sub: 'stable-subject', iat, exp: iat + 300, nonce: flow.nonce });
      const signed = sign('sha256', Buffer.from(msg), privateKey).toString('base64url');
      return Response.json({
        token_type: 'Bearer',
        access_token: 'test-provider-only',
        id_token: `${msg}.${signed}`,
      });
    };
    for (const clientAuth of ['client_secret_basic', 'client_secret_post'] as const) {
      postAuth = clientAuth === 'client_secret_post';
      const p = oidcProvider(
        {
          id: 'oidc',
          issuer: base,
          label: '测试提供方',
          clientId: 'site-test',
          clientSecret: 'test-only',
          clientAuth,
        },
        mock,
      );
      const authorization = new URL(await p.authorize(flow));
      assert.equal(authorization.searchParams.get('scope'), 'openid');
      assert.equal(await p.subject(flow, responseUrl), 'stable-subject');
    }
  });
});
