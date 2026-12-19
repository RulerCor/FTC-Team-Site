import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const focused = (locator) => locator.evaluate((el) => document.activeElement === el);

export async function checkMotion(page) {
  const menu = page.getByRole('button', { name: '导航', exact: true });
  await menu.click();
  await page.getByRole('dialog', { name: '全部栏目' }).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('dialog').waitFor({ state: 'hidden' });
  assert.ok(await focused(menu));
  assert.equal(await page.locator('.particles, .orbit-trigger, .motion-control').count(), 0);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const pause = page.getByRole('button', { name: '暂停轨道动画' });
  const core = page.getByRole('button', { name: '加速轨道' });
  const canvas = page.locator('.particles');
  // Canvas pixels, not only the icon, must stay unchanged while paused.
  await core.click();
  await core.press('Enter');
  await pause.click();
  const pixels = () => canvas.evaluate((c) => c.toDataURL());
  assert.ok(await core.isDisabled());
  const before = await pixels();
  await delay(180);
  assert.ok(before === (await pixels()), 'paused ring moved');
  await page.getByRole('button', { name: '播放轨道动画' }).click();
  await delay(250);
  assert.ok(before !== (await pixels()), 'ring did not resume');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await canvas.waitFor({ state: 'detached' });
}

export async function checkWorkBench(page, go) {
  await go('/tool/rubber-band');
  const shaft = page.getByRole('slider', { name: '右轮位置' });
  const control = page.getByLabel('中心距', { exact: true });
  const original = await control.inputValue();
  const value = async () => Number(await shaft.getAttribute('aria-valuenow'));
  const drag = async () => {
    await shaft.scrollIntoViewIfNeeded();
    const b = await shaft.boundingBox();
    const x = b.x + b.width / 2,
      y = b.y + b.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 18, y, { steps: 4 });
    assert.ok((await value()) > Number(original), 'captured pointer did not move the wheel');
  };
  for (const cancel of [
    () => page.keyboard.press('Escape'),
    () => page.evaluate(() => window.dispatchEvent(new Event('blur'))),
    () => shaft.dispatchEvent('pointercancel'),
    () => shaft.dispatchEvent('lostpointercapture'),
  ]) {
    await drag();
    await cancel();
    await page.mouse.up();
    assert.equal(await control.inputValue(), original);
  }
  await drag();
  const next = await value();
  await page.mouse.up();
  assert.equal(Number(await control.inputValue()), next);
  await shaft.press('ArrowLeft');
  assert.equal(await value(), next - 1);
  await shaft.press('End');
  assert.equal(await value(), 240);
  await shaft.press('Home');
  assert.equal(await value(), 100);
  await page.getByRole('button', { name: '重置' }).click();
  assert.equal(await control.inputValue(), original);
  const ready = page.waitForEvent('download');
  await page.getByRole('button', { name: /下载.*DXF/ }).click();
  const dxf = await ready;
  assert.equal(dxf.suggestedFilename(), 'rubber-band-mm.dxf');
  const body = await readFile(await dxf.path(), 'utf8');
  assert.equal(body.match(/\bPOLYLINE\b/g).length, 2);
  assert.equal(body.match(/\bVERTEX\b/g).length, 8);
  assert.match(body, /EOF\s*$/);
}

