import type { Tx } from '../core/db.js';
import { apiPrefix, type Context } from '../core/shared.js';
import {
  enabledContent,
  references,
  type Draft,
  type Kind,
  type DraftOf,
  type AssetScope,
} from '../editor/model.js';

export interface AssetInfo {
  id: string;
  alt: string;
  credit: string;
  media_type: 'image' | 'file';
  scopes: AssetScope[];
  size_bytes: number;
  mime: string;
  sha256: string;
  filename: string;
}
export interface Entry<D extends Draft = Draft> {
  id: string;
  data: D;
  path: string | null;
  revision: number;
  first_publication: Date;
  last_publication: Date;
}
export interface Control {
  current_season: string | null;
  season_version: number;
  frozen: boolean;
  epoch: string | number;
  quarantined: boolean;
}
export interface Catalog {
  entries: Map<string, Entry>;
  assets: Map<string, AssetInfo>;
  currentSeason: string | null;
  features: Context['config']['features'];
  control: Control;
  at: Date;
  preview?: boolean;
}
export function usable(catalog: Catalog, id: string, scope: AssetScope) {
  const info = catalog.assets.get(id);
  if (
    info &&
    info.scopes.includes(scope) &&
    info.media_type === (scope.startsWith('file-') ? 'file' : 'image')
  )
    return info;
}
export function entries<K extends Kind>(c: Catalog, k: K): Entry<DraftOf<K>>[] {
  return [...c.entries.values()].filter((item): item is Entry<DraftOf<K>> => item.data.kind === k);
}
export function isReferencedImage(c: Catalog, id: string) {
  const asset = c.assets.get(id);
  if (!asset || asset.media_type !== 'image') return false;
  for (const item of c.entries.values()) {
    if (
      asset.scopes.includes(item.data.kind) &&
      references(item.data).assets.some((a) => a.id === id && a.scope === item.data.kind)
    )
      return true;
  }
  return false;
}
// Only anonymous projections can reuse a snapshot. Every request still reads the transactional
// epoch, including across replicas. Time-based rules and withdrawals never wait for a TTL.
const snapshots = new WeakMap<Context, { value: Catalog; until: number }>();
export async function catalog(
  tx: Tx,
  ctx: Context,
  audience: 'public' | 'editor' | 'team' = 'editor',
): Promise<Catalog> {
  const at = ctx.now(),
    features = ctx.config.features;
  const control = await tx.required<Control>(
    'SELECT current_season,season_version,frozen,epoch,quarantined FROM site_control',
  );
  if (control.quarantined)
    return { entries: new Map(), assets: new Map(), at, currentSeason: null, control, features };
  const cached = audience === 'public' && snapshots.get(ctx);
  if (cached && cached.value.control.epoch === control.epoch && at >= cached.value.at && +at < cached.until)
    return { ...cached.value, at };
  let until = +at + 30000;
  const list = await tx.query<Entry & { grant_end: Date | null }>(
    `SELECT d.id,d.path,d.released revision,d.first_publication,d.last_publication,r.payload AS data,g.expires_at grant_end
    FROM documents d JOIN revisions r ON r.doc_id=d.id AND r.rev=d.released
    LEFT JOIN profile_grants g ON g.doc_id=d.id AND g.rev=d.released
    LEFT JOIN people p ON p.id=d.person_id
    WHERE d.online AND NOT d.locked AND (d.kind<>'profile' OR (NOT p.archived AND NOT g.revoked AND g.expires_at>$1))
    ORDER BY d.first_publication DESC,d.id`,
    [at],
  );
  const assets = await tx.query<AssetInfo & { expires_at: Date }>(
    `SELECT id,alt,credit,media_type,scopes,size_bytes,mime,sha256,filename,expires_at FROM assets
    WHERE status='approved' AND expires_at>$1`,
    [at],
  );
  const c: Catalog = {
    entries: new Map(),
    assets: new Map(assets.map((a) => [a.id, a])),
    currentSeason: null,
    control,
    at,
    features,
  };
  for (const a of assets) until = Math.min(until, +a.expires_at);
  for (const row of list) {
    const d = row.data;
    if (!enabledContent(d, ctx.config)) continue;
    if (row.grant_end) until = Math.min(until, +row.grant_end);
    if (d.kind === 'resource') {
      if (
        !d.source ||
        (audience !== 'team' && d.visibility !== 'public') ||
        (d.expiresAt && new Date(d.expiresAt) <= at)
      )
        continue;
      if (
        d.source.type === 'file' &&
        !usable(c, d.source.assetId, d.visibility === 'team' ? 'file-team' : 'file-public')
      )
        continue;
      if (d.expiresAt) until = Math.min(until, +new Date(d.expiresAt));
    }
    c.entries.set(row.id, row);
  }
  if (control.current_season && c.entries.has(control.current_season))
    c.currentSeason = control.current_season;
  if (audience === 'public') snapshots.set(ctx, { value: c, until });
  return c;
}
export const actionState = (d: DraftOf<'action'>, now: Date) =>
  !d.enabled
    ? 'closed'
    : d.startsAt && new Date(d.startsAt) > now
      ? 'upcoming'
      : d.endsAt && new Date(d.endsAt) <= now
        ? 'ended'
        : 'open';
export function actionView(c: Catalog, id?: string) {
  const d = id && c.entries.get(id)?.data;
  if (!d || d.kind !== 'action') return null;
  const status = actionState(d, c.at);
  return {
    id,
    label: d.title,
    status,
    closedText: d.closedText,
    opensAt: d.startsAt,
    closesAt: d.endsAt,
    href: status === 'open' ? `${apiPrefix}/actions/${id}/follow` : null,
  };
}
