import { extname } from 'node:path';
import sharp from 'sharp';
import { Problem, requireThat } from '../core/shared.js';
import type { Tx } from '../core/db.js';

export const maxUpload = 32 * 1024 * 1024;
export interface Prepared {
  filename: string;
  mediaType: 'image' | 'file';
  mime: string;
  objects: { source: Buffer; thumb?: Buffer; web?: Buffer };
}
const textTypes: Record<string, string> = {
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.csv': 'text/csv',
  '.json': 'application/json',
  '.step': 'model/step',
  '.stp': 'model/step',
};
export async function prepareAsset(filename: string, data: Buffer): Promise<Prepared> {
  requireThat(data.length && data.length <= maxUpload, 413, 'FILE_SIZE', '文件不能为空或超过 32 MB');
  requireThat(
    filename.length <= 160 && !/[\x00-\x1f\\/\x7f]/.test(filename),
    422,
    'BAD_NAME',
    '文件名称无效',
  );
  const ext = extname(filename).toLowerCase();
  if (['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
    requireThat(data.length <= 10 * 1024 * 1024, 413, 'IMAGE_SIZE', '图片不能超过 10 MB');
    try {
      const source = sharp(data, { limitInputPixels: 24_000_000, failOn: 'error' });
      const metadata = await source.metadata();
      if (metadata.format !== (ext === '.jpg' ? 'jpeg' : ext.slice(1)) || (metadata.pages ?? 1) !== 1)
        throw new Error();
      const convert = (width: number) =>
        source
          .clone()
          .rotate()
          .resize({ width, height: width, fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 84 })
          .toBuffer();
      const [thumb, web] = await Promise.all([convert(480), convert(1600)]);
      return {
        filename,
        mediaType: 'image',
        mime: `image/${metadata.format}`,
        objects: { source: data, thumb, web },
      };
    } catch {
      throw new Problem(422, 'BAD_IMAGE', '需要有效的静态 JPEG、PNG 或 WebP 图片，且不超过 2400 万像素');
    }
  }
  let mime = '';
  if (ext === '.pdf' && data.subarray(0, 5).toString() === '%PDF-' && data.subarray(-1024).includes('%%EOF'))
    mime = 'application/pdf';
  if (
    ext === '.zip' &&
    data.length >= 22 &&
    data.readUInt32LE(0) === 0x04034b50 &&
    data.subarray(-65557).includes(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  )
    mime = 'application/zip';
  if (textTypes[ext]) {
    try {
      const text = new TextDecoder('utf8', { fatal: true }).decode(data);
      if (text.includes('\0')) throw new Error();
      if (ext === '.json') JSON.parse(text);
      if ((ext === '.step' || ext === '.stp') && !text.trimStart().startsWith('ISO-10303-21;'))
        throw new Error();
      mime = textTypes[ext];
    } catch {
      throw new Problem(422, 'BAD_FILE', '文本请使用 UTF-8，并检查文件格式');
    }
  }
  requireThat(mime, 415, 'UNSUPPORTED_FILE', '支持图片、PDF、ZIP、UTF-8 文本、Markdown、CSV、JSON 和 STEP');
  return { filename, mediaType: 'file', mime, objects: { source: data } };
}
export async function writeObjects(tx: Tx, id: string, objects: Prepared['objects']) {
  for (const [variant, data] of Object.entries(objects))
    await tx.query('INSERT INTO asset_objects(asset_id,variant,bytes) VALUES($1,$2,$3)', [id, variant, data]);
}
export async function bytes(tx: Tx, id: string, variant: keyof Prepared['objects']) {
  const row = await tx.one<{ bytes: Uint8Array }>(
    'SELECT bytes FROM asset_objects WHERE asset_id=$1 AND variant=$2',
    [id, variant],
  );
  if (!row) throw new Problem(404, 'NOT_FOUND', '文件不存在或未公开');
  return Buffer.from(row.bytes);
}
export function disposition(filename: string) {
  const escaped = encodeURIComponent(filename).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16));
  return `attachment; filename="download${extname(filename).toLowerCase()}"; filename*=UTF-8''${escaped}`;
}
