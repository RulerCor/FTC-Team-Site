import { checkMotion, checkCatalog, checkWorkBench, checkAdmin, checkTouch } from './interactions.mjs';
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
  { timeout: 150000 },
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
        '/search',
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
    await go('/');
    await checkMotion(page);
    await page.evaluate(() => localStorage.setItem('ftc-appearance', 'ion'));
    await go('/');
    await page.waitForFunction(() => document.querySelector('.universe')?.currentSrc.includes('eclipse'));
    assert.equal(await page.locator('.theme-switch').count(), 0);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await checkWorkBench(page, go);
    await checkTouch(browser, baseURL);
    await checkCatalog(page, go, baseURL);
    await go('/community/message');
    await page.locator('[name=a0]').fill('试运行');
    assert.equal(await page.locator('[name=a0]').inputValue(), '试运行');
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
    await page.getByLabel('资料分区').selectOption('mechanical');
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
    await page.locator('.port-letter').filter({ hasText: '测试资料' }).getByText('撤下').click();
    await page.getByRole('dialog').getByRole('button', { name: '确认撤下' }).click();
    await delay(250);
    assert.equal((await fetch(baseURL + href)).status, 404);
    await checkAdmin(page, go);
    await go('/resources');
    await page.getByRole('button', { name: /机械区/ }).click();
    await page.getByLabel('搜索资料').fill('连接板');
    await page.getByLabel('资料类型').selectOption('CAD 模型');
    await page.getByLabel('资料标签').selectOption('机械');
    const current = page.url();
    const row = page.locator('.res-row').filter({ hasText: '参数化连接板' });
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const share = page.getByRole('button', { name: '复制链接 · 当前资料列表' });
    await share.click();
    await share.getByText('已复制').waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), current);
    await row.getByRole('button', { name: /复制链接/ }).click();
    await row.getByText('已复制').waitFor();
    assert.equal(
      await page.evaluate(() => navigator.clipboard.readText()),
      baseURL + '/resources/hole-spacing',
    );
    const file = page.waitForEvent('download');
    await row.getByRole('button', { name: /下载/ }).click();
    assert.match((await file).suggestedFilename(), /\.scad$/);
    await row.locator('h3').click();
    await page.getByRole('link', { name: '返回资料库' }).first().click();
    await row.waitFor();
    assert.equal(page.url(), current);
    assert.ok(await row.locator('a.res-title').evaluate((el) => document.activeElement === el));
    await page.evaluate(() =>
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }),
    );
    const copy = row.getByRole('button', { name: /复制链接/ });
    await copy.click();
    const manual = row.locator('.manual-copy input');
    assert.equal(await manual.inputValue(), baseURL + '/resources/hole-spacing');
    assert.ok(await manual.evaluate((el) => el.selectionStart === 0 && el.selectionEnd === el.value.length));
    await page.keyboard.press('Escape');
    await manual.waitFor({ state: 'hidden' });
    assert.ok(await copy.evaluate((el) => document.activeElement === el));
    await page.getByRole('link', { name: '新建资料' }).click();
    await page.getByLabel('资料分区').waitFor();
    assert.equal(await page.getByLabel('资料分区').inputValue(), 'mechanical');
    assert.deepEqual(errors, []);
  },
);
