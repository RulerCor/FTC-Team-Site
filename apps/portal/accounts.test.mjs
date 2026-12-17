import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openStore } from './store.mjs';

const secret = () => randomBytes(32).toString('hex');
const digest = (code) => createHash('sha256').update(code).digest('hex');
const day = 86400000;

test('Expired and replaced bootstrap invitations stay expired across cleanup and restarts', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'portal-first-'));
  const path = join(dir, 'site.sqlite');
  const first = secret();
  const next = secret();
  let store;
  function restart(code) {
    store?.close();
    store = openStore(path, [], code && digest(code));
  }
  t.after(async () => {
    store?.close();
    await rm(dir, { recursive: true, force: true });
  });
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  restart(first);
  const { expiry } = store.inspect(first);
  t.mock.timers.tick(day);
  restart(first);
  assert.equal(store.inspect(first).expiry, expiry);
  t.mock.timers.tick(60 * day);
  store.prune();
  restart();
  restart(first);
  assert.throws(() => store.inspect(first), { status: 410 });
  await assert.rejects(store.login({ name: 'first', password: secret(), invite: first }), { status: 410 });
  restart(next);
  restart(first);
  assert.throws(() => store.inspect(first), { status: 410 });
  const replacement = secret();
  restart(replacement);
  restart(next);
  assert.throws(() => store.inspect(next), { status: 410 });
  const cookie = await store.login({ name: 'owner', password: secret(), invite: replacement });
  assert.equal(store.who(cookie).role, 'admin');
  const extra = secret();
  restart(extra);
  assert.throws(() => store.inspect(extra), { status: 403 });
});

test('Corrections preserve an invitation, concurrent submissions claim its role once', async (t) => {
  const first = secret();
  const store = openStore(':memory:', [], digest(first));
  t.after(() => store.close());
  const admin = store.who(await store.login({ name: 'owner', password: secret(), invite: first }));
  const { invite } = store.change(admin, 'invite', { role: 'inbox' });
  const input = { name: '队员', password: secret(), invite, role: 'admin' };
  await assert.rejects(store.login({ ...input, name: 'OWNER' }), { status: 409 });
  await assert.rejects(store.login({ ...input, name: 'bad name' }), { status: 400 });
  await assert.rejects(store.login({ ...input, password: 'short' }), { status: 400 });
  const formatted = invite.toUpperCase().match(/.{8}/g).join(' ');
  assert.equal(store.inspect(formatted).role, 'inbox');
  const claims = await Promise.allSettled([
    store.login({ ...input, invite: formatted }),
    store.login({ ...input, name: 'other' }),
  ]);
  const won = claims.filter((r) => r.status === 'fulfilled');
  assert.equal(won.length, 1);
  assert.equal(claims.find((r) => r.status === 'rejected').reason.status, 409);
  const user = store.who(won[0].value);
  assert.equal(user.role, 'inbox');
  assert.equal(store.desk(admin).users.length, 2);
  assert.throws(() => store.inspect(invite), { status: 409 });
  assert.deepEqual(store.who(await store.login({ name: user.name, password: input.password })), user);
  assert.ok(!JSON.stringify(store.desk(admin)).includes(invite));
});

test('Revoking a verified invitation before account creation prevents registration', async (t) => {
  const first = secret();
  const store = openStore(':memory:', [], digest(first));
  t.after(() => store.close());
  const admin = store.who(await store.login({ name: 'owner', password: secret(), invite: first }));
  const { invite } = store.change(admin, 'invite', { role: 'editor' });
  const pending = store.login({ name: 'editor', password: secret(), invite });
  store.change(admin, 'cancel', { id: digest(invite) });
  await assert.rejects(pending, { status: 403 });
  assert.equal(store.desk(admin).users.length, 1);
});

test('Expiry during registration stops creation, while a used link still points to login', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
  const first = secret();
  const store = openStore(':memory:', [], digest(first));
  t.after(() => store.close());
  const admin = store.who(await store.login({ name: 'owner', password: secret(), invite: first }));
  const { invite } = store.change(admin, 'invite', { role: 'editor' });
  const pending = store.login({ name: 'editor', password: secret(), invite });
  t.mock.timers.tick(day);
  await assert.rejects(pending, { status: 410 });
  assert.equal(store.desk(admin).users.length, 1);
  t.mock.timers.tick(7 * day);
  store.prune();
  assert.throws(() => store.inspect(first), { status: 409 });
  t.mock.timers.tick(30 * day);
  store.prune();
  assert.throws(() => store.inspect(first), { status: 403 });
});
