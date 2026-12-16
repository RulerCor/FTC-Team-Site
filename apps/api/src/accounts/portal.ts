import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import type { FastifyInstance } from 'fastify';
import { addAccount, sessionName } from './session.js';
import { digest, audit, type Context, type Role } from '../core/shared.js';
import { recordDenial } from '../core/revocation.js';

const issuer = 'urn:ftc:portal';
const mapping: Record<string, Role[]> = {
  admin: ['admin', 'publisher', 'archivist'],
  editor: ['editor'],
  archivist: ['archivist'],
  publisher: ['publisher'],
  member: ['member'],
};
const cookie = '__Host-portal';
type Login = { name: string; role: string; expiry: number };
type Linked = { id: string; identity: string; roles: Role[]; state: string };
export function attachPortal(app: FastifyInstance, ctx: Context, path: string) {
  if (!existsSync(path)) throw Error('未找到公众门户数据库');
  const db = new DatabaseSync(path);
  db.exec('PRAGMA busy_timeout=3000');
  app.addHook('onClose', async () => db.close());
  const read = db.prepare(
    'SELECT u.name,u.role,s.expiry FROM users u JOIN sessions s ON s.name=u.name WHERE s.digest=? AND s.expiry>?',
  );
  const remove = db.prepare('DELETE FROM sessions WHERE digest=?');
  const removeAll = db.prepare('DELETE FROM sessions WHERE name=?');
  const allRoles = db.prepare('SELECT name,role FROM users');
  const link =
    'SELECT u.id,u.roles,u.state,i.id AS identity FROM users u JOIN identities i ON u.id=i.user_id WHERE i.issuer=$1 AND i.subject=$2';
  const matches = (row: Linked | undefined, roles: Role[] | undefined) =>
    roles ? row?.state === 'active' && row.roles.join() === roles.join() : row?.state === 'disabled';
  async function synchronize(name: string, role: string, login?: { digest: string; expiry: number }) {
    const roles = mapping[role];
    const state = roles ? 'active' : 'disabled';
    const cached = await ctx.db.read(async (tx) => {
      const row = await tx.one<Linked>(link, [issuer, name]);
      if (!matches(row, roles)) return false;
      return (
        !login ||
        !!(await tx.one(
          'SELECT 1 FROM sessions WHERE digest=$1 AND user_id=$2 AND identity_id=$3 AND expires_at>$4',
          [login.digest, row!.id, row!.identity, ctx.now()],
        ))
      );
    });
    if (cached) return;
    await ctx.db.write(async (tx) => {
      let row = await tx.one<Linked>(link, [issuer, name]);
      if (!row) {
        if (!roles || !login) return;
        const id = await addAccount(tx, name, roles, null, issuer, name, true);
        row = await tx.required<Linked>(link, [issuer, name]);
        await audit(tx, ctx, id, 'portal.join', id);
      }
      if (!matches(row, roles)) {
        await recordDenial(ctx, tx, row.id, 'account', row.id);
        await tx.query('UPDATE users SET roles=$1,state=$2,version=version+1 WHERE id=$3', [
          JSON.stringify(roles ?? ['member']),
          state,
          row.id,
        ]);
        await tx.query('DELETE FROM sessions WHERE user_id=$1', [row.id]);
        await tx.query('UPDATE invitations SET revoked=true WHERE issuer_id=$1 AND confirmed_at IS NULL', [
          row.id,
        ]);
        await audit(tx, ctx, row.id, 'portal.roles', row.id, { role });
      }
      if (login && roles) {
        await tx.query('DELETE FROM sessions WHERE expires_at<=$1', [ctx.now()]);
        const added = await tx.one(
          'INSERT INTO sessions(digest,user_id,identity_id,created_at,expires_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING user_id',
          [login.digest, row.id, row.identity, new Date(login.expiry - 86400000), new Date(login.expiry)],
        );
        if (added) await audit(tx, ctx, row.id, 'portal.login', row.id);
      }
    });
  }
  const syncAll = async () => {
    const identities = await ctx.db.read((tx) =>
      tx.query<Linked & { subject: string }>(
        'SELECT i.subject,i.id AS identity,u.id,u.state,u.roles FROM identities i JOIN users u ON u.id=i.user_id WHERE i.issuer=$1',
        [issuer],
      ),
    );
    const roles = new Map(allRoles.all().map((u) => [String(u.name), String(u.role)]));
    for (const i of identities) {
      const role = roles.get(i.subject) ?? 'disabled';
      if (!matches(i, mapping[role])) await synchronize(i.subject, role);
    }
  };
  app.addHook('onRequest', async (req, reply) => {
    if (!req.url.startsWith('/api/v1/')) return;
    const local = req.cookies[cookie];
    // Synthetic cookies exist only on this request. Never accept them from a client.
    if (req.cookies[sessionName]?.startsWith('portal:')) delete req.cookies[sessionName];
    const login = local ? (read.get(digest(local), ctx.now().getTime()) as Login | undefined) : undefined;
    if (login && mapping[login.role]) {
      const key = 'portal:' + local;
      await synchronize(login.name, login.role, { digest: digest(key), expiry: login.expiry });
      req.cookies[sessionName] = key;
    }
    if (
      (req.cookies[sessionName] &&
        (!login || !mapping[login.role] || req.url.startsWith('/api/v1/admin/'))) ||
      req.url.split('?')[0]?.endsWith('/callback')
    )
      await syncAll();
    if (local && req.method === 'POST' && req.url.split('?')[0] === '/api/v1/auth/logout') {
      remove.run(digest(local));
      reply.clearCookie(cookie, { path: '/', secure: true, httpOnly: true, sameSite: 'strict' });
    }
  });
  app.addHook('onResponse', async (req, reply) => {
    if (reply.statusCode >= 300 || req.method !== 'DELETE') return;
    const m = /^\/api\/v1\/admin\/accounts\/([a-f0-9-]+)\/sessions$/.exec(req.url);
    if (!m) return;
    const user = await ctx.db.read((tx) =>
      tx.one<{ subject: string }>('SELECT subject FROM identities WHERE user_id=$1 AND issuer=$2', [
        m[1],
        issuer,
      ]),
    );
    if (user) removeAll.run(user.subject);
  });
}
