import { createHash, randomBytes } from 'node:crypto';
import { resolve, join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { openStore } from './store.mjs';
const dir = resolve(process.env.PORTAL_DATA ?? '.data/portal');
mkdirSync(dir, { recursive: true, mode: 0o700 });
const invite = randomBytes(32).toString('hex');
const db = openStore(join(dir, 'site.sqlite'), [], createHash('sha256').update(invite).digest('hex'));
db.close();
console.log('If there are no accounts, open this private invitation once. 仅在未创建账号时有效，请勿转发。');
console.log(
  (process.env.PORTAL_ORIGINS?.split(',')[0] ?? 'http://127.0.0.1:' + (process.env.PORTAL_PORT ?? 15174)) +
    '/manage#invite=' +
    invite,
);
