import type { InputHTMLAttributes } from 'react';

type Props = {
  summary?: string;
  busy: boolean;
  value: string;
  edit: (value: string) => void;
  input?: InputHTMLAttributes<HTMLInputElement>;
};

export function InvitationField({ summary, busy, value, edit, input }: Props) {
  if (summary) {
    return (
      <div className="split invitation-kind">
        <strong role="status">{summary}</strong>
        <button type="button" disabled={busy} onClick={() => edit('')}>
          更换邀请
        </button>
      </div>
    );
  }
  return (
    <label>
      邀请链接或邀请码
      <input
        {...input}
        autoComplete="off"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        readOnly={busy}
        value={value}
        onChange={(e) => edit(e.target.value)}
      />
    </label>
  );
}
