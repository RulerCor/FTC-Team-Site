// The portal issues hex codes. Workspace invitations and recovery codes are case-sensitive base64url.
// The format chooses the next screen only. The issuing service checks validity and claims the code.
export function parseInvitation(input: string) {
  const value = input.trim();
  const hash = value.indexOf('#');
  const token = hash < 0 ? value : new URLSearchParams(value.slice(hash + 1)).get('invite');
  const code = (token ?? '').replace(/\s/g, '');
  if (/^[a-f0-9]{64}$/i.test(code)) return { kind: 'website', code: code.toLowerCase() } as const;
  if (/^[A-Za-z0-9_-]{43}$/.test(code)) return { kind: 'workspace', code } as const;
  return { kind: value ? 'incomplete' : 'empty', code: '' } as const;
}

// Only carry the code across screens, never the origin or path of a pasted link.
export const invitationPath = (code: string) => '/manage#invite=' + encodeURIComponent(code);

// Leave the field editable partway through typing a longer website code.
export const mayBeWebsitePrefix = (value: string) => /^[a-f0-9]{43}$/i.test(value.replace(/\s/g, ''));

export const invitationHint =
  '请补全邀请链接或邀请码。网站邀请码为 64 位，工作区邀请码为 43 位，区分大小写。';
