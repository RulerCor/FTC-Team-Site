import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openStore } from './store.mjs';

const admin = { name: 'owner', role: 'admin' };
const editor = { name: 'writer', role: 'editor' };
const resource = (id, section) => ({ id, kind: 'resource', title: id, section, body: '原文' });
const page = (s, id) => s.desk(admin).pages.find((r) => r.id === id);
function setup(t, entries = []) {
  const s = openStore(':memory:', entries);
  t.after(() => s.close());
  return s;
}

test('首次创建配置只补齐未经编辑的同 ID 种子，重启不再回填或恢复已删除的分区', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ftc-sections-'));
  const path = join(dir, 'site.sqlite');
  const old = new DatabaseSync(path);
  old.exec(
    'CREATE TABLE pages (id TEXT PRIMARY KEY, data TEXT, visible INTEGER, revision INTEGER, author TEXT)',
  );
  const insert = old.prepare('INSERT INTO pages VALUES (?,?,1,?,?)');
  for (const id of ['original', 'assigned', 'author', 'edited', 'other', 'later', 'invalid']) {
    const entry = resource(id, id === 'assigned' ? 'it' : undefined);
    insert.run(id, JSON.stringify(entry), id === 'edited' ? 2 : 1, id === 'author' ? '队员' : '初始内容');
  }
  old.close();
  const seeds = ['original', 'assigned', 'author', 'edited'].map((id) => ({
    ...resource(id, 'mechanical'),
    body: '新版正文',
  }));
  let s = openStore(path, [...seeds, resource('invalid', 'missing')]);
  t.after(() => {
    s.close();
    rmSync(dir, { recursive: true, force: true });
  });
  assert.deepEqual(page(s, 'original').data, resource('original', 'mechanical'));
  assert.equal(page(s, 'original').revision, 1);
  assert.equal(page(s, 'assigned').data.section, 'it');
  for (const id of ['author', 'edited', 'other', 'later', 'invalid'])
    assert.equal(page(s, id).data.section, undefined);
  s.change(admin, 'sections', { op: 'delete', id: 'outreach', revision: 1 });
  s.close();
  s = openStore(path, [...seeds, resource('later', 'it'), resource('new', 'outreach')]);
  assert.equal(page(s, 'later').data.section, undefined);
  assert.equal(page(s, 'new').data.section, undefined);
  assert.equal(s.desk(admin).sectionsRevision, 2);
  assert.ok(!s.portal().sections.some((x) => x.id === 'outreach'));
});

test('分区按稳定 ID 增删改排序，所有管理变更核对版本并记录审计', (t) => {
  const s = setup(t);
  const edit = (op, revision, id, name) => s.change(admin, 'sections', { op, revision, id, name });
  assert.deepEqual(
    s.portal().sections.map((x) => x.name),
    ['机械区', '程电区', '外联区', 'IT 区'],
  );
  assert.deepEqual(s.desk(editor).sections, s.portal().sections);
  for (const name of [' ', 'ＩＴ区', '未分区', '机械区', 'x'.repeat(33)])
    assert.throws(() => edit('add', 1, '', name), { status: 400 });
  edit('add', 1, '', ' 制造 ');
  const { id, name } = s.portal().sections.at(-1);
  assert.equal(name, '制造');
  assert.throws(() => edit('delete', 1, id), { status: 409 });
  assert.throws(() => edit('up', undefined, id), { status: 409 });
  edit('rename', 2, id, '加工区');
  edit('up', 3, id);
  assert.deepEqual(s.portal().sections[3], { id, name: '加工区' });
  edit('down', 4, id);
  assert.equal(s.portal().sections.at(-1).id, id);
  edit('delete', 5, id);
  assert.equal(s.desk(admin).audit.length, 5);
  assert.ok(s.desk(admin).audit.every((r) => r.actor === admin.name && r.action === 'sections'));
});

test('编辑可为新旧资料首次选区，不能管理分区、换区或更改置顶，缺少新字段时保留原值', (t) => {
  const s = setup(t, [resource('old')]);
  for (const user of [editor, { name: 'reader', role: 'inbox' }, undefined]) {
    for (const action of ['sections', 'resource-meta'])
      assert.throws(() => s.change(user, action, {}), { status: 403 });
  }
  const save = (entry, revision) => s.change(editor, 'save', { id: entry.id, entry, revision });
  save(resource('old'), 1);
  save(resource('old', 'it'), 2);
  save(resource('new', 'electrical'), 0);
  assert.throws(() => save(resource('bad', 'missing'), 0), { status: 409 });
  assert.throws(() => save({ ...resource('bad'), pinned: true }, 0), { status: 403 });
  for (const section of ['mechanical', ''])
    assert.throws(() => save(resource('old', section), 3), { status: 403 });
  s.change(admin, 'resource-meta', { id: 'old', revision: 3, pinned: true });
  assert.throws(() => save({ ...resource('old'), pinned: false }, 4), { status: 403 });
  save(resource('old'), 4);
  const entry = s.portal().items.find((e) => e.id === 'old');
  assert.equal(entry.section, 'it');
  assert.equal(entry.pinned, true);
  assert.throws(() => save({ ...resource('photo', 'it'), image: 'https://example.org/i.png' }, 0));
});

