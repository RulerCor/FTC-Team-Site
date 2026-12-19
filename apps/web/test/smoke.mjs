import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
import { buildApp } from '../../api/dist/app.js';

// Exercise the compiled client and HTTP boundary against a disposable database.
test('访客导航、队内下载、审核发布和撤回', { timeout: 90000 }, async (t) => {
  const host = '127.0.0.1',
    port = 15173,
    baseURL = `http://${host}:${port}`;
  const { app } = await buildApp({
    mode: 'demo',
    host,
    port: 0,
    webOrigin: baseURL,
    apiOrigin: 'http://127.0.0.1',
    database: 'memory://',
    features: { members: true, resources: true, seasons: true },
    oidc: [],
    owners: [],
  });
  t.after(() => app.close());
  const target = await app.listen({ host, port: 0 });
  const web = await preview({
    configFile: false,
    preview: { host, port, strictPort: true, proxy: { '/api': target } },
  });
  t.after(() => web.close());
  const browser = await chromium.launch({
    channel: process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chrome'),
  });
  t.after(() => browser.close());
  const page = await browser.newPage({ baseURL, reducedMotion: 'reduce' }),
    errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.setDefaultTimeout(7000);
  const text = (s) => page.getByText(s, { exact: true }).first();
  const click = (s) => text(s).click();
  const fill = (label, s) => page.getByLabel(label, { exact: true }).fill(s);
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 850 });
    await page.goto('/');
    await text('了解战队').waitFor();
    await page.evaluate(() => document.fonts.ready);
    assert.equal(await page.evaluate(() => document.body.scrollWidth), width);
    if (width < 960) {
      await page.getByRole('button', { name: '导航' }).click();
      await page.keyboard.press('Escape');
      await page.getByRole('dialog').waitFor({ state: 'hidden' });
    }
  }
  await page.getByRole('button', { name: '搜索' }).click();
  await fill('关键词', '测试');
  await page.getByLabel('提交搜索').click();
  await text('怎样整理一次测试记录？').waitFor();
  await page.goto('/resources');
  await page.locator('.entry').first().waitFor();
  assert.equal(await text('队内资料').count(), 0);
  await click('队员登录');
  await click('管理者演示');
  await click('我的账号');
  await page.getByRole('dialog').getByText('队内资料').click();
  await page.locator('.entry').first().click();
  const down = page.waitForEvent('download');
  await click('下载资料');
  assert.equal((await down).suggestedFilename(), 'team-demo.md');
  await page.goto('/studio');
  await click('＋ 文章');
  await fill('标题', '联调样稿');
  await page.getByLabel('文章分类').selectOption({ label: '工程记录' });
  await fill('正文', '正文联调示例。');
  await click('保存草稿');
  await text('草稿已保存').waitFor();
  await click('发布预览');
  await text('草稿预览').waitFor();
  await click('送审');
  await text('已送审').waitFor();
  await click('发布');
  await page.getByRole('dialog').getByRole('button', { name: '确认发布' }).click();
  await text('已发布').waitFor();
  const edit = page.url(),
    live = await text('查看线上版本').getAttribute('href');
  const visitor = await browser.newPage({ baseURL });
  await visitor.goto(live);
  await visitor.getByText('正文联调示例。', { exact: true }).waitFor();
  await page.goto(edit);
  await click('撤回');
  await fill('撤回原因', '核验撤回流程');
  await click('确认撤回');
  await text('已撤回').waitFor();
  await visitor.reload();
  await visitor.getByText('内容不存在或已停止公开').waitFor();
  await page.goto('/studio?media=1');
  await text('核查许可').waitFor();
  await click('我的账号');
  await click('退出登录');
  await text('队员登录').waitFor();
  assert.deepEqual(errors, []);
});
