import { useEffect, useRef, useState, type FormEvent } from 'react';
import { reason, request, type Desk } from './client';
import { roles } from './forms';
import { Github, Eye, EyeOff, ArrowRight } from 'lucide-react';
import { api } from '../api';
import './signin.css';

export const readInvite = () => new URLSearchParams(location.hash.slice(1)).get('invite');
const deadline = new Intl.DateTimeFormat('zh-CN', {
  month: 'long',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

function inviteCode(input: string) {
  const fragment = input.split('#')[1];
  const code = fragment === undefined ? input : (new URLSearchParams(fragment).get('invite') ?? '');
  return code.replace(/\s/g, '').toLowerCase();
}

function replaceInvite(code = '') {
  const hash = code ? '#invite=' + code : '';
  if (hash !== location.hash && (code || readInvite() !== null))
    history.replaceState(history.state, '', location.pathname + location.search + hash);
}

export function InviteLink({ code }: { code: string }) {
  const field = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState('');
  const link = location.origin + '/manage#invite=' + code;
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
  const [github, setGithub] = useState(false);
  const [visible, reveal] = useState(false);
  const [redirecting, redirect] = useState(false);
  async function signInWithGitHub() {
    if (busy || redirecting) return;
    redirect(true);
    setError('');
    try {
      const { url } = await api<{ url: string }>('/auth/github/start', {});
      location.assign(url);
    } catch (e) {
      setError(reason(e));
      redirect(false);
    }
  }
  const name = useRef<HTMLInputElement>(null);
  const registering = input !== null;
  const code = inviteCode(input ?? '');
  const complete = /^[a-f0-9]{64}$/.test(code);
  const [loading, setLoading] = useState(!registering);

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
    fetch('/api/v1/auth/providers')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => setGithub(!!data?.providers?.some((p: { id: string }) => p.id === 'github')))
      .catch(() => {});
  }, []);

  function edit(value: string | null) {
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
          setInfo(roles[data.role] + ' · ' + deadline.format(data.expiry) + ' 到期');
          if (document.activeElement?.id === 'website-invite') name.current?.focus();
        }
      } catch {
        if (!signal.aborted) setProblem('暂时无法验证邀请，请检查网络后重试。');
      }
    }
    void verify();
    return () => controller.abort();
  }, [input, code, complete, attempt]);

  function recheck() {
    setInfo('');
    setProblem('');
    retry((n) => n + 1);
  }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || redirecting || (registering && !info)) return;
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
    <form className="port-signin" onSubmit={submit} aria-busy={busy || redirecting}>
      <div className="split">
        <h1>{registering ? '注册网站账号' : '网站账号登录'}</h1>
        <button type="button" disabled={busy || redirecting} onClick={() => edit(registering ? null : '')}>
          {registering ? '已有账号，直接登录' : '使用邀请码注册'}
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      {registering &&
        (info ? (
          <div className="split account-verified">
            <strong role="status">{info}</strong>
            <button type="button" disabled={busy} onClick={() => edit('')}>
              更换邀请
            </button>
          </div>
        ) : (
          <div>
            <label>
              网站邀请链接或 64 位邀请码
              <input
                id="website-invite"
                autoFocus={!complete}
                autoComplete="off"
                spellCheck={false}
                value={input}
                onChange={(e) => edit(e.target.value)}
                aria-describedby="invite-state"
                aria-invalid={!!problem}
              />
            </label>
            <p id="invite-state" role={problem ? 'alert' : 'status'}>
              {problem ||
                (complete
                  ? '正在验证邀请…'
                  : input
                    ? '请补全网站邀请链接或 64 位邀请码。'
                    : '向队伍管理员领取一次性邀请，粘贴后自动验证。')}
            </p>
            {problem && (
              <button type="button" onClick={recheck}>
                重新验证
              </button>
            )}
          </div>
        ))}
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
      <button className="account-primary" disabled={busy || redirecting || (registering && !info)}>
        {busy ? '正在提交…' : registering ? '创建并登录' : '登录'} <ArrowRight size={20} aria-hidden />
      </button>
      {github && !registering && (
        <div className="account-work">
          <button type="button" disabled={busy || redirecting} onClick={signInWithGitHub}>
            <Github size={20} /> {redirecting ? '正在前往 GitHub…' : '用 GitHub 登录工作区'}
          </button>
          <details>
            <summary>第一次使用 GitHub 登录？</summary>
            <p>先用邀请注册网站账号。登录后，在工作区的「我的身份」绑定 GitHub，即可从这里直接进入工作区。</p>
          </details>
        </div>
      )}
    </form>
  );
}
