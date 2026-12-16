import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { createHash, randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';

test(
  'Portal navigation, private registration, upload, moderation, and publication',
  { timeout: 100000 },
  async (t) => {
    const data = await mkdtemp(join(tmpdir(), 'portal-'));
    const invite = randomBytes(32).toString('hex');
    const baseURL = 'http://127.0.0.1:15175';
    const service = spawn(process.execPath, ['../portal/server.mjs'], {
      stdio: 'inherit',
      env: {
        ...process.env,
        PORTAL_WEB: 'dist/landing',
        PORTAL_DATA: data,
        PORTAL_PORT: '15175',
        PORTAL_BOOTSTRAP_HASH: createHash('sha256').update(invite).digest('hex'),
      },
    });
    t.after(async () => {
      if (service.exitCode === null) {
        service.kill();
        await once(service, 'exit');
      }
      await rm(data, { recursive: true, force: true, maxRetries: 3 });
    });
    const browser = await chromium.launch({
      channel: process.env.BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : 'chrome'),
    });
    t.after(() => browser.close());
    const page = await browser.newPage({ baseURL, reducedMotion: 'reduce' });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.setDefaultTimeout(5000);
    const click = (text) => page.getByText(text, { exact: true }).first().click();
    const go = async (path) => {
      await page.goto(path);
      await page.locator('header').waitFor();
      await page.evaluate(() => document.fonts.ready);
    };
    for (const width of [320, 768, 1440]) {
      await page.setViewportSize({ width, height: 850 });
      for (const path of [
        '/',
        '/seasons',
        '/team',
        '/events',
        '/tool',
        '/resources',
        '/community',
        '/community/engineering',
        '/support',
        '/brand',
        '/manage',
        '/media',
        '/news',
      ]) {
        await go(path);
        const actual = await page.evaluate(() => document.body.scrollWidth);
        if (actual > width) errors.push([path, width, actual]);
      }
    }
    await go('/community/message');
    await page.locator('[name=a0]').fill('试运行');
    await page.locator('[name=allow]').check();
    await page.locator('[name=consent]').check();
    await click('提交访客留言');
    await page.getByText(/回执编号/).waitFor();
    await go('/manage#invite=' + invite);
    await page.locator('[name=name]').fill('owner');
    await page.locator('[name=password]').fill(randomBytes(20).toString('hex'));
    await click('创建并登录');
    await click('收件箱');
    await page.locator('.port-letter summary').click();
    await page.locator('[name=reply]').fill('已答复');
    await page.locator('[name=shared]').check();
    await click('保存处理结果');
    await page.getByText('已保存', { exact: true }).waitFor();
    await go('/community');
    await page.getByText('试运行', { exact: true }).waitFor();
    await go('/manage');
    await page.getByLabel('内容类型').selectOption('resource');
    await page.getByRole('button', { name: /新建共享资料/ }).click();
    await page.locator('[name=title]').fill('测试资料');
    await page
      .locator('input[type=file]')
      .last()
      .setInputFiles({ name: 'readme.txt', mimeType: 'text/plain', buffer: Buffer.from('portal') });
    await page.waitForFunction(() => document.querySelector('[name=url]').value.includes('/files/'));
    const href = await page.locator('[name=url]').inputValue();
    assert.equal((await fetch(baseURL + href)).status, 404);
    await click('预览并核对');
    await page.locator('dialog input[type=checkbox]').check();
    await click('立即公开');
    await page.getByText('已保存', { exact: true }).waitFor();
    assert.equal(await (await fetch(baseURL + href)).text(), 'portal');
    page.on('dialog', (dialog) => dialog.accept());
    await page.locator('.port-letter').filter({ hasText: '测试资料' }).getByText('撤下').click();
    await delay(250);
    assert.equal((await fetch(baseURL + href)).status, 404);
    assert.deepEqual(errors, []);
  },
);
