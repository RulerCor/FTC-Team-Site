import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** A directory avoids loading all large media simultaneously. Disaster copies are encrypted at rest.
 * Portable content is deliberately plain JSON, restricted to an offline operator. */
export interface Bundle {
  put: (name: string, data: Buffer) => Promise<void>;
  get: (name: string) => Promise<Buffer>;
}
export async function bundle(dir: string, create: boolean, passphrase?: string): Promise<Bundle> {
  if (create) await mkdir(dir, { mode: 0o700 });
  let key: Buffer | undefined;
  if (passphrase !== undefined) {
    if (passphrase.length < 32) throw new Error('灾备需要至少 32 字符的 BACKUP_PASSPHRASE');
    const saltPath = join(dir, 'salt');
    if (create) await writeFile(saltPath, randomBytes(16), { flag: 'wx', mode: 0o600 });
    key = scryptSync(passphrase, await readFile(saltPath), 32);
  }
  const file = (name: string) => {
    if (!/^[a-z0-9-]+\.(bin|json)$/.test(name)) throw new Error('无效文件名');
    return join(dir, name + (key ? '.enc' : ''));
  };
  return {
    async put(name, data) {
      if (key) {
        const nonce = randomBytes(12),
          cipher = createCipheriv('aes-256-gcm', key, nonce);
        cipher.setAAD(Buffer.from(name));
        data = Buffer.concat([nonce, cipher.update(data), cipher.final(), cipher.getAuthTag()]);
      }
      await writeFile(file(name), data, { flag: 'wx', mode: 0o600 });
    },
    async get(name) {
      const raw = await readFile(file(name));
      if (!key) return raw;
      const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
      decipher.setAAD(Buffer.from(name));
      decipher.setAuthTag(raw.subarray(-16));
      return Buffer.concat([decipher.update(raw.subarray(12, -16)), decipher.final()]);
    },
  };
}
