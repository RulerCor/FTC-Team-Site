import type { Entry, Section } from './model';
export type Wall = { id: string; kind: string; text: string; reply: string };
export type PublicData = { workspace?: boolean; items: Entry[]; sections: Section[]; wall: Wall[] };
export type Row = { id: string; visible: number; revision: number; data: Entry; author: string };
export type User = { name: string; role: string };
export type Letter = {
  id: string;
  created: number;
  data: { kind: string; ref: string; answers: string[]; contact: string; allow: boolean };
  status: string;
  reply: string;
  shared: number;
};
export type Desk = {
  workspace?: boolean;
  user: User;
  users: User[];
  pages: Row[];
  sections: Section[];
  sectionsRevision: number;
  inbox: Letter[];
  invites: { digest: string; role: string; expiry: number }[];
  audit: { time: number; actor: string; action: string; target: string }[];
};
export class UnknownResponse extends Error {}
export async function request<T>(action: string, data?: unknown): Promise<T> {
  const file = data instanceof File;
  const response = await fetch('/portal/' + action, {
    method: data === undefined ? 'GET' : 'POST',
    headers: { 'X-Portal': '1', ...(file ? {} : { 'Content-Type': 'application/json' }) },
    body: file ? data : JSON.stringify(data),
    cache: 'no-store',
  });
  const result = await response.json().catch(() => null);
  if (response.status >= 500 || (response.ok && !result))
    throw new UnknownResponse(result?.error || '服务无响应，请稍后再试');
  if (!response.ok) throw new Error(result?.error || '请求未被接受，请核对后再试。');
  return result;
}
export const reason = (e: unknown) =>
  e instanceof TypeError ? '连接中断，结果待核对。请恢复网络后重试。' : (e as Error).message;
