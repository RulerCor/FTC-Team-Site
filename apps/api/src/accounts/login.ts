import { randomPKCECodeVerifier } from 'openid-client';
import { z } from 'zod';
import {
  audit,
  authDoc,
  digest,
  found,
  idParam,
  Problem,
  requireThat,
  token,
  type Api,
  type Context,
  type Role,
} from '../core/shared.js';
import { recordDenial } from '../core/revocation.js';
import {
  access,
  addAccount,
  addIdentity,
  authenticated,
  cookieOpts,
  createSession,
  demoRoles,
  fresh,
  guardName,
  sessionName,
  setSession,
} from './session.js';
import type { Tx } from '../core/db.js';

const auth = { tags: ['登录'] };
// Both callback origins must be registered explicitly. Never construct a redirect from an arbitrary Host.
function callbackOrigin(ctx: Context, host: string | undefined, provider: string) {
  const { portalDatabase, alternateOrigin, apiOrigin } = ctx.config;
  return portalDatabase && provider === 'github' && alternateOrigin && new URL(alternateOrigin).host === host
    ? alternateOrigin
    : apiOrigin;
}
const providerParam = z.strictObject({ provider: z.string().min(1).max(40) });
const startBody = z.strictObject({
  bind: z.boolean().default(false),
  invitation: z.string().min(20).max(100).optional(),
});
interface FlowRow {
  verifier: string;
  nonce: string;
  invitation_digest: string | null;
  bind_session: string | null;
}
interface Invitation {
  id: string;
  label: string;
  roles: Role[];
  term_end: Date | null;
  recovery_user: string | null;
}

type Completion =
  { status: 'signed_in'; cookie: string } | { status: 'pending' | 'linked' | 'recovery_pending' };
async function complete(
  tx: Tx,
  ctx: Context,
  flow: FlowRow,
  issuer: string,
  subject: string,
  session?: string,
): Promise<Completion> {
  const identity = await tx.one<{ id: string; user_id: string; state: string; term_end: Date | null }>(
    `SELECT i.id,i.user_id,u.state,u.term_end FROM identities i JOIN users u ON u.id=i.user_id WHERE issuer=$1 AND subject=$2`,
    [issuer, subject],
  );
  if (flow.bind_session) {
    requireThat(
      session && flow.bind_session === digest(session),
      403,
      'BIND_SESSION_CHANGED',
      '当前会话已变更，请重新发起绑定',
    );
    const actor = await authenticated(tx, ctx, session);
    fresh(ctx, actor);
    requireThat(!identity, 409, 'IDENTITY_IN_USE', '这个身份已绑定，不能重复绑定');
    await addIdentity(tx, actor.id, issuer, subject);
    await audit(tx, ctx, actor.id, 'account.bind', actor.id);
    return { status: 'linked' };
  }
  if (flow.invitation_digest) {
    requireThat(!identity, 409, 'IDENTITY_IN_USE', '此身份已绑定，请使用原账号登录');
    const invite = await tx.one<Invitation>(
      `SELECT i.* FROM invitations i JOIN users u ON u.id=i.issuer_id
      WHERE i.digest=$1 AND NOT i.revoked AND i.claimed_at IS NULL AND i.expires_at>$2
      AND (i.term_end IS NULL OR i.term_end>$2) AND u.state='active' AND u.roles ? 'admin'
      AND (u.term_end IS NULL OR u.term_end>$2)`,
      [flow.invitation_digest, ctx.now()],
    );
    requireThat(invite, 410, 'INVITATION_INVALID', '邀请已过期、撤回或使用');
    if (invite.recovery_user) {
      await tx.query(
        'UPDATE invitations SET claimed_at=$1,recovery_issuer=$2,recovery_subject=$3 WHERE id=$4',
        [ctx.now(), issuer, subject, invite.id],
      );
      await audit(tx, ctx, null, 'account.recovery_requested', invite.id);
      return { status: 'recovery_pending' };
    }
    const id = await addAccount(tx, invite.label, invite.roles, invite.term_end, issuer, subject);
    await tx.query('UPDATE invitations SET claimed_at=$1,claimed_by=$2 WHERE id=$3', [
      ctx.now(),
      id,
      invite.id,
    ]);
    await audit(tx, ctx, id, 'account.join_requested', id);
    return { status: 'pending' };
  }
  requireThat(identity, 403, 'INVITATION_REQUIRED', '本站仅限邀请，请联系负责人');
  requireThat(
    identity.state === 'active',
    403,
    identity.state === 'pending' ? 'AWAITING_APPROVAL' : 'ACCOUNT_DISABLED',
    '账号尚未启用或已停用',
  );
  requireThat(
    !identity.term_end || identity.term_end > ctx.now(),
    403,
    'TERM_ENDED',
    '任期已结束，请联系负责人',
  );
  if (session) await tx.query('DELETE FROM sessions WHERE digest=$1', [digest(session)]);
  return { status: 'signed_in', cookie: await createSession(tx, ctx, identity.user_id, identity.id) };
}

