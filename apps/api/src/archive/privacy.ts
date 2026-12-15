import type { Tx } from '../core/db.js';
import { digest } from '../core/shared.js';

export async function unlistProfile(tx: Tx, personId: string, now: Date) {
  const profile = await tx.one<{ id: string }>(
    `UPDATE documents d SET online=false,version=version+1,updated_at=$2
      WHERE person_id=$1 AND (online OR EXISTS(SELECT 1 FROM profile_grants g WHERE g.doc_id=d.id AND NOT g.revoked)) RETURNING id`,
    [personId, now],
  );
  if (profile) await tx.query('UPDATE profile_grants SET revoked=true WHERE doc_id=$1', [profile.id]);
}

/** Remove the private record AND all linked public revisions and grants. Photos and text reused in
 * other works are independent records; the operator has to review those separately. Safe to replay. */
export async function eraseMember(tx: Tx, personId: string) {
  const profile = await tx.one<{ id: string }>('SELECT id FROM documents WHERE person_id=$1', [personId]);
  if (profile) {
    const paths = await tx.query<{ path: string }>('SELECT path FROM paths WHERE doc_id=$1', [profile.id]);
    for (const { path } of paths)
      await tx.query('INSERT INTO retired_paths(digest) VALUES($1) ON CONFLICT DO NOTHING', [digest(path)]);
    await tx.query("DELETE FROM commands WHERE result->>'id'=$1", [profile.id]);
    await tx.query('DELETE FROM documents WHERE id=$1', [profile.id]);
  }
  await tx.query('DELETE FROM people WHERE id=$1', [personId]);
}
