import { strict as assert } from 'node:assert';
import { mkdtempDisposable, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { buildApp } from '../src/app.js';
import { config, season, start, text } from './helper.js';

function verifyRefs(value: unknown, schemas: Record<string, unknown>) {
  if (typeof value !== 'object' || !value) return;
  if ('$ref' in value) {
    const name = String(value.$ref).replace('#/components/schemas/', '');
    assert.ok(schemas[name], `未定义的引用：${name}`);
  }
  for (const obj of Object.values(value)) verifyRefs(obj, schemas);
}

describe('HTTP 与前后端契约', () => {
  it('本机演示通过独立 HTTP 端口读取合成资料、登录、筛选内部资料、下载和登出', async () => {
    const { app } = await buildApp({ ...config(), mode: 'demo' });
    try {
      const address = await app.listen({ port: 0, host: '127.0.0.1' }),
        base = address + '/api/v1';
      const index = await (await fetch(address)).json();
      assert.equal(index.links.resources, '/api/v1/resources');
      const live = await fetch(base + '/site');
      assert.equal(live.status, 200);
      assert.match(live.headers.get('cache-control')!, /no-store/);
      const { site } = await live.json();
      assert.equal(site.title, 'Orbit Studio');
      assert.equal(site.teamNumber, undefined);
      const publicList = await (await fetch(base + '/resources')).json();
      assert.equal(publicList.total, 1);
      const library = await (await fetch(base + '/resolve?path=/resources')).json();
      assert.equal(library.slot, 'resources');
      assert.equal(library.blocks[1].items[0].id, publicList.items[0].id);
      assert.equal((await (await fetch(base + '/members')).json()).total, 1);
      const login = await fetch(base + '/auth/demo', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-site-request': '1' },
        body: JSON.stringify({ as: 'member' }),
      });
      assert.equal(login.status, 200);
      const cookie = login.headers.getSetCookie()[0]!.split(';')[0]!;
      const team = await (
        await fetch(base + '/team/resources?visibility=team', { headers: { cookie } })
      ).json();
      assert.equal(team.items.length, 1);
      assert.ok(!JSON.stringify(publicList).includes(team.items[0].title));
      assert.ok(!JSON.stringify(library).includes(team.items[0].title));
      const query = '/resolve?path=' + team.items[0].path;
      assert.equal((await fetch(base + query, { headers: { cookie } })).status, 404);
      assert.equal(
        (await (await fetch(base + '/team' + query, { headers: { cookie } })).json()).id,
        team.items[0].id,
      );
      const url = address + team.items[0].download;
      assert.equal((await fetch(url)).status, 404);
      const download = await fetch(url, { headers: { cookie } });
      assert.match(await download.text(), /合成演示/);
      assert.equal(
        (await fetch(base + '/auth/logout', { method: 'POST', headers: { cookie, 'x-site-request': '1' } }))
          .status,
        200,
      );
      assert.equal((await fetch(url, { headers: { cookie } })).status, 404);
    } finally {
      await app.close();
    }
  });
  it('运行时 OpenAPI 与交付文件相同，操作编号唯一，引用完备，上传和幂等参数可读', async () => {
    const { app } = await buildApp(config());
    try {
      const spec = (await app.inject('/openapi.json')).json();
      const snapshot = JSON.parse(
        await readFile(new URL('../../../docs/backend/openapi.json', import.meta.url), 'utf8'),
      );
      assert.ok(
        JSON.stringify(snapshot) === JSON.stringify(spec),
        '接口有修改，请运行 pnpm openapi 后核对契约',
      );
      verifyRefs(spec, spec.components.schemas);
      const operations = Object.values(
        spec.paths as Record<string, Record<string, { operationId: string; responses: object }>>,
      ).flatMap(Object.values);
      assert.equal(operations.length, new Set(operations.map((op) => op.operationId)).size);
      assert.ok(operations.every((op) => Object.keys(op.responses).length >= 2));
      assert.ok(
        spec.paths['/api/v1/editor/assets'].post.requestBody.content['multipart/form-data'].schema.properties
          .file,
      );
      assert.ok(
        spec.paths['/api/v1/editor/documents/{id}/commands'].post.parameters.some(
          (p: { name: string }) => p.name === 'Idempotency-Key',
        ),
      );
    } finally {
      await app.close();
    }
  });
});

