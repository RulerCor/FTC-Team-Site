import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright-core';
import { buildApp } from '../../api/dist/app.js';
import { openStore } from '../../portal/store.mjs';
import { parseInvitation } from '../src/invitations.ts';

test('Website codes ignore case, workspace codes retain case, separators and digits', () => {
  const token = 'A_b-Y9q'.repeat(6) + 'Q';
  const hex = 'A9f0'.repeat(16);
  for (const input of [token, '  ' + token + '  ', 'https://site.example/manage#invite=' + token]) {
    assert.deepEqual(parseInvitation(input), { kind: 'workspace', code: token });
  }
  assert.deepEqual(parseInvitation(hex.match(/.{8}/g).join(' ')), {
    kind: 'website',
    code: hex.toLowerCase(),
  });
  for (const invalid of [
    token.slice(1),
    token + 'A',
    hex.slice(1),
    hex + 'Z',
    '#invite=',
    'https://site.example/#other=' + token,
  ]) {
    assert.equal(parseInvitation(invalid).kind, 'incomplete');
  }
});

test(
  'A workspace invitation from account management works in either browser form and needs approval',
  { timeout: 90000 },
  async (t) => {
    const host = '127.0.0.1';
    const socket = createServer().listen(0, host);
    await once(socket, 'listening');
    const { port } = socket.address();
    socket.close();
    const baseURL = 'http://' + host + ':' + port;
    const data = await mkdtemp(join(tmpdir(), 'team-invitation-'));
    const website = randomBytes(32).toString('hex');
    const portalDatabase = join(data, 'site.sqlite');
    openStore(portalDatabase, [], createHash('sha256').update(website).digest('hex')).close();
    // Only the external provider is simulated. Both sites, the callback, roles and approvals use real handlers.
    let subject = 'team-member';
    const github = {
      id: 'github',
      label: 'GitHub',
      issuer: 'https://id.example.org',
      authorize: async ({ state, redirect }) =>
        redirect + '?' + new URLSearchParams({ state, code: subject }),
      subject: async (_flow, url) => url.searchParams.get('code'),
    };
    const { app } = await buildApp(
      {
        mode: 'test',
        host,
        port: 0,
        apiOrigin: baseURL,
        webOrigin: baseURL,
        database: 'memory://',
        portalDatabase,
        ledger: join(data, 'ledger'),
        features: { members: true, resources: true, seasons: true },
        oidc: [],
        owners: [],
      },
      { providers: new Map([['github', github]]) },
    );
    const address = await app.listen({ host, port: 0 });
    const server = spawn(process.execPath, ['../portal/server.mjs'], {
      stdio: 'inherit',
      env: {
        ...process.env,
        PORTAL_CERTS: '',
        PORTAL_WORKSPACE: 'true',
        PORTAL_WEB: 'dist/landing',
        PORTAL_DATA: data,
        PORTAL_PORT: String(port),
        PORTAL_ORIGINS: baseURL,
        PORTAL_BOOTSTRAP_HASH: '',
        WORKSPACE_PORT: new URL(address).port,
        WORKSPACE_WEB: 'dist/work',
      },
    });
    t.after(async () => {
      if (server.exitCode === null) {
        server.kill();
        await once(server, 'exit');
      }
      await app.close();
      await rm(data, { recursive: true, force: true, maxRetries: 4 });
    });
    const browser = await chromium.launch({
      channel: process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chrome'),
    });
    t.after(() => browser.close());
    for (let i = 0; i < 50; i++) {
      if ((await fetch(baseURL + '/health/ready').catch(() => null))?.ok) break;
      await delay(100);
    }
    const errors = [];
    const open = async (width) => {
      const page = await browser.newPage({
        baseURL,
        viewport: { width, height: 850 },
        reducedMotion: 'reduce',
      });
      page.setDefaultTimeout(7000);
      page.on('pageerror', (e) => errors.push(e.message));
      return page;
    };
    const click = (page, name) => page.getByRole('button', { name, exact: true }).click();
    const fits = async (page) =>
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    const admin = await open(1440);
    const local = await admin.request.post('/api/v1/auth/demo', {
      headers: { origin: baseURL },
      data: { as: 'owner' },
    });
    assert.equal(local.status(), 200);
    await admin.goto('/work/accounts');
    await click(admin, '邀请成员');
    await admin.getByLabel('成员姓名').fill('邀请测试');
    await click(admin, '生成邀请码');
    const link = await admin.getByLabel('工作区邀请链接').inputValue();
    const url = new URL(link);
    assert.equal(url.origin + url.pathname + url.search, baseURL + '/manage');
    const code = new URLSearchParams(url.hash.slice(1)).get('invite');
    assert.match(code, /^[A-Za-z0-9_-]{43}$/);
    await admin.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
    await click(admin, '复制代码');
    await admin.getByText('请手动复制选中的代码。').waitFor();
    assert.equal(await admin.getByLabel('一次性代码').inputValue(), code);
    await click(admin, '复制邀请链接');
    await admin.getByText('请手动复制选中的邀请链接。').waitFor();
    assert.ok(
      await admin
        .getByLabel('工作区邀请链接')
        .evaluate((e) => e.selectionEnd - e.selectionStart === e.value.length),
    );
    await click(admin.getByRole('dialog'), '关闭');

    const page = await open(320);
    const starts = [];
    const requests = [];
    page.on('request', (req) => {
      requests.push(req.url());
      if (req.url().endsWith('/api/v1/auth/github/start')) starts.push(req.postDataJSON());
    });
    const field = page.getByLabel('邀请链接或邀请码');
    await page.route('**/api/v1/auth/providers', (r) => r.abort(), { times: 1 });
    await page.goto('/manage');
    await click(page, '使用邀请码注册');
    // A partial website code should remain editable as the user passes 43 characters.
    await field.fill(website.slice(0, 43));
    assert.equal(await field.inputValue(), website.slice(0, 43));
    await field.fill(code);
    await page.getByText('工作区邀请', { exact: true }).waitFor();
    await click(page, '重新加载登录方式');
    await page.getByRole('button', { name: '用 GitHub 继续' }).waitFor();
    await fits(page);
    assert.equal(await page.locator('[name=password]').count(), 0);
    assert.equal(await field.count(), 0);
    await click(page, '更换邀请');
    await field.fill(code.slice(1));
    await page.getByText(/请补全/).waitFor();
    assert.equal(await page.getByRole('button', { name: /GitHub/ }).count(), 0);
    await field.fill(link);
    await page.getByText('工作区邀请', { exact: true }).waitFor();
    assert.equal(starts.length, 0);
    await click(page, '已有账号，直接登录');
    await page.goto(link);
    await page.getByText('工作区邀请', { exact: true }).waitFor();
    await page.route('**/api/v1/auth/providers', (r) => r.fulfill({ json: { providers: [], demo: false } }), {
      times: 1,
    });
    await page.reload();
    await page.getByText(/尚未启用第三方登录/).waitFor();
    assert.equal(await page.locator('[name=password]').count(), 0);
    await page.reload();
    await page.route(
      '**/api/v1/auth/github/start',
      (r) => r.fulfill({ status: 503, json: { error: { message: '授权服务暂不可用' } } }),
      { times: 1 },
    );
    await click(page, '用 GitHub 继续');
    await page.getByText('授权服务暂不可用').waitFor();
    assert.equal(await field.count(), 0);
    await page.getByRole('button', { name: '用 GitHub 继续' }).dblclick();
    await page.getByText(/加入申请已提交/).waitFor();
    assert.deepEqual(starts, [{ invitation: code }, { invitation: code }]);
    assert.ok(
      requests.every(
        (u) => !u.includes(code) && !u.endsWith('/portal/invitation') && !u.endsWith('/portal/login'),
      ),
    );
    assert.ok(await page.evaluate((s) => !JSON.stringify([localStorage, sessionStorage]).includes(s), code));
    assert.equal((await page.request.get('/api/v1/auth/me')).status(), 401);
    await click(page, '使用 GitHub 登录');
    await page.getByText(/加入申请正在等待管理员复核/).waitFor();
    await admin.reload();
    await click(admin, '复核申请');
    await admin.getByLabel('操作原因').fill('已核实本人');
    await click(admin, '通过并启用');
    await admin.getByRole('dialog').waitFor({ state: 'hidden' });
    await click(page, '使用 GitHub 登录');
    await page.getByText('邀请测试', { exact: true }).waitFor();
    assert.deepEqual((await (await page.request.get('/api/v1/auth/me')).json()).roles, ['member']);
    assert.equal((await page.request.get('/api/v1/admin/accounts')).status(), 403);

    const next = await open(390);
    subject = 'second-member';
    await next.goto('/work/accounts');
    await next.getByText('使用工作区邀请码', { exact: true }).click();
    const other = next.getByLabel('邀请链接或邀请码');
    await other.fill('https://site.example/manage#invite=' + website.toUpperCase());
    await next.getByRole('link', { name: /继续注册网站账号/ }).click();
    await next.getByText(/管理员 · .*到期/).waitFor();
    assert.equal(next.url(), baseURL + '/manage#invite=' + website);
    await next.goto('/work/accounts');
    await next.getByText('使用工作区邀请码', { exact: true }).click();
    await other.fill(link);
    await click(next, '使用 GitHub 继续');
    await next.getByText(/工作区邀请有误/).waitFor();
    assert.equal((await next.request.get('/api/v1/auth/me')).status(), 401);
    await fits(next);
    assert.deepEqual(errors, []);
  },
);