export async function checkCatalog(page, go, baseURL) {
  // A fixed calendar and mechanism set make this exercise independent of today's date
  // and of which seasons or events a team has decided to publish.
  const data = await (await fetch(baseURL + '/portal/site')).json();
  const items = [
    ...data.items.filter((i) => i.kind === 'home' || i.kind === 'resource'),
    { id: 'example-season', kind: 'season', title: '练习赛季', category: '2032' },
    { id: 'example-bot', kind: 'robot', title: '机器人', related: 'example-season' },
    ...['Intake', 'Transfer', 'Shooter'].map((category) => ({
      kind: 'mechanism',
      id: 'example-' + category.toLowerCase(),
      category,
      title: category,
      related: 'example-bot',
    })),
    { id: 'leap', kind: 'event', title: '跨月活动', date: '2032-02-29', extra: '2032-03-03' },
    { id: 'meet', kind: 'event', title: '三月活动', date: '2032-03-02' },
    { id: 'event', kind: 'event', title: '其他活动', date: '2032-03-10' },
    ...[1, 2, 3].map((n) => ({ id: 'news-' + n, kind: 'news', title: '公开简讯' + n })),
  ];
  const route = (r) => r.fulfill({ json: { ...data, items } });
  await page.route('**/portal/site', route);
  try {
    await go('/');
    const info = page.locator('.dispatch a');
    const initial = await info.getAttribute('href');
    const next = page.getByRole('button', { name: '下一条动态' });
    const box = await next.boundingBox();
    await next.click();
    assert.notEqual(initial, await info.getAttribute('href'));
    assert.deepEqual(await next.boundingBox(), box);
    await page.getByRole('button', { name: '上一条动态' }).click();
    assert.equal(initial, await info.getAttribute('href'));
    await go('/events?month=2032-02');
    await page.getByRole('button', { name: /2032-02-29/ }).waitFor();
    await page.getByRole('button', { name: '下个月' }).click();
    await page.getByRole('button', { name: /2032-03-02/ }).click();
    assert.equal(await page.locator('#month-plan .out-event').count(), 2);
    const saved = page.url();
    await page.locator('#month-plan .out-event').first().click();
    await page.locator('.out-ticket a[href^="/events"]').first().click();
    await page.locator('#month-plan').waitFor();
    assert.equal(page.url(), saved);
    assert.ok(await focused(page.locator('#month-plan .out-event').first()));
    await page.getByRole('button', { name: '显示整月' }).click();
    assert.equal(await page.locator('#month-plan .out-event').count(), 3);
    await go('/seasons');
    assert.equal(await page.locator('animateMotion').count(), 0);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const choices = page.locator('.eng-stages button');
    for (const i of [2, 0, 1, 2]) await choices.nth(i).click();
    assert.equal(new URL(page.url()).searchParams.get('part'), 'example-shooter');
    await page.reload();
    await page.locator('.eng-stages button[aria-pressed=true]').filter({ hasText: 'Shooter' }).waitFor();
    await page.getByRole('button', { name: '演示轨迹' }).click();
    await page.waitForFunction(
      () =>
        document.querySelector('animateMotion')?.parentElement.getCTM().e > 0 &&
        document.querySelector('animateMotion')?.parentElement.getBoundingClientRect().x -
          document.querySelector('.mechanism svg').getBoundingClientRect().x >
          document.querySelector('.mechanism svg').clientWidth * 0.38,
    );
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.locator('animateMotion').waitFor({ state: 'detached' });
    await go('/search');
    await page.getByLabel('关键词').fill('连接板  OpenSCAD');
    await page.getByLabel('搜索栏目').selectOption('resources');
    assert.equal(await page.locator('.site-find .entry').count(), 1);
    const url = page.url();
    await page.locator('.site-find .entry').first().click();
    await page.waitForURL('**/resources/hole-spacing');
    await page.goBack();
    await page.locator('.site-find .entry').first().waitFor();
    assert.equal(page.url(), url);
    assert.ok(await focused(page.locator('.site-find .entry').first()));
  } finally {
    await page.unroute('**/portal/site', route);
  }
}

export async function checkAdmin(page, go) {
  await go('/manage?kind=resource');
  const row = page.locator('.port-letter').filter({ hasText: '参数化连接板' }).first();
  await row.getByRole('button', { name: '移动', exact: true }).click();
  await row.getByLabel('移至分区').selectOption('electrical');
  const confirm = row.getByRole('button', { name: '确认移动' });
  await confirm.click();
  await page.getByRole('dialog', { name: '移动 1 条资料？' }).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('dialog').waitFor({ state: 'hidden' });
  assert.ok(await focused(confirm));
  await row.getByRole('button', { name: '取消移动' }).click();
  let submissions = 0;
  const count = (r) => {
    submissions++;
    return r.continue();
  };
  await page.route('**/portal/resource-meta', count);
  try {
    // The mutation is accepted but the refresh fails. Checking again must only GET.
    await page.route('**/portal/desk', (r) => r.abort(), { times: 1 });
    await row.getByRole('button', { name: '置顶', exact: true }).click();
    await page.getByRole('alert').filter({ hasText: '操作已生效' }).waitFor();
    await page.getByRole('button', { name: '核对结果' }).click();
    await row.getByRole('button', { name: '取消置顶' }).waitFor();
    assert.equal(submissions, 1);
  } finally {
    await page.unroute('**/portal/resource-meta', count);
  }
}

export async function checkTouch(browser, baseURL) {
  const p = await browser.newPage({
    baseURL,
    viewport: { width: 390, height: 840 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: 'reduce',
  });
  try {
    await p.goto('/tool/rubber-band');
    const hub = p.getByRole('slider', { name: '右轮位置' });
    await hub.waitFor();
    await p.evaluate(() => document.fonts.ready);
    const cdp = await p.context().newCDPSession(p);
    // Feed a touch gesture to Chromium itself so browser-generated pointercancel is exercised.
    const move = async (dx, dy = 0, cancel = false) => {
      await hub.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
      const { x, y, width, height } = await hub.boundingBox();
      const touch = (type, t) =>
        cdp.send('Input.dispatchTouchEvent', {
          type,
          touchPoints:
            t === undefined ? [] : [{ x: x + width / 2 + dx * t, y: y + height / 2 + dy * t, id: 1 }],
        });
      await touch('touchStart', 0);
      for (const fraction of [0.3, 0.6, 1]) await touch('touchMove', fraction);
      await touch(cancel ? 'touchCancel' : 'touchEnd');
      await p.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
      );
    };
    const value = async () => Number(await hub.getAttribute('aria-valuenow'));
    const first = await value();
    await move(25);
    const second = await value();
    assert.ok(second > first);
    await move(-24, 0, true);
    assert.equal(await value(), second);
    const y = await p.evaluate(() => scrollY);
    await move(0, -74);
    await p.waitForFunction((before) => window.scrollY > before, y);
    assert.equal(await value(), second);
  } finally {
    await p.close();
  }
}
