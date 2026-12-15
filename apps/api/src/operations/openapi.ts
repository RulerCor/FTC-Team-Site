import { mkdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { buildApp } from '../app.js';

// Do not load .env, contact an issuer or touch an actual site's data to generate a contract.
const { app } = await buildApp({
  mode: 'test',
  host: '127.0.0.1',
  port: 8347,
  apiOrigin: 'http://127.0.0.1:8347',
  database: 'memory://',
  features: { seasons: true, members: true, resources: true },
  owners: [],
  oidc: [],
});
try {
  const target = fileURLToPath(new URL('../../../../docs/backend/', import.meta.url));
  await mkdir(target, { recursive: true });
  const spec = app.swagger();
  await writeFile(join(target, 'openapi.json'), JSON.stringify(spec, null, 2) + '\n');
  console.log(`docs/backend/openapi.json · ${Object.keys(spec.paths ?? {}).length} paths`);
} finally {
  await app.close();
}
