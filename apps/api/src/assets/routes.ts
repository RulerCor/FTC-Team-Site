import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { access, actorFor, sessionName } from '../accounts/session.js';
import { catalog, isReferencedImage } from '../catalog/snapshot.js';
import type { Row, Tx } from '../core/db.js';
import {
  audit,
  authDoc,
  digest,
  expectVersion,
  found,
  idParam,
  iso,
  may,
  pagination,
  permit,
  reason,
  requireThat,
  search,
  uuid,
  version,
  type Api,
  type Context,
} from '../core/shared.js';
import { recordDenial } from '../core/revocation.js';
import { enabled, references, type Draft } from '../editor/model.js';
import { bytes, disposition, prepareAsset, writeObjects } from './store.js';

const staff = { tags: ['文件与许可'], security: authDoc };
const meta =
  'id,filename,mime,size_bytes,sha256,media_type,alt,credit,season_id,status,scopes,expires_at,created_at,version';
const scope = z.enum(['site', 'page', 'post', 'season', 'resource', 'profile', 'file-public', 'file-team']);
const short = z.string().trim().max(300);
const imgParam = z.strictObject({ id: uuid, variant: z.enum(['thumb', 'web']) });
const moderation = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('approve'),
    expectedVersion: version,
    scopes: z.array(scope).min(1).max(8),
    evidence: reason,
    expiresAt: iso,
    alt: short.default(''),
    credit: reason,
    reviewed: z.literal(true),
    people: z.enum(['none', 'authorized']).optional(),
  }),
  z.strictObject({ action: z.literal('revoke'), expectedVersion: version, reason }),
]);
export async function usages(tx: Tx, id: string, includeProfiles = true) {
  const rows = await tx.query<{
    id: string;
    path: string | null;
    rev: number;
    data: Draft;
    live: boolean;
  }>(`SELECT d.id,d.path,r.rev,r.payload data,
    (d.online AND r.rev=d.released) live FROM documents d JOIN revisions r ON r.doc_id=d.id AND (r.rev=d.draft OR r.rev=d.released)`);
  return rows
    .filter((row) => includeProfiles || row.data.kind !== 'profile')
    .flatMap((row) =>
      references(row.data, true)
        .assets.filter((use) => use.id === id)
        .map((use) => ({
          documentId: row.id,
          path: row.path,
          title: row.data.title,
          revision: row.rev,
          live: !!row.live,
          field: use.path,
        })),
    );
}
export function assetRoutes(api: Api, ctx: Context) {
  api.post(
    '/editor/assets',
    {
      schema: {
        ...staff,
        summary: '上传一份私有候审文件',
        consumes: ['multipart/form-data'],
        description: 'multipart/form-data 的 file 字段，图片 10 MiB，资料 32 MiB。图片自动生成无元数据预览。',
        querystring: z.strictObject({ alt: short.optional(), seasonId: uuid.optional() }),
      },
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
    },
    async (req) => {
      await ctx.db.read(async (tx) => {
        const a = await actorFor(tx, ctx, req.cookies[sessionName]);
        requireThat(a, 401, 'LOGIN_REQUIRED', '请先登录');
        permit(a, 'editor');
      });
      const file = await req.file();
      requireThat(file && file.fieldname === 'file', 400, 'MISSING_FILE', '请使用 file 字段上传文件');
      const data = await file.toBuffer();
      const prepared = await prepareAsset(file.filename, data);
      requireThat(
        prepared.mediaType !== 'file' || ctx.config.features.resources,
        404,
        'MODULE_DISABLED',
        '资料模块未启用',
      );
      requireThat(
        !req.query.seasonId || ctx.config.features.seasons,
        404,
        'MODULE_DISABLED',
        '赛季模块未启用',
      );
      return access(ctx, req, ['editor'], async (tx, a) => {
        const id = randomUUID();
        const { alt, seasonId } = req.query;
        if (seasonId)
          requireThat(
            await tx.one("SELECT 1 FROM documents WHERE id=$1 AND kind='season'", [seasonId]),
            422,
            'BAD_SEASON',
            '赛季无效',
          );
        const row = await tx.required(
          `INSERT INTO assets(id,filename,mime,size_bytes,sha256,media_type,alt,season_id,created_at,created_by)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING ${meta}`,
          [
            id,
            prepared.filename,
            prepared.mime,
            data.length,
            digest(data),
            prepared.mediaType,
            alt || '',
            seasonId ?? null,
            ctx.now(),
            a.id,
          ],
        );
        await writeObjects(tx, id, prepared.objects);
        await audit(tx, ctx, a.id, 'media.uploaded', id);
        return row;
      });
    },
  );
  api.get(
    '/editor/assets',
    {
      schema: {
        ...staff,
        summary: '查找已有素材、待核文件或过期项',
        querystring: z.strictObject({
          ...pagination,
          q: search,
          type: z.enum(['image', 'file']).optional(),
          seasonId: uuid.optional(),
          status: z.enum(['pending', 'revoked', 'approved', 'expired']).optional(),
        }),
      },
    },
    (req) =>
      access(ctx, req, ['editor'], async (tx) => {
        const { q, type, status, seasonId, page, limit } = req.query;
        const where = `WHERE ($1::text IS NULL OR position(lower($1) in lower(filename||' '||alt))>0)
        AND ($2::text IS NULL OR media_type=$2) AND ($3::text IS NULL OR $3=(CASE WHEN status='approved' AND expires_at<=$4 THEN 'expired' ELSE status END))
        AND ($5::uuid IS NULL OR season_id=$5)`;
        const args = [q ?? null, type ?? null, status ?? null, ctx.now(), seasonId ?? null];
        const { total } = await tx.required<{ total: number }>(
          `SELECT count(*)::int AS total FROM assets ${where}`,
          args,
        );
        return {
          items: await tx.query(
            `SELECT ${meta} FROM assets ${where} ORDER BY created_at DESC,id LIMIT $6 OFFSET $7`,
            [...args, limit, (page - 1) * limit],
          ),
          page,
          limit,
          total,
        };
      }),
  );
  api.get(
    '/editor/assets/:id/usage',
    { schema: { ...staff, summary: '查询跨文章、封面与区块引用', params: idParam } },
    (req) =>
      access(ctx, req, ['editor', 'admin'], async (tx, a) => ({
        items: await usages(tx, req.params.id, may(a, 'publisher') || may(a, 'archivist')),
      })),
  );
  api.get(
    '/editor/assets/:id',
    { schema: { ...staff, summary: '素材详情；仅总编可读核准记录和凭证编号', params: idParam } },
    (req) =>
      access(ctx, req, ['editor', 'admin'], async (tx, a) => {
        const asset = found(await tx.one<Row>(`SELECT ${meta} FROM assets WHERE id=$1`, [req.params.id]));
        const reviews = may(a, 'publisher')
          ? await tx.query(
              `SELECT version,actor_id,occurred_at,scopes,evidence,expires_at,people_status FROM asset_reviews
        WHERE asset_id=$1 ORDER BY version DESC`,
              [req.params.id],
            )
          : undefined;
        return { ...asset, reviews };
      }),
  );
  api.get(
    '/editor/assets/:id/preview/:variant',
    { schema: { ...staff, summary: '获邀编辑预览未发布图片', params: imgParam } },
    async (req, reply) => {
      const data = await access(ctx, req, ['editor', 'archivist'], async (tx, a) => {
        const current = found(
          await tx.one<{ scopes: string[]; status: string; expires_at: Date | null }>(
            "SELECT scopes,status,expires_at FROM assets WHERE id=$1 AND media_type='image' AND status<>'revoked'",
            [req.params.id],
          ),
        );
        if (!may(a, 'editor'))
          requireThat(
            current.scopes.includes('profile') &&
              current.status === 'approved' &&
              current.expires_at &&
              current.expires_at > ctx.now(),
            403,
            'FORBIDDEN',
            '档案员仅可查看已获准使用的简介图片',
          );
        if (current.scopes.length === 1 && current.scopes[0] === 'profile')
          permit(a, 'publisher', 'archivist');
        return bytes(tx, req.params.id, req.params.variant);
      });
      return reply.type('image/webp').send(data);
    },
  );
  api.get(
    '/editor/assets/:id/review-file',
    { schema: { ...staff, summary: '总编下载待审核资料（不公开原始照片）', params: idParam } },
    async (req, reply) => {
      const file = await access(ctx, req, ['publisher'], async (tx) => {
        const row = found(
          await tx.one<{ filename: string }>(
            `SELECT filename FROM assets WHERE id=$1 AND media_type='file' AND status<>'revoked'`,
            [req.params.id],
          ),
        );
        return { filename: row.filename, data: await bytes(tx, req.params.id, 'source') };
      });
      return reply
        .type('application/octet-stream')
        .header('content-disposition', disposition(file.filename))
        .send(file.data);
    },
  );
  api.put(
    '/editor/assets/:id/permission',
    { schema: { ...staff, summary: '确认许可范围、核实期限或全站停用', params: idParam, body: moderation } },
    (req) =>
      access(ctx, req, ['publisher', 'admin'], async (tx, a) => {
        const id = req.params.id,
          b = req.body;
        const old = found(
          await tx.one<{ status: string; media_type: string; version: number }>(
            'SELECT * FROM assets WHERE id=$1',
            [id],
          ),
        );
        expectVersion(old.version, b.expectedVersion);
        if (b.action === 'approve') {
          permit(a, 'publisher');
          requireThat(old.status !== 'revoked', 409, 'REVOKED', '该文件已撤销，重新授权请上传新版本');
          requireThat(
            !(await tx.one('SELECT 1 FROM site_control WHERE frozen')),
            409,
            'FROZEN',
            '已暂停对外发布',
          );
          requireThat(new Date(b.expiresAt) > ctx.now(), 422, 'EXPIRED', '授权已过期');
          requireThat(
            b.scopes.every((s) =>
              enabled(s === 'file-team' || s === 'file-public' ? 'resource' : s, ctx.config),
            ),
            422,
            'MODULE_DISABLED',
            '授权用途对应的模块未启用',
          );
          requireThat(
            b.scopes.every((s) => s.startsWith('file-') === (old.media_type === 'file')),
            422,
            'BAD_SCOPE',
            '授权范围与文件类型不符',
          );
          requireThat(
            old.media_type !== 'image' || b.people,
            422,
            'PEOPLE_STATUS',
            '图片须明确确认无人像或已取得相应用途的授权',
          );
          await tx.query(
            `UPDATE assets SET status='approved',scopes=$2,alt=coalesce(NULLIF($3,''),alt),credit=$4,expires_at=$5,
          approved_by=$6,evidence=$7,people_status=$8,version=version+1 WHERE id=$1`,
            [
              id,
              JSON.stringify([...new Set(b.scopes)]),
              b.alt,
              b.credit,
              b.expiresAt,
              a.id,
              b.evidence,
              b.people ?? 'unknown',
            ],
          );
          await tx.query(
            `INSERT INTO asset_reviews(asset_id,version,actor_id,occurred_at,scopes,evidence,expires_at,people_status)
          SELECT id,version,approved_by,$2,scopes,evidence,expires_at,people_status FROM assets WHERE id=$1`,
            [id, ctx.now()],
          );
          if (old.status === 'approved') await recordDenial(ctx, tx, a.id, 'asset', id);
          await audit(tx, ctx, a.id, 'media.approved', id, { scopes: b.scopes, expiresAt: b.expiresAt });
        } else {
          await tx.query("UPDATE assets SET status='revoked',version=version+1 WHERE id=$1", [id]);
          await recordDenial(ctx, tx, a.id, 'asset', id);
          await audit(tx, ctx, a.id, 'emergency.asset_revoked', id, { reason: b.reason });
        }
        return {
          ...(await tx.required(`SELECT ${meta} FROM assets WHERE id=$1`, [id])),
          affected: await usages(tx, id),
        };
      }),
  );
  api.delete(
    '/editor/assets/:id',
    { schema: { ...staff, summary: '清理无引用的非公开文件', params: idParam } },
    (req) =>
      access(ctx, req, ['publisher'], async (tx, a) => {
        requireThat(!(await usages(tx, req.params.id)).length, 409, 'ASSET_IN_USE', '请先处理文件引用');
        found(
          await tx.one("DELETE FROM assets WHERE id=$1 AND status<>'approved' RETURNING id", [req.params.id]),
          '文件不存在或尚未停用',
        );
        await recordDenial(ctx, tx, a.id, 'erase-asset', req.params.id);
        await audit(tx, ctx, a.id, 'media.removed', req.params.id);
        return { removed: true };
      }),
  );
  api.get(
    '/media/:id/:variant',
    { schema: { tags: ['公开内容'], summary: '读取仍获准且被线上内容引用的派生图', params: imgParam } },
    async (req, reply) => {
      const data = await ctx.db.read(async (tx) => {
        const c = await catalog(
          tx,
          ctx,
          (await actorFor(tx, ctx, req.cookies[sessionName])) ? 'team' : 'public',
        );
        requireThat(isReferencedImage(c, req.params.id), 404, 'NOT_FOUND', '图片不存在或未公开');
        return bytes(tx, req.params.id, req.params.variant);
      });
      return reply.type('image/webp').send(data);
    },
  );
  if (ctx.config.features.resources)
    api.get(
      '/resources/:id/download',
      { schema: { tags: ['资料分享'], summary: '按当前版本、权限和有效期下载或前往外链', params: idParam } },
      async (req, reply) => {
        const file = await ctx.db.read(async (tx) => {
          const c = await catalog(
            tx,
            ctx,
            (await actorFor(tx, ctx, req.cookies[sessionName])) ? 'team' : 'public',
          );
          const d = found(c.entries.get(req.params.id)).data;
          requireThat(d.kind === 'resource' && d.source, 404, 'NOT_FOUND', '资料不可用');
          if (d.source.type === 'external') return { redirect: d.source.url };
          const asset = found(c.assets.get(d.source.assetId));
          return { asset, data: await bytes(tx, asset.id, 'source') };
        });
        if (file.redirect) return reply.redirect(file.redirect, 302);
        return reply
          .type('application/octet-stream')
          .header('Content-Disposition', disposition(file.asset!.filename))
          .send(file.data);
      },
    );
}