describe('模块开关与持久化重启', () => {
  it('纯内容站只需页面与文章，演示、导航、入口和接口契约均不依赖可选模块', async () => {
    const features = { members: false, resources: false, seasons: false };
    const { app } = await buildApp({ ...config(), mode: 'demo', features });
    try {
      const index = (await app.inject('/')).json();
      const spec = (await app.inject('/openapi.json')).json();
      const site = (await app.inject(index.links.site)).json();
      assert.deepEqual(site.features, features);
      assert.equal(spec.paths['/api/v1/editor/current-season'], undefined);
      assert.equal(site.site.title, 'Orbit Studio');
      const home = (await app.inject(index.links.home)).json();
      assert.deepEqual(
        home.blocks.map((block: { type: string }) => block.type),
        ['hero', 'posts'],
      );
      assert.ok((await app.inject(index.links.posts)).json().items.length > 0);
      for (const key of Object.keys(features)) {
        assert.equal(index.links[key], undefined);
        assert.equal(spec.paths['/api/v1/' + key], undefined);
        assert.equal((await app.inject('/api/v1/' + key)).statusCode, 404);
        assert.ok(!JSON.stringify(site.navigation).includes('"/' + key + '"'));
      }
    } finally {
      await app.close();
    }
  });
  it('关闭后隐藏路由、筛选、公开导航和区块；仍可发布通用文章，重启模块恢复引用', async () => {
    const dir = await mkdtempDisposable(join(tmpdir(), 'website-platform-'));
    const cfg = { ...config(), database: dir.path };
    let site: Awaited<ReturnType<typeof start>> | undefined;
    try {
      site = await start({ config: cfg });
      const s = await site.publish(season('old-season'));
      const cat = await site.publish({ kind: 'category', title: '社团消息' });
      const library = await site.publish({
        kind: 'page',
        title: '下载中心',
        slot: 'resources',
        blocks: [{ type: 'resources' }, { type: 'posts', mode: 'assigned' }],
      });
      const people = await site.publish({
        kind: 'page',
        title: '通讯录',
        slot: 'members',
        blocks: [{ type: 'members' }],
      });
      const hiddenDraft = await site.create(season('upcoming'));
      const file = await site.upload('note.md', Buffer.from('sample'));
      const post = await site.publish({
        kind: 'post',
        title: '旧站稿件',
        targetPageId: library.id,
        seasonId: s.id,
        categoryId: cat.id,
        blocks: [text],
      });
      const resource = await site.publish({
        kind: 'resource',
        title: '复用资料',
        license: 'CC0',
        credit: '样例',
        category: '例子',
        versionLabel: '1',
        source: { type: 'external', url: 'https://example.org/demo' },
        visibility: 'public',
      });
      const home = await site.publish({
        kind: 'page',
        title: '信息',
        slot: 'home',
        blocks: [
          { ...text, links: [{ label: '查看下载', target: { type: 'internal', id: library.id } }] },
          { type: 'resources' },
        ],
      });
      const menu = await site.publish({
        kind: 'menu',
        footer: [{ label: '联系成员', target: { type: 'internal', id: people.id } }],
        header: ['home', 'seasons', 'members', 'resources'].map((name) => ({
          label: name,
          target: { type: 'collection', name },
        })),
      });
      await site.close();
      site = undefined;
      site = await start({
        config: { ...cfg, features: { seasons: false, resources: false, members: false } },
      });
      for (const route of [
        '/members',
        '/resources',
        '/team/resources',
        '/seasons',
        '/archive/members',
        '/resources/' + resource.id + '/download',
      ]) {
        await site.call('GET', route, site.owner, undefined, 404);
      }
      const spec = (await site.app.inject('/openapi.json')).json();
      assert.equal(spec.paths['/api/v1/members'], undefined);
      verifyRefs(spec, spec.components.schemas);
      const info = await site.call('GET', '/site');
      assert.equal(info.navigation.header.length, 1);
      assert.equal(info.navigation.footer.length, 0);
      const desk = await site.call('GET', '/editor/workspace', site.owner);
      assert.equal(desk.counts.find((v: { kind: string }) => v.kind === 'page').total, 1);
      assert.equal(
        desk.counts.some((v: { kind: string }) => ['resource', 'season'].includes(v.kind)),
        false,
      );
      assert.equal((await site.call('GET', '/editor/documents?kind=page', site.owner)).total, 1);
      for (const doc of [s, resource, library, people, hiddenDraft]) {
        for (const tail of ['', '/history', '/history/1', '/preview'])
          await site.call('GET', '/editor/documents/' + doc.id + tail, site.owner, undefined, 404);
        await site.command(doc, 'restore', site.owner, { revision: 1 }, 404);
      }
      await site.command(hiddenDraft, 'submit', site.owner, {}, 404);
      await site.save(hiddenDraft, hiddenDraft.data, site.owner, 404);
      await site.call('POST', '/editor/documents/' + library.id + '/copy', site.owner, {}, 404);
      await site.upload('another.md', Buffer.from('text'), 404);
      await site.call(
        'PUT',
        '/editor/assets/' + file.id + '/permission',
        site.owner,
        {
          action: 'approve',
          expectedVersion: 1,
          scopes: ['file-public'],
          evidence: 'test',
          credit: 'sample',
          reviewed: true,
          expiresAt: '2027-08-01T00:00:00Z',
        },
        422,
      );
      const draft = await site.create({
        kind: 'page',
        title: '新页面',
        blocks: [{ ...text, links: [{ label: '新增链接', target: { type: 'internal', id: library.id } }] }],
      });
      await site.command(draft, 'publish', site.owner, {}, 422);
      const nav = await site.call('GET', '/editor/documents/' + menu.id, site.owner);
      await site.command(await site.save(nav, { ...nav.data, title: '更新导航' }), 'publish');
      const article = await site.call('GET', '/posts/' + post.id);
      assert.equal(article.season, null);
      assert.equal((await site.call('GET', '/posts?seasonId=' + s.id)).total, 0);
      assert.equal((await site.call('GET', '/resolve?path=/')).blocks.length, 1);
      const current = await site.call('GET', '/editor/documents/' + post.id, site.editor);
      const page = await site.call('GET', '/editor/documents/' + home.id, site.editor);
      await site.command(await site.save(current, { ...current.data, title: '通用更新' }), 'publish');
      await site.command(await site.save(page, { ...page.data, title: '新标题' }), 'publish');
      await site.close();
      site = undefined;
      await assert.rejects(buildApp({ ...cfg, mode: 'development' }), /数据环境/);
      site = await start({ config: cfg });
      const restored = await site.call('GET', '/posts/' + post.id);
      assert.equal(restored.title, '通用更新');
      assert.equal(restored.season.id, s.id);
      assert.equal((await site.call('GET', '/resolve?path=/')).blocks[1].items[0].id, resource.id);
      assert.equal((await site.call('GET', '/site')).navigation.header.length, 4);
      assert.equal((await site.call('GET', '/site')).navigation.footer[0].target.href, '/members');
      assert.equal((await site.call('GET', '/resolve?path=/')).blocks[0].links[0].href, '/resources');
      assert.equal((await site.call('GET', '/resolve?path=/resources')).blocks[1].items[0].id, post.id);
      assert.equal(
        (await site.call('GET', '/editor/documents/' + hiddenDraft.id, site.owner)).version,
        hiddenDraft.version,
      );
      await site.approve(file.id, ['file-public']);
    } finally {
      await site?.close();
      await dir.remove();
    }
  });
});
