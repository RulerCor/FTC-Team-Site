import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { openStore } from './store.mjs';
import { forms } from '../web/src/portal/forms.ts';
import seed from './seed.json' with { type: 'json' };
const credentials = (name) => ({ name, password: randomBytes(20).toString('hex') });
async function setup(t) {
  const invite = randomBytes(32).toString('hex');
  const s = openStore(':memory:', seed, createHash('sha256').update(invite).digest('hex'));
  t.after(() => s.close());
  const admin = s.who(await s.login({ ...credentials('owner'), invite }));
  return { s, admin, invite };
}
test('Invitation is single use and role changes invalidate sessions', async (t) => {
  const { s, admin, invite } = await setup(t);
  await assert.rejects(s.login({ ...credentials('second'), invite }));
  const editor = s.change(admin, 'invite', { role: 'editor' });
  const cookie = await s.login({ ...credentials('edit'), ...editor });
  const user = s.who(cookie);
  assert.equal(user.role, 'editor');
  assert.throws(() => s.change(user, 'invite', { role: 'admin' }));
  assert.throws(() => s.change(user, 'review', {}));
  assert.throws(() => s.change(admin, 'role', { role: 'editor', id: 'owner' }));
  s.change(admin, 'role', { role: 'disabled', id: user.name });
  assert.equal(s.who(cookie), undefined);
});
test('Every seed is editable, publishing checks consent and revision', async (t) => {
  const { s, admin } = await setup(t);
  assert.equal(seed.length, s.published().length);
  for (const entry of seed) s.change(admin, 'save', { id: entry.id, entry, revision: 1, permission: true });
  const entry = { id: 'person', kind: 'member', title: '公开昵称' };
  const b = { entry, id: entry.id, revision: 0 };
  assert.throws(() => s.change(admin, 'save', b));
  s.change(admin, 'save', { ...b, permission: true });
  assert.throws(() => s.change(admin, 'save', { ...b, permission: true }));
  s.change(admin, 'hide', { id: b.id, revision: 1 });
  assert.ok(!s.published().find((i) => i.id === b.id));
});
test('All forms persist once, public answers exclude contact data and require consent', async (t) => {
  const { s, admin } = await setup(t);
  const event = { id: 'open-day', kind: 'event', title: 'Open day', date: '2099-01-01', open: true };
  s.change(admin, 'save', { id: event.id, entry: event, revision: 0 });
  for (const [kind, [, ...fields]] of Object.entries(forms)) {
    const id = randomUUID(),
      contact = 'contact@example.org';
    const b = {
      kind,
      answers: fields.map((_, i) => (kind === 'contribute' && i === 1 ? 'https://example.org/' : '1')),
      allow: kind === 'message',
      consent: true,
      id,
      contact,
      ref: event.id,
    };
    assert.throws(() => s.submit({ ...b, consent: false }));
    assert.deepEqual(s.submit(b), { id });
    assert.deepEqual(s.submit(b), { id });
    const publish = () => s.change(admin, 'review', { id, status: '已完成', shared: true, reply: '回复' });
    if (b.allow) publish();
    else assert.throws(publish);
  }
  assert.equal(s.portal().wall.length, 1);
  assert.ok(!JSON.stringify(s.portal()).includes('contact@example.org'));
  assert.equal(s.desk(admin).inbox.length, Object.keys(forms).length);
  s.change(admin, 'erase', { id: s.portal().wall[0].id });
  assert.equal(s.portal().wall.length, 0);
  s.change(admin, 'hide', { id: event.id, revision: 1 });
  assert.throws(() =>
    s.submit({
      kind: 'event',
      ref: event.id,
      consent: true,
      id: randomUUID(),
      answers: ['1', 'ok'],
      contact: 'x',
    }),
  );
});
