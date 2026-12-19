import { useLayoutEffect, useState, useRef } from 'react';
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, Copy } from 'lucide-react';
import { request, reason, UnknownResponse, type Wall } from './client';
import { forms, contactOptional, shareable } from './forms';
import type { PageProps } from './model';
function Receipt({ id, title, registration }: { id: string; title: string; registration: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const value = useRef<HTMLInputElement>(null);
  const [copied, report] = useState('');
  useLayoutEffect(() => {
    heading.current?.focus();
  }, []);
  async function copy() {
    try {
      await navigator.clipboard.writeText(id);
      report('回执编号已复制');
    } catch {
      value.current?.select();
      report('请手动复制选中的回执编号。');
    }
  }
  return (
    <section className="stack port-receipt">
      <h2 tabIndex={-1} ref={heading}>
        <Check size={32} aria-hidden /> 已收到{title}
      </h2>
      <div className="receipt-copy">
        <label>
          回执编号
          <input ref={value} readOnly value={id} onFocus={(e) => e.currentTarget.select()} />
        </label>
        <button className="btn ink" onClick={copy}>
          <Copy size={19} aria-hidden />
          复制编号
        </button>
      </div>
      {copied && <p role="status">{copied}</p>}
      <p>请保存编号，便于后续联系或申请删除。{registration && '实际名额以队伍确认结果为准。'}</p>
      <div>
        <a className="btn outline" href="/community">
          <ArrowLeft size={19} aria-hidden /> 返回交流与报名
        </a>
      </div>
    </section>
  );
}
function Submission({ slug, items }: PageProps) {
  const [title, ...fields] = forms[slug];
  const [busy, setBusy] = useState(false),
    [status, setStatus] = useState(''),
    [receipt, setReceipt] = useState('');
  const initial = new URLSearchParams(location.search).get('ref');
  const [ref, setRef] = useState(initial ?? '');
  const target = items.find((i) => i.id === ref);
  const events = items.filter(
    (i) =>
      i.kind === 'event' &&
      i.open &&
      (!i.date ||
        (i.extra?.match(/^\d{4}-\d\d-\d\d$/) ? i.extra : i.date) >=
          new Date(Date.now() + 28800000).toISOString().slice(0, 10)),
  );
  const intent = useRef({ id: '', payload: '' });
  const optional = contactOptional.includes(slug);
  if (receipt) return <Receipt id={receipt} title={title} registration={slug === 'event'} />;
  return (
    <section className="submission">
      <div className="submission-head">
        <a href="/community">
          <ArrowLeft size={18} aria-hidden /> 全部交流入口
        </a>
        <h2>{title}</h2>
        {slug !== 'event' && target && <strong>关于　{target.title}</strong>}
      </div>
      {slug === 'event' && !events.length ? (
        <div className="stack port-form">
          <p>目前没有开放报名的活动。</p>
          <div>
            <a className="btn ink" href="/events">
              查看活动日历 <ArrowRight aria-hidden />
            </a>
          </div>
        </div>
      ) : (
        <form
          className="stack port-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            const form = new FormData(e.currentTarget);
            const payload = {
              ref: target?.id || '',
              kind: slug,
              answers: fields.map((_, i) => form.get('a' + i)),
              contact: form.get('contact'),
              allow: form.has('allow'),
              consent: form.has('consent'),
            };
            const key = JSON.stringify(payload);
            if (intent.current.payload !== key) intent.current = { id: crypto.randomUUID(), payload: key };
            setBusy(true);
            setStatus('');
            try {
              const result = await request<{ id: string }>('submit', { ...payload, id: intent.current.id });
              setReceipt(result.id);
            } catch (e) {
              setStatus(
                e instanceof TypeError || e instanceof UnknownResponse
                  ? '未收到回执。请保留本页，网络恢复后原样提交，可取回同一编号。'
                  : reason(e),
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          {slug === 'event' ? (
            <label>
              选择活动
              <select
                required
                value={events.some((x) => x.id === ref) ? ref : ''}
                onChange={(e) => setRef(e.target.value)}
              >
                <option value="">请选择</option>
                {events.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.title}　{x.date}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {fields.map((f, i) => (
            <label key={f}>
              {f}
              {slug === 'event' && i === 0 ? (
                <input type="number" required min={1} max={99} name="a0" defaultValue={1} />
              ) : slug === 'contribute' && i === 1 ? (
                <input type="url" required name="a1" pattern="https://.*" maxLength={1000} />
              ) : (
                <textarea name={'a' + i} rows={fields.length === 1 ? 6 : 3} maxLength={2000} required />
              )}
            </label>
          ))}
          <label>
            回复邮箱或其他联系方式{optional ? '（选填）' : ''}
            <input name="contact" required={!optional} maxLength={180} />
          </label>
          <p className="privacy-note">
            联系方式仅供负责跟进的队员查看。来信和答复最多保存 90
            天。请勿填写证件号、家庭住址或他人隐私。未成年人请与监护人一起填写。
          </p>
          {shareable.includes(slug) && (
            <label className="port-check">
              <input name="allow" type="checkbox" />
              允许队伍答复后公开正文，不公开联系方式（选填）
            </label>
          )}
          <label className="port-check">
            <input type="checkbox" name="consent" required />
            同意队伍为处理本次请求保存和使用以上信息
          </label>
          {status && <p role="alert">{status}</p>}
          <div>
            <button disabled={busy} className="btn">
              {busy ? '正在提交…' : '提交' + title} <ArrowRight size={19} aria-hidden />
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
export function Community(props: PageProps & { wall: Wall[] }) {
  if (Object.hasOwn(forms, props.slug)) return <Submission {...props} />;
  return (
    <>
      <section className="piece">
        <a href="/community/engineering" className="port-call">
          <div>
            <h2>提出一个工程问题</h2>
            <p>告诉我们遇到困难的场景和目前的解决办法。</p>
          </div>
          <ArrowUpRight size={36} aria-hidden />
        </a>
        <div className="port-directory">
          {Object.entries(forms)
            .filter(([k]) => k !== 'engineering')
            .map(([k, [t]]) => (
              <a href={'/community/' + k} key={k}>
                {t}
                <ArrowUpRight />
              </a>
            ))}
        </div>
      </section>
      <section className="piece">
        <h2>留言与问答</h2>
        {props.wall.length ? (
          props.wall.map((w) => (
            <article className="port-letter" key={w.id}>
              <strong>{forms[w.kind][0]}</strong>
              <p>{w.text}</p>
              <p>队伍答复　{w.reply}</p>
            </article>
          ))
        ) : (
          <p>
            还没有公开答复。<a href="/community/question">向战队提问 →</a>
          </p>
        )}
      </section>
      <section className="piece">
        <h2>工程项目跟进</h2>
        {props.items
          .filter((i) => i.kind === 'news' && i.category === '项目跟进')
          .map((i) => (
            <a className="entry" key={i.id} href={'/news/' + i.id}>
              {i.title}
              <ArrowUpRight />
            </a>
          ))}
        <p>选题后的调研、原型和试用反馈会在这里更新。</p>
      </section>
    </>
  );
}
