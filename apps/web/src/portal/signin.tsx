import { useEffect, useRef, useState, type FormEvent } from 'react';
import { reason, request, type Desk } from './client';
import { roles } from './forms';
import { Github, Eye, EyeOff, ArrowRight } from 'lucide-react';
import { api, type LoginMethods } from '../api';
import { invitationHint, invitationPath, mayBeWebsitePrefix, parseInvitation } from '../invitations';
import { InvitationField } from '../InvitationField';
import './signin.css';

export const readInvite = () => new URLSearchParams(location.hash.slice(1)).get('invite');
const deadline = new Intl.DateTimeFormat('zh-CN', {
  month: 'long',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

function replaceInvite(code = '') {
  const hash = code ? '#invite=' + code : '';
  if (hash !== location.hash && (code || readInvite() !== null))
    history.replaceState(history.state, '', location.pathname + location.search + hash);
}

export function InviteLink({ code }: { code: string }) {
  const field = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState('');
  const link = location.origin + invitationPath(code);
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setStatus('邀请链接已复制');
    } catch {
      field.current?.select();
      setStatus('请复制已选中的链接。');
    }
  }
  return (
    <div className="account-copy">
      <input ref={field} aria-label="网站邀请链接" readOnly value={link} onFocus={(e) => e.target.select()} />
      <button className="account-primary" onClick={copy}>
        复制邀请链接
      </button>
      {status && <p role="status">{status}</p>}
    </div>
  );
}