export function authRoutes(api: Api, ctx: Context) {
  api.get('/auth/providers', { schema: { ...auth, summary: '可用的登录方式' } }, async () => ({
    providers: [...ctx.providers.values()].map(({ id, label }) => ({ id, label })),
    demo: ctx.config.mode === 'demo',
  }));
  if (ctx.config.mode === 'demo' || ctx.config.mode === 'test') {
    api.post(
      '/auth/demo',
      {
        schema: {
          hide: true,
          body: z.strictObject({
            as: z.enum(['owner', 'backup', 'publisher', 'editor', 'archivist', 'member']),
          }),
        },
      },
      async (req, reply) => {
        requireThat(
          ['127.0.0.1', '::1'].includes(req.ip) && req.body.as in demoRoles,
          403,
          'LOCAL_ONLY',
          '仅限本机演示',
        );
        const result = await ctx.db.write((tx) =>
          complete(
            tx,
            ctx,
            { verifier: '', nonce: '', invitation_digest: null, bind_session: null },
            'demo',
            req.body.as,
            req.cookies[sessionName],
          ),
        );
        if (result.status === 'signed_in') setSession(reply, ctx, result.cookie);
        return { status: result.status };
      },
    );
  }
  api.post(
    '/auth/:provider/start',
    {
      schema: { ...auth, summary: '发起授权、接受邀请或绑定身份', params: providerParam, body: startBody },
      config: { rateLimit: { max: 24, timeWindow: '1 minute' } },
    },
    async (req, reply) => {
      const provider = found(ctx.providers.get(req.params.provider), '登录方式不可用');
      const { bind, invitation } = req.body;
      requireThat(
        bind || !req.cookies[sessionName]?.startsWith('portal:'),
        409,
        'ALREADY_SIGNED_IN',
        '已登录门户，请在「我的身份」绑定，或先退出登录',
      );
      requireThat(!(bind && invitation), 400, 'BAD_FLOW', '不能同时接受邀请和绑定账号');
      const guard = token(),
        state = token(),
        nonce = token(),
        verifier = randomPKCECodeVerifier();
      const redirect =
        callbackOrigin(ctx, req.headers.host, provider.id) + `/api/v1/auth/${provider.id}/callback`;
      const url = await provider.authorize({ redirect, state, nonce, verifier }).catch(() => {
        throw new Problem(503, 'PROVIDER_OFFLINE', '身份服务暂时不可用，请改用其他登录方式');
      });
      await ctx.db.write(async (tx) => {
        const session = req.cookies[sessionName];
        if (bind) fresh(ctx, await authenticated(tx, ctx, session));
        await tx.query('DELETE FROM login_flows WHERE expires_at<=$1', [ctx.now()]);
        await tx.query(
          `INSERT INTO login_flows(digest,provider,verifier,nonce,guard_digest,invitation_digest,bind_session,expires_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            digest(state),
            provider.id,
            verifier,
            nonce,
            digest(guard),
            invitation ? digest(invitation) : null,
            bind ? digest(session!) : null,
            new Date(ctx.now().getTime() + 600000),
          ],
        );
      });
      reply.setCookie(guardName, guard, { ...cookieOpts(ctx), maxAge: 600 });
      return { url };
    },
  );
  api.get(
    '/auth/:provider/callback',
    {
      schema: {
        ...auth,
        summary: 'OAuth / OIDC 登录回调',
        params: providerParam,
        querystring: z.looseObject({
          state: z.string().min(1).max(128),
          error: z.string().optional(),
          code: z.string().max(8192).optional(),
        }),
      },
    },
    async (req, reply) => {
      const provider = found(ctx.providers.get(req.params.provider));
      const origin = callbackOrigin(ctx, req.headers.host, provider.id);
      const destination = ctx.config.portalDatabase ? origin + '/work' : ctx.config.webOrigin;
      reply.header('Referrer-Policy', 'no-referrer');
      try {
        const { state, code, error } = req.query;
        const guard = req.cookies[guardName];
        requireThat(guard, 400, 'FLOW_EXPIRED', '登录已过期，请重试');
        const flow = await ctx.db.write((tx) =>
          tx.one<FlowRow>(
            `DELETE FROM login_flows WHERE digest=$1 AND guard_digest=$2 AND provider=$3 AND expires_at>$4 RETURNING *`,
            [digest(state), digest(guard), provider.id, ctx.now()],
          ),
        );
        reply.clearCookie(guardName, cookieOpts(ctx));
        requireThat(flow, 400, 'FLOW_EXPIRED', '登录已使用或过期');
        requireThat(!error && code, 400, 'LOGIN_CANCELLED', '登录已取消或授权失败');
        const redirect = origin + `/api/v1/auth/${provider.id}/callback`;
        const callback = new URL(redirect);
        callback.search = new URL(req.url, ctx.config.apiOrigin).search;
        const subject = await provider.subject({ ...flow, state, redirect }, callback).catch(() => {
          throw new Problem(401, 'PROVIDER_FAILED', '未能核验身份，请重新登录');
        });
        const result = await ctx.db.write((tx) =>
          complete(tx, ctx, flow, provider.issuer, subject, req.cookies[sessionName]),
        );
        if (result.status === 'signed_in') setSession(reply, ctx, result.cookie);
        if (destination) return reply.redirect(destination + '/auth/complete?status=' + result.status, 303);
        return { status: result.status };
      } catch (err) {
        if (!ctx.config.portalDatabase || !(err instanceof Problem)) throw err;
        return reply.redirect(destination + '/auth/complete?error=' + encodeURIComponent(err.code), 303);
      }
    },
  );
  api.get(
    '/auth/me',
    { schema: { ...auth, summary: '当前账号、任期、角色和绑定方式', security: authDoc } },
    (req) =>
      access(ctx, req, ['member'], async (tx, a) => ({
        id: a.id,
        label: a.label,
        roles: a.roles,
        termEnd: a.term_end,
        identities: await tx.query(
          'SELECT id,issuer,created_at FROM identities WHERE user_id=$1 ORDER BY created_at',
          [a.id],
        ),
      })),
  );
  api.delete(
    '/auth/identities/:id',
    { schema: { ...auth, summary: '解除一个登录身份', security: authDoc, params: idParam } },
    (req) =>
      access(ctx, req, ['member'], async (tx, a) => {
        fresh(ctx, a);
        const rows = await tx.query<{ id: string }>('SELECT id FROM identities WHERE user_id=$1', [a.id]);
        found(rows.find((i) => i.id === req.params.id));
        requireThat(
          !(await tx.one("SELECT 1 FROM identities WHERE id=$1 AND issuer='urn:ftc:portal'", [
            req.params.id,
          ])),
          403,
          'PORTAL_IDENTITY',
          '请在网站管理中处理门户账号',
        );
        requireThat(rows.length > 1, 409, 'LAST_IDENTITY', '至少保留一种登录方式');
        requireThat(req.params.id !== a.identity_id, 409, 'REAUTH_ALTERNATIVE', '请先用保留的身份重新登录');
        await tx.query('DELETE FROM identities WHERE id=$1', [req.params.id]);
        await recordDenial(ctx, tx, a.id, 'identity', req.params.id);
        await audit(tx, ctx, a.id, 'account.unlink', a.id);
        return { unlinked: true };
      }),
  );
  api.post('/auth/logout', { schema: { ...auth, summary: '退出当前会话' } }, async (req, reply) => {
    await ctx.db.write((tx) =>
      tx.query('DELETE FROM sessions WHERE digest=$1', [digest(req.cookies[sessionName] ?? '')]),
    );
    reply.clearCookie(sessionName, cookieOpts(ctx));
    return { signedOut: true };
  });
}
