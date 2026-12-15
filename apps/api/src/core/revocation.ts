import { appendFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Context } from './shared.js';
import type { Tx } from './db.js';
import { audit } from './shared.js';

export const revocations = [
  'document',
  'lock',
  'asset',
  'profile',
  'person',
  'account',
  'freeze',
  'identity',
  'invite',
  'erase-member',
  'erase-asset',
] as const;
export type Revocation = (typeof revocations)[number];
/** A separate append-only, no-PII denial log for restoring older database snapshots.
 * Write before commit: a failed commit can only over-restrict a later restore. */
export async function recordDenial(ctx: Context, tx: Tx, actor: string, kind: Revocation, id: string) {
  if (!ctx.config.ledger) return;
  try {
    await mkdir(dirname(ctx.config.ledger), { recursive: true });
    await appendFile(ctx.config.ledger, JSON.stringify({ at: ctx.now().toISOString(), kind, id }) + '\n', {
      flush: true,
      mode: 0o600,
    });
  } catch {
    console.error('撤销记录无法写入独立存储；禁用已继续执行。灾备恢复前必须人工核对撤销记录。');
    await audit(tx, ctx, actor, 'ops.ledger_failed', id, { kind });
  }
}
