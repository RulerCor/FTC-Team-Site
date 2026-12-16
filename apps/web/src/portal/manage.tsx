import { useEffect, useState, type FormEvent } from 'react';
import { request, reason, type Desk, type Letter, type Row } from './client';
import { forms, roles, states } from './forms';
import { kinds, pages } from './schema';
import type { Entry } from './model';
import { Modal } from '../shell';

type Save = (action: string, body: unknown, after?: (r: { invite?: string }) => void) => Promise<void>;
type Panel = { desk: Desk; save: Save };
function FileField({ field, title, value }: { field: string; title: string; value?: string }) {
  const [url, set] = useState(value ?? ''),
    [busy, loading] = useState(false),
    [error, warn] = useState('');
  return (
    <div className="stack">
      <label>
        {title}
        <input name={field} value={url} placeholder="https://" onChange={(e) => set(e.target.value)} />
      </label>
      <label>
        或选择文件（最大 64 MB）
        <input
          type="file"
          accept={field === 'image' ? '.jpg,.jpeg,.webp,.png' : undefined}
          disabled={busy}
          onChange={async (e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            loading(true);
            warn('');
            try {
              if (f.size > 67108864) throw Error('文件超过 64 MB');
              const result = await request<{ url: string }>(
                'upload?ext=' + encodeURIComponent(f.name.split('.').pop()!.toLowerCase()),
                f,
              );
              set(result.url);
            } catch (err) {
              warn(reason(err));
            } finally {
              loading(false);
            }
          }}
        />
      </label>
      {busy && <p role="status">正在上传…</p>}
      {error && <p role="alert">{error}</p>}
      {field === 'image' && url && /^https:\/\/|^\/files\//.test(url) && (
        <img width="240" alt="主图预览" src={url} />
      )}
    </div>
  );
}
function Editor({ row, desk, save, close }: { row: Row; close: () => void } & Panel) {
  const e = row.data,
    k = e.kind,
    [label, , extra, suggest] = kinds[k];
  const related: Record<string, string> = { robot: 'season', mechanism: 'robot', result: 'season' };
  const tags: Record<string, string> = {
    event: '适合年级',
    workshop: '适合年级',
    robot: '两到三个设计亮点',
    partner: '地图经度、纬度',
    member: '部门',
  };
  const body: Record<string, string> = {
    member: '个人简介',
    mechanism: '改动理由',
    result: '奖项、名次与晋级记录',
    home: '口号',
    news: '文章正文',
  };
  const [preview, set] = useState<Entry>();
  const [allowed, allow] = useState(false);
  function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (event.currentTarget.querySelector('input[type=file]:disabled')) return;
    const f = new FormData(event.currentTarget);
    const obj = Object.fromEntries(f) as Record<string, string>;
    allow(false);
    set({
      ...e,
      ...obj,
      tags:
        k === 'navigation'
          ? f.getAll('nav').map(String)
          : (obj.tags
              ?.split(/[,，、\n]/)
              .map((t) => t.trim())
              .filter(Boolean) ?? []),
      open: f.has('open'),
    });
  }
  return (
    <form className="stack port-form" onSubmit={prepare}>
      <div className="split">
        <h2>
          {row.revision ? '编辑' : '新建'}
          {label}
        </h2>
        <button type="button" onClick={close}>
          取消编辑
        </button>
      </div>
      {k === 'navigation' ? (
        <>
          <input type="hidden" name="title" value="栏目导航" />
          <p>选择在菜单和首页显示的栏目。隐藏入口后，原链接仍可访问。</p>
          {Object.entries(pages).map(([id, title]) => (
            <label className="port-check" key={id}>
              <input name="nav" value={id} type="checkbox" defaultChecked={!e.tags || e.tags.includes(id)} />
              {title}
            </label>
          ))}
        </>
      ) : (
        <>
          <label>
            {k === 'member' ? '公开姓名' : k === 'home' ? '队伍名称' : '标题'}
            <input name="title" required defaultValue={e.title} maxLength={180} />
          </label>
          <div className="port-duo">
            <label>
              {k === 'home' ? '队号' : k === 'season' ? '年份' : '分类'}
              <input name="category" list="choices" defaultValue={e.category} />
            </label>
            <datalist id="choices">
              {suggest?.split('|').map((x) => (
                <option key={x}>{x}</option>
              ))}
            </datalist>
            {k !== 'home' && (
              <label>
                日期
                <input
                  type={k === 'timeline' || k === 'news' ? 'text' : 'date'}
                  name="date"
                  placeholder="YYYY 或 YYYY-MM-DD"
                  defaultValue={e.date}
                />
              </label>
            )}
          </div>
          <label>
            {body[k] || '内容'}
            <textarea name="body" rows={7} maxLength={40000} defaultValue={e.body} />
          </label>
          {extra && (
            <label>
              {extra}
              <textarea name="extra" defaultValue={e.extra} />
            </label>
          )}
          {k !== 'home' && (
            <>
              <label>
                {tags[k] || '标签'}（逗号分隔）
                <input name="tags" defaultValue={e.tags?.join('，')} />
              </label>
              <label>
                {k === 'mechanism' ? '所属机器人' : related[k] ? '所属赛季' : '关联内容（如课件对应的活动）'}
                <select required={!!related[k]} name="related" defaultValue={e.related || ''}>
                  <option value="">无</option>
                  {desk.pages
                    .filter((p) => p.id !== e.id && (!related[k] || p.data.kind === related[k]))
                    .map((p) => (
                      <option value={p.id} key={p.id}>
                        {kinds[p.data.kind][0]} · {p.data.title}
                      </option>
                    ))}
                </select>
              </label>
              {k === 'event' && (
                <label className="port-check">
                  <input type="checkbox" name="open" defaultChecked={e.open} />
                  开放报名
                </label>
              )}
            </>
          )}
          <FileField field="image" value={e.image} title="封面或照片地址" />
          {k === 'home' ? (
            <FileField field="url" value={e.url} title="队标图片地址" />
          ) : (
            <FileField
              field="url"
              value={e.url}
              title={
                e.id === 'rubber-band'
                  ? 'Onshape 文档地址'
                  : k === 'season' || k === 'robot'
                    ? '完整工程文档'
                    : '资料、视频或外部链接'
              }
            />
          )}
        </>
      )}
      <div>
        <button className="btn ink">预览并核对</button>
      </div>
      {preview && (
        <Modal title="确认发布" close={() => set(undefined)}>
          <div className="port-preview stack">
            <h2>{preview.title}</h2>
            {preview.image && /^https:\/\/|^\/files\//.test(preview.image) && (
              <img alt="" src={preview.image} />
            )}
            <p>
              {[preview.date, preview.category, preview.extra, ...(preview.tags ?? [])]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <p>{preview.body}</p>
            <p>{preview.url}</p>
            {preview.open && <strong>将开放报名</strong>}
            <label className="port-check">
              <input type="checkbox" checked={allowed} onChange={(ev) => allow(ev.target.checked)} />
              已确认本次公开所需的肖像、个人信息与作品授权
            </label>
            <button
              className="btn"
              type="button"
              disabled={!allowed}
              onClick={() => {
                set(undefined);
                void save(
                  'save',
                  { entry: preview, id: e.id, revision: row.revision, permission: allowed },
                  close,
                );
              }}
            >
              立即公开
            </button>
          </div>
        </Modal>
      )}
    </form>
  );
}
function ContentPanel({ desk, save }: Panel) {
  const [kind, choose] = useState('news'),
    [edit, set] = useState<Row>(),
    [q, search] = useState('');
  const rows = desk.pages.filter((r) => r.data.kind === kind);
  if (edit) return <Editor row={edit} desk={desk} save={save} close={() => set(undefined)} />;
  const single = kind === 'home' || kind === 'navigation';
  return (
    <div className="stack">
      <div className="row">
        <label>
          内容类型
          <select
            value={kind}
            onChange={(e) => {
              choose(e.target.value);
              search('');
            }}
          >
            {Object.entries(kinds).map(([k, [v]]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          搜索标题
          <input value={q} onChange={(e) => search(e.target.value)} />
        </label>
      </div>
      {(!single || !rows.length) && (
        <div>
          <button
            className="btn"
            onClick={() => {
              const id = single ? kind : crypto.randomUUID();
              set({ id, revision: 0, visible: 0, author: '', data: { id, kind, title: '' } });
            }}
          >
            ＋ 新建{kinds[kind][0]}
          </button>
        </div>
      )}
      {rows
        .filter((r) => r.data.title.includes(q))
        .map((r) => (
          <div className="port-letter" key={r.id}>
            <strong>{r.data.title}</strong>
            <p>
              {r.visible ? '已公开' : '已撤下'} · {r.author} · 第 {r.revision} 版
            </p>
            <div className="row">
              <button className="btn ink" onClick={() => set(r)}>
                编辑
              </button>
              {!!r.visible && (
                <>
                  <a target="_blank" rel="noreferrer" href={single ? '/' : '/' + kinds[kind][1] + '/' + r.id}>
                    查看
                  </a>
                  {!single && (
                    <button
                      onClick={() =>
                        confirm('撤下「' + r.data.title + '」？可以重新编辑发布。') &&
                        save('hide', { id: r.id, revision: r.revision })
                      }
                    >
                      撤下
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        ))}
    </div>
  );
}
function Review({ letter: l, save, desk }: Panel & { letter: Letter }) {
  const d = l.data,
    fields = forms[d.kind];
  return (
    <details className="port-letter">
      <summary>
        {l.status} · {fields[0]} · {new Date(l.created).toLocaleString()}
      </summary>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          save('review', {
            id: l.id,
            status: f.get('status'),
            reply: f.get('reply'),
            shared: f.has('shared'),
          });
        }}
      >
        <p>回执　{l.id}</p>
        {d.ref && <p>关联　{desk.pages.find((x) => x.id === d.ref)?.data.title ?? d.ref}</p>}
        {d.answers.map((a, i) => (
          <div key={i}>
            <strong>{fields[i + 1]}</strong>
            <p>{a}</p>
          </div>
        ))}
        <p>联系方式　{d.contact || '未填写'}</p>
        <label>
          进度
          <select name="status" defaultValue={l.status}>
            {states.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
        <label>
          处理记录或答复（不会自动发送）
          <textarea name="reply" defaultValue={l.reply} maxLength={2000} />
        </label>
        {d.allow && (
          <label className="port-check">
            <input name="shared" type="checkbox" defaultChecked={!!l.shared} />
            已核对隐私，公开正文与答复
          </label>
        )}
        <div className="row">
          <button className="btn ink">保存处理结果</button>
          <button
            type="button"
            onClick={() => confirm('永久删除这条来信和公开答复？') && save('erase', { id: l.id })}
          >
            永久删除
          </button>
        </div>
      </form>
    </details>
  );
}
function Accounts({ desk, save }: Panel) {
  const [role, set] = useState('editor'),
    [link, show] = useState('');
  return (
    <div className="stack">
      <p>
        编辑可直接发布和撤下门户内容，也能在稿件工作台撰稿送审。收件员可查看联系方式、审核和答复来信。管理员还可分配权限。
      </p>
      {desk.workspace && (
        <p>
          队员可查看队内资料，档案员管理内部档案，审核发布员负责工作台稿件与素材。以上角色均不具备收件权限。
        </p>
      )}
      <div className="row">
        <select aria-label="邀请身份" value={role} onChange={(e) => set(e.target.value)}>
          {Object.entries(roles)
            .filter(([k]) => desk.workspace || ['admin', 'editor', 'inbox'].includes(k))
            .map(([k, t]) => (
              <option key={k} value={k}>
                {t}
              </option>
            ))}
        </select>
        <button
          className="btn ink"
          onClick={() =>
            save('invite', { role }, (r) => show(location.origin + '/manage#invite=' + r.invite))
          }
        >
          生成一次性邀请
        </button>
      </div>
      {link && (
        <label>
          24 小时内有效，仅私发给受邀者
          <input readOnly value={link} onFocus={(e) => e.target.select()} />
        </label>
      )}
      {desk.invites.map((i) => (
        <div className="row" key={i.digest}>
          邀请{roles[i.role]} · {new Date(i.expiry).toLocaleString()} 到期
          <button onClick={() => save('cancel', { id: i.digest }, () => show(''))}>撤销邀请</button>
        </div>
      ))}
      <h2>账号权限</h2>
      {desk.users.map((u) => (
        <div className="split" key={u.name}>
          <strong>{u.name}</strong>
          <select
            aria-label={u.name + '的权限'}
            value={u.role}
            disabled={u.name === desk.user.name}
            onChange={(e) =>
              confirm('变更 ' + u.name + ' 的权限并结束其登录？') &&
              save('role', { id: u.name, role: e.target.value })
            }
          >
            {Object.entries({ ...roles, disabled: '停用' }).map(([k, t]) => (
              <option key={k} value={k}>
                {t}
              </option>
            ))}
          </select>
        </div>
      ))}
      <details>
        <summary>近期操作</summary>
        {desk.audit.map((a, i) => (
          <p key={i}>
            {new Date(a.time).toLocaleString()} · {a.actor} · {a.action} · {a.target}
          </p>
        ))}
      </details>
    </div>
  );
}
export default function Manage() {
  const [desk, set] = useState<Desk>(),
    [failure, warn] = useState(''),
    [busy, load] = useState(false),
    [status, notify] = useState(''),
    [tab, select] = useState(''),
    [filter, find] = useState('');
  const [invite, changeCode] = useState(
    () => new URLSearchParams(location.hash.slice(1)).get('invite')?.trim() || '',
  );
  const [info, verify] = useState('');
  useEffect(() => {
    if (!invite) return;
    let active = true;
    verify('');
    warn('');
    request<{ role: string; expiry: number }>('invitation', { invite })
      .then((r) => {
        if (active) verify(roles[r.role] + '邀请已验证，有效至 ' + new Date(r.expiry).toLocaleString());
      })
      .catch((e) => {
        if (active) warn(reason(e));
      });
    return () => {
      active = false;
    };
  }, [invite]);
  useEffect(() => {
    if (invite) history.replaceState(null, '', '/manage');
    else
      request<Desk>('desk')
        .then(set)
        .catch(() => {});
  }, [invite]);
  const save: Save = async (action, b, after) => {
    if (busy) return;
    load(true);
    warn('');
    notify('');
    try {
      const r = await request<{ invite?: string }>(action, b);
      if (action === 'logout') {
        location.replace('/');
        return;
      }
      after?.(r);
      set(await request<Desk>('desk'));
      notify(action === 'login' ? '已登录' : '已保存');
    } catch (e) {
      warn(reason(e));
    } finally {
      load(false);
    }
  };
  const tabs =
    desk?.user.role === 'admin'
      ? ['内容管理', '收件箱', '账号与邀请']
      : desk?.user.role === 'inbox'
        ? ['收件箱']
        : desk?.user.role === 'editor'
          ? ['内容管理']
          : [];
  const active = tabs.includes(tab) ? tab : tabs[0];
  return (
    <div className="stack port-desk">
      {desk ? (
        <>
          <div className="split">
            <strong>
              {desk.user.name} · {roles[desk.user.role]}
            </strong>
            <button onClick={() => save('logout', {})}>退出登录</button>
          </div>
          <div className="row">
            {desk.workspace && desk.user.role !== 'inbox' && (
              <>
                <a className="btn" href="/work/resources?team=1">
                  队内资料
                </a>
                {['admin', 'editor', 'publisher'].includes(desk.user.role) && (
                  <a className="btn ink" href="/work/studio">
                    稿件与审核
                  </a>
                )}
                {['admin', 'archivist'].includes(desk.user.role) && (
                  <a className="btn ink" href="/work/archive">
                    内部队员档案
                  </a>
                )}
                {desk.user.role === 'admin' && (
                  <a className="btn outline" href="/work/accounts">
                    高级账号管理
                  </a>
                )}
              </>
            )}
            {tabs.map((t) => (
              <button
                className={'btn ' + (active === t ? 'ink' : 'outline')}
                key={t}
                onClick={() => {
                  select(t);
                  warn('');
                  notify('');
                }}
              >
                {t}
              </button>
            ))}
          </div>
          {!active ? null : active === '内容管理' ? (
            <ContentPanel desk={desk} save={save} />
          ) : active === '收件箱' ? (
            <>
              <select aria-label="来信类别" onChange={(e) => find(e.target.value)}>
                <option value="">全部来信</option>
                {Object.entries(forms).map(([k, [title]]) => (
                  <option key={k} value={k}>
                    {title}
                  </option>
                ))}
              </select>
              {!desk.inbox.length && <p>还没有来信。</p>}
              {desk.inbox
                .filter((l) => !filter || l.data.kind === filter)
                .map((l) => (
                  <Review desk={desk} letter={l} save={save} key={l.id} />
                ))}
            </>
          ) : (
            <Accounts desk={desk} save={save} />
          )}
        </>
      ) : (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            save('login', { ...Object.fromEntries(new FormData(e.currentTarget)), invite });
          }}
        >
          <h2>{invite ? '接受邀请，创建账号' : '网站账号登录'}</h2>
          {invite ? (
            <>
              <p role="status">{info || (!failure ? '正在验证邀请…' : '')}</p>
              <button
                type="button"
                onClick={() => {
                  changeCode('');
                  warn('');
                }}
              >
                已有账号，返回登录
              </button>
            </>
          ) : (
            <details>
              <summary>使用邀请码注册</summary>
              <label>
                邀请码或完整邀请链接
                <input
                  type="text"
                  autoComplete="off"
                  onPaste={(e) => {
                    const code = e.clipboardData.getData('text').trim().split('#invite=').pop();
                    if (code) {
                      e.preventDefault();
                      changeCode(code);
                    }
                  }}
                  onChange={(e) => {
                    if (e.target.value.trim().length === 64) changeCode(e.target.value.trim());
                  }}
                />
              </label>
            </details>
          )}
          <label>
            用户名
            <input name="name" autoComplete="username" required minLength={2} maxLength={40} />
          </label>
          <label>
            密码（至少 12 个字符）
            <input
              name="password"
              type="password"
              autoComplete={invite ? 'new-password' : 'current-password'}
              required
              minLength={12}
              maxLength={160}
            />
          </label>
          <div>
            <button className="btn ink" disabled={busy || (!!invite && !info)}>
              {invite ? '创建并登录' : '登录'}
            </button>
          </div>
        </form>
      )}
      {(busy || failure || status) && (
        <p className="port-status" role={failure ? 'alert' : 'status'}>
          {busy ? '正在处理…' : failure || status}
        </p>
      )}
    </div>
  );
}
