import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { access, fresh } from '../accounts/session.js';
import type { Tx } from '../core/db.js';
import {
  audit,
  authDoc,
  expectVersion,
  found,
  idParam,
  iso,
  paginate,
  pagination,
  reason,
  requireThat,
  search,
  uuid,
  version,
  type Actor,
  type Api,
  type Context,
} from '../core/shared.js';
import { recordDenial } from '../core/revocation.js';
import { profileDraft } from '../editor/model.js';
import { create, document, latest } from '../editor/workflow.js';
import { eraseMember, unlistProfile } from './privacy.js';

const short = z.string().trim().min(1).max(100);
const note = z.string().trim().max(1200).default('');
const standing = z.enum(['active', 'leave', 'alumni']);
const record = z
  .strictObject({
    code: z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9_-]{1,48}$/)
      .toUpperCase(),
    name: short,
    standing: standing.default('active'),
    group: short.optional(),
    role: short.optional(),
    joined: z.iso.date().optional(),
    departed: z.iso.date().optional(),
    skills: z.array(short).max(30).default([]),
    assignments: z
      .array(z.strictObject({ seasonId: uuid, group: short, role: short, contribution: note }))
      .max(60)
      .default([]),
    milestones: z
      .array(z.strictObject({ date: z.iso.date(), title: short, note }))
      .max(100)
      .default([]),
    notes: note,
  })
  .refine((r) => !r.joined || !r.departed || r.joined <= r.departed, '离开日期不能早于加入日期');