export function SignIn({ onLogin }: { onLogin: (desk: Desk) => void }) {
  const [input, setInput] = useState(readInvite);
  const [info, setInfo] = useState('');
  const [problem, setProblem] = useState('');
  const [attempt, retry] = useState(0);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [methods, setMethods] = useState<LoginMethods | null>();
  const [providerAttempt, retryProviders] = useState(0);
  const [visible, reveal] = useState(false);
  const [redirecting, redirect] = useState('');
  const name = useRef<HTMLInputElement>(null);
  const focusName = useRef(false);
  const registering = input !== null;
  const { kind, code } = parseInvitation(input ?? '');
  const complete = kind === 'website';
  const work = kind === 'workspace';
  const summary = info || (work && !mayBeWebsitePrefix(input ?? '') ? '工作区邀请' : '');
  const pending = busy || !!redirecting;
  const [loading, setLoading] = useState(!registering);

  async function authorize(id: string) {
    if (pending || (registering && !work)) return;
    redirect(id);
    setError('');
    try {
      const { url } = await api<{ url: string }>(
        '/auth/' + encodeURIComponent(id) + '/start',
        work ? { invitation: code } : {},
      );
      replaceInvite();
      location.assign(url);
    } catch (e) {
      setError(reason(e));
      redirect('');
    }
  }

  useEffect(() => {
    if (registering) return;
    let active = true;
    request<Desk>('desk')
      .then((desk) => {
        if (active) onLogin(desk);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [registering, onLogin]);

  useEffect(() => {
    const controller = new AbortController();
    api<LoginMethods>('/auth/providers', undefined, 'GET', controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setMethods(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setMethods(null);
      });
    return () => controller.abort();
  }, [providerAttempt]);

  function edit(value: string | null) {
    focusName.current = false;
    reveal(false);
    replaceInvite();
    setInput(value);
    setInfo('');
    setProblem('');
    setError('');
    setMessage('');
  }

  useEffect(() => {
    if (!complete) return;
    const controller = new AbortController();
    const { signal } = controller;
    async function verify() {
      try {
        // Keep the HTTP status: a used invitation should open login, not another registration.
        const response = await fetch('/portal/invitation', {
          method: 'POST',
          headers: { 'X-Portal': '1', 'Content-Type': 'application/json' },
          body: JSON.stringify({ invite: code }),
          signal,
        });
        const data = await response.json();
        if (signal.aborted) return;
        if (response.status === 409) {
          edit(null);
          setMessage(data.error);
        } else if (!response.ok) {
          if ([400, 403, 410].includes(response.status)) replaceInvite();
          setProblem(data.error || '暂时无法验证邀请，请重试。');
        } else {
          replaceInvite(code);
          focusName.current = document.activeElement?.id === 'website-invite';
          setInfo(roles[data.role] + ' · ' + deadline.format(data.expiry) + ' 到期');
        }
      } catch {
        if (!signal.aborted) setProblem('暂时无法验证邀请，请检查网络后重试。');
      }
    }
    void verify();
    return () => controller.abort();
  }, [input, code, complete, attempt]);

  useEffect(() => {
    if (info && focusName.current) {
      focusName.current = false;
      name.current?.focus();
    }
  }, [info]);

  function recheck() {
    setInfo('');
    setProblem('');
    retry((n) => n + 1);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending || (registering && (!complete || !info))) return;
    const values = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      await request('login', { ...Object.fromEntries(values), invite: registering ? code : undefined });
      replaceInvite();
      try {
        onLogin(await request<Desk>('desk'));
      } catch {
        edit(null);
        setMessage('登录已受理，暂时无法打开管理页。请刷新页面或直接登录。');
      }
    } catch (err) {
      const text = reason(err);
      setError(text);
      if (registering && text.startsWith('用户名')) name.current?.focus();
      else if (registering) recheck();
    } finally {
      setBusy(false);
    }
  }

  if (loading)
    return (
      <p className="port-loading" role="status">
        正在检查登录状态…
      </p>
    );
  const nameError = registering && error.startsWith('用户名');
  return (
    <form className="port-signin" onSubmit={submit} aria-busy={pending}>
      <div className="split">
        <h1>{!registering ? '网站账号登录' : info ? '注册网站账号' : '接受邀请'}</h1>
        <button type="button" disabled={pending} onClick={() => edit(registering ? null : '')}>
          {registering ? '已有账号，直接登录' : '使用邀请码注册'}
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      {registering && (
        <div>
          <InvitationField
            summary={summary}
            busy={pending}
            value={input}
            edit={edit}
            input={{
              id: 'website-invite',
              autoFocus: !complete && !work,
              'aria-describedby': 'invite-state',
              'aria-invalid': !!problem,
            }}
          />
          {!summary && (
            <p id="invite-state" role={problem ? 'alert' : 'status'}>
              {problem ||
                (complete
                  ? '正在验证邀请…'
                  : work
                    ? '若为网站邀请，请继续输入完整的 64 位代码。'
                    : kind === 'incomplete'
                      ? invitationHint
                      : '粘贴管理员发来的链接或代码，自动识别网站或工作区邀请。')}
            </p>
          )}
          {problem && (
            <button type="button" onClick={recheck}>
              重新验证
            </button>
          )}
        </div>
      )}
      {work &&
        (methods === undefined ? (
          <p role="status">正在加载工作区登录方式…</p>
        ) : methods === null ? (
          <div>
            <p role="alert">暂时无法获取工作区登录方式。请检查网络后重试。</p>
            <button
              type="button"
              onClick={() => {
                setMethods(undefined);
                retryProviders((n) => n + 1);
              }}
            >
              重新加载登录方式
            </button>
          </div>
        ) : !methods.providers.length ? (
          <p role="alert">工作区尚未启用第三方登录。请联系管理员开通，或改发网站邀请。</p>
        ) : (
          <>
            <p>请用本人账号授权。管理员复核通过后即可登录，无需设置网站密码。</p>
            {methods.providers.map(({ id, label }) => (
              <button
                type="button"
                className="account-primary"
                key={id}
                disabled={pending}
                onClick={() => authorize(id)}
              >
                {id === 'github' && <Github size={20} aria-hidden />}
                {redirecting === id ? '正在前往登录…' : '用 ' + (label || id) + ' 继续'}
                <ArrowRight size={20} aria-hidden />
              </button>
            ))}
          </>
        ))}
      {(!registering || complete) && (
        <fieldset
          className="account-credentials"
          disabled={registering && !info}
          hidden={registering && !info}
        >
          <label>
            {registering ? '用户名（2 至 40 个字符）' : '用户名'}
            <input
              ref={name}
              name="name"
              aria-invalid={nameError}
              aria-describedby={nameError ? 'name-error' : undefined}
              autoComplete="username"
              readOnly={busy}
              required
              minLength={2}
              maxLength={40}
              onChange={() => setError('')}
            />
          </label>
          {nameError && (
            <p id="name-error" role="alert">
              {error}
            </p>
          )}
          <div className="pass-field">
            <label>
              {registering ? '设置密码（12 至 160 个字符）' : '密码'}
              <input
                key={registering ? 'new' : 'current'}
                name="password"
                type={visible ? 'text' : 'password'}
                autoComplete={registering ? 'new-password' : 'current-password'}
                readOnly={busy}
                required
                minLength={12}
                maxLength={160}
                onChange={() => setError('')}
              />
            </label>
            <button
              type="button"
              onClick={() => reveal((v) => !v)}
              aria-label={visible ? '隐藏密码' : '显示密码'}
            >
              {visible ? <EyeOff size={20} /> : <Eye size={20} />}
            </button>
          </div>
          {error && !nameError && <p role="alert">{error}</p>}
          <button className="account-primary" disabled={pending || (registering && !info)}>
            {busy ? '正在提交…' : registering ? '创建并登录' : '登录'} <ArrowRight size={20} aria-hidden />
          </button>
        </fieldset>
      )}
      {work && error && <p role="alert">{error}</p>}
      {methods?.providers.some((p) => p.id === 'github') && !registering && (
        <div className="account-work">
          <button type="button" disabled={pending} onClick={() => authorize('github')}>
            <Github size={20} /> {redirecting ? '正在前往 GitHub…' : '用 GitHub 登录工作区'}
          </button>
          <details>
            <summary>第一次使用 GitHub 登录？</summary>
            <p>
              收到工作区邀请，请点「使用邀请码注册」。已有网站账号，请先用密码登录，在工作区的「我的身份」绑定
              GitHub。
            </p>
          </details>
        </div>
      )}
    </form>
  );
}
