import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const secret = () => randomBytes(32).toString('hex');

test('Website invitations work by link, refresh and manual entry, then switch to login', async (t) => {
  const socket = createServer().listen(0, '127.0.0.1');
  await once(socket, 'listening');
  const { port } = socket.address();
  socket.close();
  const baseURL = 'http://127.0.0.1:' + port;
  const data = await mkdtemp(join(tmpdir(), 'portal-account-'));
  const first = secret();
  const server = spawn(
    process.execPath,
    [fileURLToPath(new URL('../../portal/server.mjs', import.meta.url))],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        PORTAL_CERTS: '',
        PORTAL_WORKSPACE: 'false',
        PORTAL_WEB: process.env.PORTAL_TEST_WEB || fileURLToPath(new URL('../dist/landing', import.meta.url)),
        PORTAL_DATA: data,
        PORTAL_PORT: String(port),
        PORTAL_ORIGINS: baseURL,
        PORTAL_BOOTSTRAP_HASH: createHash('sha256').update(first).digest('hex'),
      },
    },
  );
  t.after(async () => {
    if (server.exitCode === null) {
      server.kill();
      await once(server, 'exit');
    }
    await rm(data, { recursive: true, force: true, maxRetries: 3 });
  });
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chrome'),
  });
  t.after(() => browser.close());
  const errors = [];
  async function open(width) {
    const page = await browser.newPage({
      baseURL,
      viewport: { width, height: 850 },
      reducedMotion: 'reduce',
    });
    page.setDefaultTimeout(6000);
    page.on('pageerror', (err) => errors.push(err.message));
    return page;
  }
  const click = (page, name) => page.getByRole('button', { name, exact: true }).click();
  const fits = async (page) => {
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  };
  const admin = await open(1440);
  await admin.goto('/manage?from=test#invite=' + first);
  await admin.getByText(/管理员 · .*到期/).waitFor();
  await admin.reload();
  await admin.getByText(/管理员 · .*到期/).waitFor();
  await admin.locator('[name=name]').fill('owner');
  await admin.locator('[name=password]').fill(secret());
  await click(admin, '创建并登录');
  await click(admin, '账号与邀请');
  assert.equal(new URL(admin.url()).hash, '');
  assert.equal(new URL(admin.url()).search, '?from=test');
  await admin.getByLabel('邀请身份').selectOption('inbox');
  await click(admin, '生成一次性邀请');
  const link = await admin.getByLabel('网站邀请链接').inputValue();
  const code = new URL(link).hash.slice('#invite='.length);
  await admin.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }));
  await click(admin, '复制邀请链接');
  await admin.getByText('请复制已选中的链接。').waitFor();
  await admin.setViewportSize({ width: 320, height: 800 });
  await fits(admin);

  const page = await open(320);
  const github = { id: 'github', label: 'GitHub' };
  await page.route('**/api/v1/auth/providers', (route) => route.fulfill({ json: { providers: [github] } }));
  await page.goto('/manage');
  const work = page.getByRole('button', { name: /GitHub/ });
  await work.waitFor();
  await page.route('**/api/v1/auth/github/start', (route) =>
    route.fulfill({ json: { url: baseURL + '/work/' } }),
  );
  await work.click();
  await page.waitForURL(baseURL + '/work/');
  await page.goto('/manage');
  await click(page, '使用邀请码注册');
  const field = page.getByLabel('邀请链接或邀请码');
  assert.equal(await page.locator('[name=password]').count(), 0);
  await field.fill('abc');
  await page.getByText(/请补全/).waitFor();
  await field.fill(secret());
  await page.getByText(/邀请码有误/).waitFor();
  await page.route('**/portal/invitation', (route) => route.abort(), { times: 1 });
  await field.fill(link);
  await page.getByText(/暂时无法验证邀请/).waitFor();
  await click(page, '重新验证');
  await page.getByText(/收件员 · .*到期/).waitFor();
  await click(page, '已有账号，直接登录');
  assert.equal(new URL(page.url()).hash, '');
  await page.goto(link);
  await page.getByText(/收件员 · .*到期/).waitFor();
  await click(page, '更换邀请');
  await field.fill(code.toUpperCase().match(/.{8}/g).join(' '));
  await page.getByText(/收件员 · .*到期/).waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute('name') === 'name');
  await page.reload();
  await page.getByText(/收件员 · .*到期/).waitFor();
  await fits(page);

  const name = page.locator('[name=name]');
  const password = page.locator('[name=password]');
  const value = secret();
  await name.fill('OWNER');
  await password.fill('short');
  await click(page, '创建并登录');
  assert.ok(await password.evaluate((el) => el.validity.tooShort));
  await password.fill(value);
  await click(page, '显示密码');
  assert.equal(await password.getAttribute('type'), 'text');
  await click(page, '隐藏密码');
  assert.equal(await password.getAttribute('type'), 'password');
  await click(page, '创建并登录');
  await page.getByText(/用户名已占用/).waitFor();
  assert.ok(await name.evaluate((el) => document.activeElement === el));
  assert.ok((await password.inputValue()) === value);
  await name.fill('回信员');
  let submissions = 0;
  page.on('request', (req) => {
    if (req.url() === baseURL + '/portal/login') submissions++;
  });
  await page.getByRole('button', { name: '创建并登录' }).dblclick();
  await page.getByText('回信员 · 收件员').waitFor();
  assert.equal(submissions, 1);
  assert.equal(new URL(page.url()).hash, '');
  assert.ok(
    await page.evaluate((code) => !JSON.stringify([localStorage, sessionStorage]).includes(code), code),
  );
  await click(page, '退出登录');
  await page.waitForURL(baseURL + '/');
  await page.goto(link);
  await page.getByText(/此邀请已使用/).waitFor();
  assert.equal(new URL(page.url()).hash, '');
  await name.fill('回信员');
  await password.fill(secret());
  await click(page, '登录');
  await page.getByText(/用户名或密码有误/).waitFor();
  await password.fill(value);
  await click(page, '登录');
  await page.getByText('回信员 · 收件员').waitFor();
  await fits(page);
  assert.deepEqual(errors, []);
});