test('单项移动和置顶核对资料版本、类型和目标，不重新发布被撤下的资料', (t) => {
  const s = setup(t, [resource('a', 'it'), { id: 'news', kind: 'news', title: '新闻' }]);
  const meta = (revision, fields) => s.change(admin, 'resource-meta', { id: 'a', revision, ...fields });
  assert.throws(() => meta(1, { id: 'news', pinned: true }), { status: 400 });
  assert.throws(() => meta(1, { pinned: 'false' }), { status: 400 });
  assert.throws(() => meta(1, { section: 'missing' }), { status: 409 });
  assert.throws(() => meta(1, { section: 'mechanical', sectionsRevision: 0 }), { status: 409 });
  s.change(editor, 'hide', { id: 'a', revision: 1 });
  assert.throws(() => s.change(admin, 'sections', { op: 'delete', id: 'it', revision: 1 }), { status: 409 });
  assert.throws(() => meta(1, { pinned: true }), { status: 409 });
  meta(2, { pinned: true });
  meta(3, { section: 'mechanical' });
  assert.deepEqual(page(s, 'a').data, { ...resource('a', 'mechanical'), pinned: true });
  meta(4, { pinned: false });
  assert.equal(page(s, 'a').data.pinned, false);
  assert.equal(page(s, 'a').visible, 0);
  assert.equal(page(s, 'a').revision, 5);
  assert.equal(page(s, 'a').author, admin.name);
  assert.ok(!s.portal().items.find((e) => e.id === 'a'));
  assert.equal(s.desk(admin).audit.filter((a) => a.action === 'resource-meta').length, 3);
});

test('分区改名后旧表单不能发布，重新核对后可保存，旧版本不能覆盖新归属', (t) => {
  const s = setup(t);
  const entry = { ...resource('pinned', 'it'), pinned: true, category: '代码仓库' };
  const save = (sectionsRevision) =>
    s.change(admin, 'save', { id: entry.id, entry, revision: 0, sectionsRevision });
  s.change(admin, 'sections', { op: 'rename', id: 'it', name: '信息技术', revision: 1 });
  assert.throws(() => save(1), { status: 409 });
  assert.equal(s.portal().items.length, 0);
  save(2);
  s.change(admin, 'resource-meta', { id: entry.id, section: 'mechanical', revision: 1 });
  assert.throws(() => s.change(admin, 'save', { id: entry.id, entry, revision: 1 }), { status: 409 });
  assert.deepEqual(s.portal().items[0], { ...entry, open: false, section: 'mechanical' });
});

test('整区迁移核对全部资料和版本，拒绝部分移动，非空分区不能删除', (t) => {
  const s = setup(t, [resource('a', 'it'), { ...resource('b', 'it'), pinned: true }, resource('other')]);
  const edit = (body) => s.change(admin, 'sections', { revision: 1, id: 'it', ...body });
  const move = (versions) => edit({ op: 'move', to: 'outreach', versions });
  s.change(editor, 'hide', { id: 'b', revision: 1 });
  assert.throws(() => edit({ op: 'delete' }), { status: 409 });
  for (const versions of [{ a: 1 }, { a: 1, b: 1 }, { a: 1, b: 2, other: 1 }])
    assert.throws(() => move(versions), { status: 409 });
  assert.equal(page(s, 'a').revision, 1);
  assert.equal(page(s, 'b').data.section, 'it');
  move({ a: 1, b: 2 });
  assert.equal(page(s, 'a').data.section, 'outreach');
  assert.equal(page(s, 'b').revision, 3);
  assert.equal(page(s, 'b').data.pinned, true);
  assert.equal(page(s, 'b').visible, 0);
  assert.throws(() => s.change(editor, 'save', { id: 'a', revision: 1, entry: resource('a') }), {
    status: 409,
  });
  edit({ op: 'move', id: '', to: 'mechanical', versions: { other: 1 } });
  assert.equal(page(s, 'other').data.section, 'mechanical');
  edit({ op: 'delete' });
  assert.ok(!s.portal().sections.some((x) => x.id === 'it'));
});
