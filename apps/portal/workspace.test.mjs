import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash, randomBytes } from 'node:crypto';
import { openStore } from './store.mjs';
import { buildApp } from '../api/dist/app.js';

test('Portal and editorial workstation share active invitations and enforce revocation', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'ftc-roles-'));
  const portalDatabase = join(dir, 'site.sqlite');
  const invite = randomBytes(32).toString('hex');
  const db = openStore(portalDatabase, [], createHash('sha256').update(invite).digest('hex'));
  t.after(async () => {
    await app.close();
    db.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 4 });
  });
  const { app } = await buildApp(
    {
      mode: 'production',
      host: '127.0.0.1',
      port: 0,
      apiOrigin: 'https://team.example.org',
      webOrigin: 'https://team.example.org',
      alternateOrigin: 'https://127.0.0.1:8443',
      database: 'memory://',
      portalDatabase,
      ledger: join(dir, 'ledger'),
      features: { members: true, resources: true, seasons: true },
      oidc: [],
      owners: [],
    },
    {
      providers: new Map([
        [
          'github',
          {
            id: 'github',
            label: 'Example',
            issuer: 'https://auth.example.org',
            authorize: async ({ state, redirect }) =>
              'https://auth.example.org/?' + new URLSearchParams({ state, redirect }),
            subject: async () => 'member-subject',
          },
        ],
      ]),
    },
  );

  async function oauth(local, expected, origin = 'https://team.example.org') {
    const cookies = local ? { '__Host-portal': local } : {};
    const start = await app.inject({
      method: 'POST',
      url: '/api/v1/auth/github/start',
      headers: { origin, host: new URL(origin).host },
      cookies,
      payload: { bind: !!local },
    });
    assert.equal(start.statusCode, 200);
    const state = new URL(start.json().url).searchParams.get('state');
    assert.equal(
      new URL(start.json().url).searchParams.get('redirect'),
      origin + '/api/v1/auth/github/callback',
    );
    const callback = await app.inject({
      url: '/api/v1/auth/github/callback?code=example&state=' + state,
      headers: { host: new URL(origin).host },
      cookies: { ...cookies, team_auth_flow: start.cookies.find((c) => c.name === 'team_auth_flow').value },
    });
    assert.equal(callback.statusCode, 303);
    assert.equal(
      callback.headers.location,
      origin + '/work/auth/complete?' + (expected ?? (local ? 'status=linked' : 'status=signed_in')),
    );
    return callback.cookies.find((c) => c.name === 'team_session')?.value;
  }

  const send = (path, cookie, method = 'GET') =>
    app.inject({
      url: '/api/v1/' + path,
      method,
      cookies: cookie ? { '__Host-portal': cookie } : {},
      headers: { origin: 'https://127.0.0.1:8443' },
    });
  assert.equal((await send('auth/me')).statusCode, 401);
  assert.equal(await oauth(null, 'error=INVITATION_REQUIRED', 'https://127.0.0.1:8443'), undefined);
  assert.equal((await send('auth/demo', null, 'POST')).statusCode, 404);
  const owner = await db.login({ name: 'owner', invite, password: randomBytes(32).toString('hex') });
  const actor = db.who(owner);
  assert.deepEqual((await send('auth/me', owner)).json().roles, ['admin', 'publisher', 'archivist']);
  assert.equal((await send('admin/accounts', owner)).statusCode, 200);
  for (const frozen of [true, false]) {
    const update = await app.inject({
      url: '/api/v1/admin/freeze',
      method: 'PUT',
      cookies: { '__Host-portal': owner },
      headers: { origin: 'https://team.example.org' },
      payload: { frozen, reason: 'integration test' },
    });
    assert.equal(update.statusCode, 200);
    assert.equal((await send('public-index')).json().frozen, frozen);
  }
  const { invite: code } = db.change(actor, 'invite', { role: 'member' });
  const password = randomBytes(32).toString('hex');
  const member = await db.login({ name: 'member', password, invite: code });
  assert.equal((await send('admin/accounts', member)).statusCode, 403);
  assert.equal((await send('team/resources', member)).statusCode, 200);
  assert.equal((await send('public-index')).json().items.length, 0);
  db.change(actor, 'role', { id: 'member', role: 'archivist' });
  assert.equal((await send('auth/me', member)).statusCode, 401);
  const newSession = await db.login({ name: 'member', password });
  assert.deepEqual((await send('auth/me', newSession)).json().roles, ['archivist']);
  await oauth(newSession);
  const external = await oauth();
  const externalMe = () => app.inject({ url: '/api/v1/auth/me', cookies: { team_session: external } });
  assert.deepEqual((await externalMe()).json().roles, ['archivist']);
  db.change(actor, 'role', { id: 'member', role: 'disabled' });
  assert.equal((await send('auth/me', newSession)).statusCode, 401);
  assert.equal((await externalMe()).statusCode, 401);
  assert.equal((await send('auth/logout', owner, 'POST')).statusCode, 200);
  assert.equal(db.who(owner), undefined);
  assert.equal((await send('auth/me', owner)).statusCode, 401);
});