export type MemberRecord = z.infer<typeof record>;
interface Person {
  id: string;
  code: string;
  record: MemberRecord;
  archived: boolean;
  version: number;
  updated_at: Date;
}
const staff = { tags: ['成员档案'], security: authDoc };
async function person(tx: Tx, id: string) {
  return found(await tx.one<Person>('SELECT * FROM people WHERE id=$1', [id]), '未找到档案');
}
async function validate(tx: Tx, data: MemberRecord) {
  for (const s of new Set(data.assignments.map((r) => r.seasonId)))
    requireThat(
      await tx.one("SELECT 1 FROM documents WHERE id=$1 AND kind='season'", [s]),
      422,
      'BAD_SEASON',
      '履历关联的赛季不存在',
      { seasonId: s },
    );
}
async function add(tx: Tx, ctx: Context, actor: Actor, data: MemberRecord) {
  await validate(tx, data);
  const id = randomUUID();
  const p = await tx.required<Person>(
    'INSERT INTO people(id,code,record,updated_at) VALUES($1,$2,$3,$4) RETURNING *',
    [id, data.code, JSON.stringify(data), ctx.now()],
  );
  await audit(tx, ctx, actor.id, 'archive.created', id);
  return p;
}
export function archiveRoutes(api: Api, ctx: Context) {
  if (!ctx.config.features.members) return;
  api.get(
    '/archive/members',
    {
      schema: {
        ...staff,
        summary: '按姓名、编号、组别、成员状态或赛季检索',
        querystring: z.strictObject({
          ...pagination,
          q: search,
          seasonId: uuid.optional(),
          skill: short.optional(),
          group: short.optional(),
          standing: standing.optional(),
          archived: z.enum(['yes', 'no', 'all']).default('no'),
        }),
      },
    },
    (req) =>
      access(ctx, req, ['archivist'], async (tx) => {
        const q = req.query;
        const all = await tx.query<Person & { profile_id: string | null }>(
          'SELECT p.*,d.id profile_id FROM people p LEFT JOIN documents d ON d.person_id=p.id ORDER BY p.code',
        );
        const rows = all.filter(({ record: r, archived }) => {
          if (q.archived !== 'all' && (q.archived === 'yes') !== archived) return false;
          if (q.standing && r.standing !== q.standing) return false;
          if (q.skill && !r.skills.includes(q.skill)) return false;
          if (
            q.seasonId &&
            !r.assignments.some((s) => s.seasonId === q.seasonId && (!q.group || s.group === q.group))
          )
            return false;
          if (
            q.group &&
            !q.seasonId &&
            q.group !== r.group &&
            !r.assignments.some((s) => s.group === q.group)
          )
            return false;
          return (
            !q.q ||
            [r.name, r.code, r.group, r.role, ...r.skills].join(' ').toLowerCase().includes(q.q.toLowerCase())
          );
        });
        return paginate(
          rows.map(({ id, version, record: r, profile_id, archived }) => ({
            id,
            version,
            code: r.code,
            name: r.name,
            group: r.group,
            role: r.role,
            standing: r.standing,
            profileId: profile_id,
            archived,
          })),
          q,
        );
      }),
  );
  api.post(
    '/archive/members',
    { schema: { ...staff, summary: '建档（不产生登录账号或公开资料）', body: record } },
    (req) => access(ctx, req, ['archivist'], (tx, a) => add(tx, ctx, a, req.body)),
  );
  api.post(
    '/archive/import',
    {
      schema: {
        ...staff,
        summary: '批量建档，默认预检；重复编号整批不写',
        body: z.strictObject({
          records: z.array(record).min(1).max(300),
          dryRun: z.boolean().default(true),
        }),
      },
    },
    (req) =>
      access(ctx, req, ['archivist'], async (tx, a) => {
        const codes = new Set<string>(),
          conflicts: string[] = [];
        for (const row of req.body.records) {
          if (codes.has(row.code) || (await tx.one('SELECT 1 FROM people WHERE code=$1', [row.code])))
            conflicts.push(row.code);
          codes.add(row.code);
          await validate(tx, row);
        }
        requireThat(!conflicts.length, 409, 'DUPLICATE_MEMBER', '重复的内部编号，未导入任何记录', {
          codes: conflicts,
        });
        if (!req.body.dryRun) for (const row of req.body.records) await add(tx, ctx, a, row);
        return { verified: codes.size, created: req.body.dryRun ? 0 : codes.size };
      }),
  );
  api.post(
    '/archive/export',
    {
      schema: {
        ...staff,
        summary: '单独导出内部档案（记录审计，不进入官网迁移包）',
        body: z.strictObject({ reason }),
      },
    },
    (req) =>
      access(ctx, req, ['archivist'], async (tx, a) => {
        fresh(ctx, a);
        const records = await tx.query('SELECT id,record,archived,updated_at FROM people ORDER BY code');
        await audit(tx, ctx, a.id, 'archive.exported', 'people', {
          count: records.length,
          reason: req.body.reason,
        });
        return { at: ctx.now(), records };
      }),
  );
  api.get(
    '/archive/members/:id',
    { schema: { ...staff, summary: '内部履历与单独的公开版本授权情况', params: idParam } },
    (req) =>
      access(ctx, req, ['archivist'], async (tx) => {
        const row = await person(tx, req.params.id);
        const profile = await tx.one<{ id: string }>('SELECT id FROM documents WHERE person_id=$1', [row.id]);
        if (!profile) return { ...row, profile: null };
        const d = await document(tx, profile.id);
        const grants = await tx.query(
          'SELECT rev,evidence,expires_at,approved_by,revoked FROM profile_grants WHERE doc_id=$1 ORDER BY rev DESC',
          [d.id],
        );
        return {
          ...row,
          profile: {
            id: d.id,
            draft: d.draft,
            version: d.version,
            data: await latest(tx, d),
            released: d.released,
            grants,
          },
        };
      }),
  );
  api.put(
    '/archive/members/:id',
    {
      schema: {
        ...staff,
        summary: '更新档案；不改变已授权的公开简介',
        params: idParam,
        body: z.strictObject({ expectedVersion: version, record }),
      },
    },
    (req) =>
      access(ctx, req, ['archivist'], async (tx, a) => {
        const p = await person(tx, req.params.id),
          r = req.body.record;
        expectVersion(p.version, req.body.expectedVersion);
        await validate(tx, r);
        await audit(tx, ctx, a.id, 'archive.updated', p.id);
        return tx.required(
          'UPDATE people SET code=$2,record=$3,version=version+1,updated_at=$4 WHERE id=$1 RETURNING *',
          [p.id, r.code, JSON.stringify(r), ctx.now()],
        );
      }),
  );
  api.put(
    '/archive/members/:id/archive',
    {
      schema: {
        ...staff,
        summary: '封存时同步撤回公开资料，解封不重新公开',
        params: idParam,
        body: z.strictObject({ expectedVersion: version, archived: z.boolean(), reason }),
      },
    },
    (req) =>
      access(ctx, req, ['archivist'], async (tx, a) => {
        const p = await person(tx, req.params.id);
        expectVersion(p.version, req.body.expectedVersion);
        if (req.body.archived) {
          await unlistProfile(tx, p.id, ctx.now());
          await recordDenial(ctx, tx, a.id, 'person', p.id);
        }
        await audit(tx, ctx, a.id, 'archive.archived', p.id, {
          archived: req.body.archived,
          reason: req.body.reason,
        });
        return tx.required(
          'UPDATE people SET archived=$2,version=version+1,updated_at=$3 WHERE id=$1 RETURNING id,version,archived',
          [p.id, req.body.archived, ctx.now()],
        );
      }),
  );
  api.delete(
    '/archive/members/:id',
    {
      schema: {
        ...staff,
        summary: '清除已封存档案及关联简介、历史和授权，不能撤销',
        params: idParam,
        body: z.strictObject({ expectedVersion: version, confirmCode: short, reason }),
      },
    },
    (req) =>
      access(ctx, req, ['archivist'], async (tx, a) => {
        fresh(ctx, a);
        const p = await person(tx, req.params.id);
        expectVersion(p.version, req.body.expectedVersion);
        requireThat(
          p.archived && req.body.confirmCode === p.code,
          409,
          'ERASURE_CONFIRMATION',
          '请先封存档案并复核编号',
        );
        await eraseMember(tx, p.id);
        await recordDenial(ctx, tx, a.id, 'erase-member', p.id);
        await audit(tx, ctx, a.id, 'archive.erased', p.id, { reason: req.body.reason });
        return { removed: true };
      }),
  );
  api.post(
    '/archive/members/:id/profile',
    {
      schema: {
        ...staff,
        summary: '为档案单独起草公开简介，不复制私有字段',
        params: idParam,
        body: profileDraft,
      },
    },
    (req) =>
      access(ctx, req, ['archivist'], async (tx, a) => {
        const p = await person(tx, req.params.id);
        requireThat(!p.archived, 409, 'ARCHIVED', '已封存档案不能创建公开资料');
        return create(tx, ctx, a, req.body, p.id);
      }),
  );
  api.put(
    '/archive/members/:id/consent',
    {
      schema: {
        ...staff,
        summary: '核准指定草稿的公开范围或撤销该成员全部公开授权',
        params: idParam,
        body: z.discriminatedUnion('action', [
          z.strictObject({ action: z.literal('grant'), revision: version, evidence: short, expiresAt: iso }),
          z.strictObject({ action: z.literal('revoke'), reason }),
        ]),
      },
    },
    (req) =>
      access(ctx, req, ['archivist'], async (tx, a) => {
        const body = req.body,
          p = await person(tx, req.params.id);
        const d = found(
          await tx.one<{ id: string; draft: number | null }>(
            'SELECT id,draft FROM documents WHERE person_id=$1',
            [p.id],
          ),
        );
        if (body.action === 'grant') {
          requireThat(
            !p.archived && d.draft === body.revision && new Date(body.expiresAt) > ctx.now(),
            422,
            'BAD_CONSENT',
            '须核准当前工作稿且授权有效',
          );
          await tx.query(
            `INSERT INTO profile_grants(doc_id,rev,evidence,expires_at,approved_by) VALUES($1,$2,$3,$4,$5)
        ON CONFLICT(doc_id,rev) DO UPDATE SET evidence=EXCLUDED.evidence,expires_at=EXCLUDED.expires_at,approved_by=EXCLUDED.approved_by,revoked=false`,
            [d.id, body.revision, body.evidence, body.expiresAt, a.id],
          );
          await audit(tx, ctx, a.id, 'archive.consent_granted', p.id, { revision: body.revision });
        } else {
          await unlistProfile(tx, p.id, ctx.now());
          await recordDenial(ctx, tx, a.id, 'profile', p.id);
          await audit(tx, ctx, a.id, 'archive.consent_revoked', p.id, { reason: body.reason });
        }
        return { profileId: d.id, action: body.action };
      }),
  );
}
