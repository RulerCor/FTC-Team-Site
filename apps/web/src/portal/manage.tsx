import { useDecision } from '../decision';
import { useEffect, useState, type FormEvent } from 'react';
import { ArrowUpRight, Check, LogOut, Plus, RefreshCw, X } from 'lucide-react';
import { request, reason, UnknownResponse, type Desk, type Letter, type Row } from './client';
import { forms, roles, states } from './forms';
import { kinds, pages } from './schema';
import type { Entry } from './model';
import { Modal } from '../shell';
import { InviteLink, SignIn, readInvite } from './signin';
import { SectionField, SectionTools, ResourceActions, sectionName } from './sectionTools';

type Result = { invite?: string; digest?: string };
type Save = (action: string, body: unknown, after?: (r: Result) => void) => Promise<void>;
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
      ...(k === 'resource' && desk.user.role === 'admin' ? { pinned: f.has('pinned') } : {}),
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
          {k === 'resource' && <SectionField row={row} desk={desk} />}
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
            {k === 'resource' && (
              <strong>
                {sectionName(desk.sections, preview.section)}
                {preview.pinned && ' · 置顶'}
                {!!row.revision && !row.visible && ' · 将重新公开'}
              </strong>
            )}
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
                  {
                    entry: preview,
                    id: e.id,
                    revision: row.revision,
                    permission: allowed,
                    sectionsRevision: k === 'resource' ? desk.sectionsRevision : undefined,
                  },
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
function newRow(kind: string, section?: string): Row {
  const id = kind === 'home' || kind === 'navigation' ? kind : crypto.randomUUID();
  return { id, revision: 0, visible: 0, author: '', data: { id, kind, title: '', section } };
}
function ContentPanel({ desk, save }: Panel) {
  const ask = useDecision();
  const query = new URLSearchParams(location.search);
  const direct = query.get('kind') === 'resource';
  const editId = direct ? query.get('edit') : null;
  const [kind, choose] = useState(direct ? 'resource' : 'news'),
    [edit, set] = useState<Row | undefined>(() => {
      if (editId !== null) return desk.pages.find((r) => r.id === editId && r.data.kind === 'resource');
      if (direct && query.get('new') === '1') return newRow('resource', query.get('section') || undefined);
    }),
    [filter, select] = useState('*'),
    [q, search] = useState('');
  const resource = kind === 'resource';
  const rows = desk.pages.filter((r) => r.data.kind === kind);
  function close() {
    set(undefined);
    if (editId !== null || (direct && query.get('new') === '1'))
      history.replaceState(null, '', '/manage?kind=resource');
  }
  if (edit) return <Editor row={edit} desk={desk} save={save} close={close} />;
  const single = kind === 'home' || kind === 'navigation';
  const visibleRows = rows.filter(
    (r) => r.data.title.includes(q) && (!resource || filter === '*' || (r.data.section ?? '') === filter),
  );
  if (resource) visibleRows.sort((a, b) => Number(!!b.data.pinned) - Number(!!a.data.pinned));
  return (
    <div className={resource ? 'stack section-desk' : 'stack'}>
      {editId !== null && <p role="alert">找不到可编辑的共享资料，请核对链接或从列表选择。</p>}
      <div className="row">
        <label>
          内容类型
          <select
            value={kind}
            onChange={(e) => {
              choose(e.target.value);
              search('');
              select('*');
              if (direct || e.target.value === 'resource')
                history.replaceState(
                  null,
                  '',
                  e.target.value === 'resource' ? '/manage?kind=resource' : '/manage',
                );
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
      {resource && <SectionTools desk={desk} rows={rows} save={save} filter={filter} select={select} />}
      {(!single || !rows.length) && (
        <div>
          <button
            className="btn"
            onClick={() => set(newRow(kind, resource && filter && filter !== '*' ? filter : undefined))}
          >
            <Plus size={19} aria-hidden />
            新建{kinds[kind][0]}
          </button>
        </div>
      )}
      {resource && !visibleRows.length && <p>{q ? '没有匹配的资料。' : '这个分区还没有资料。'}</p>}
      {visibleRows.map((r) => (
        <div className="port-letter desk-record" key={r.id}>
          <div>
            {resource && (
              <div>
                {r.data.pinned && <strong className="section-pin">置顶</strong>}
                {sectionName(desk.sections, r.data.section)}
              </div>
            )}
            <strong>{r.data.title}</strong>
            <p>
              {r.visible ? '已公开' : '已撤下'} · {r.author} · 第 {r.revision} 版
            </p>
          </div>
          <div className="row">
            <button className="btn ink" onClick={() => set(r)}>
              编辑
            </button>
            {resource && desk.user.role === 'admin' && <ResourceActions desk={desk} row={r} save={save} />}
            {!!r.visible && (
              <>
                <a target="_blank" rel="noreferrer" href={single ? '/' : '/' + kinds[kind][1] + '/' + r.id}>
                  查看
                </a>
                {!single && (
                  <button
                    onClick={async () =>
                      (await ask({
                        title: '撤下这条内容？',
                        description: (
                          <p>
                            访客将无法再打开 <strong>{r.data.title}</strong>。之后可以重新发布。
                          </p>
                        ),
                        action: '确认撤下',
                        danger: true,
                      })) && save('hide', { id: r.id, revision: r.revision })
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
  const ask = useDecision();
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
            onClick={async () =>
              (await ask({
                title: '永久删除来信？',
                description: (
                  <p>
                    回执 <strong>{l.id}</strong> 对应的来信及公开答复将一起删除，无法恢复。
                  </p>
                ),
                action: '永久删除',
                danger: true,
              })) && save('erase', { id: l.id })
            }
          >
            永久删除
          </button>
        </div>
      </form>
    </details>
  );
}
function Accounts({ desk, save, busy }: Panel & { busy: boolean }) {
  const ask = useDecision();
  const [role, set] = useState(desk.workspace ? 'member' : 'editor'),
    [issued, show] = useState<Result>();
  return (
    <div className="stack port-accounts">
      <h2>邀请注册网站账号</h2>
      <p>
        {
          {
            admin: '可邀请、停用和改权，管理分区、门户内容和私密来信。',
            editor: '可直接发布和撤下门户内容，不能管理分区或置顶。',
            inbox: '可查看联系方式、处理和答复来信。',
            member: '可查看队内共享资料。',
            archivist: '可管理内部队员档案与公开简介授权。',
            publisher: '可在工作区审核和发布稿件及素材。',
          }[role]
        }
      </p>
      <div className="row">
        <select aria-label="邀请身份" value={role} disabled={busy} onChange={(e) => set(e.target.value)}>
          {Object.entries(roles)
            .filter(([k]) => desk.workspace || ['admin', 'editor', 'inbox'].includes(k))
            .map(([k, t]) => (
              <option key={k} value={k}>
                {t}
              </option>
            ))}
        </select>
        <button className="account-primary" disabled={busy} onClick={() => save('invite', { role }, show)}>
          生成一次性邀请
        </button>
      </div>
      <p>对方用用户名和密码注册。链接 24 小时内仅可使用一次，请在离开本页或生成下一条前复制并私发。</p>
      {[...desk.invites]
        .sort((a, b) => Number(b.digest === issued?.digest) - Number(a.digest === issued?.digest))
        .map((i) => (
          <div className="account-invite" key={i.digest}>
            <div className="split">
              <strong>
                {roles[i.role]} · {new Date(i.expiry).toLocaleString()} 到期
              </strong>
              <button
                disabled={busy}
                onClick={() =>
                  save('cancel', { id: i.digest }, () => {
                    if (issued?.digest === i.digest) show(undefined);
                  })
                }
              >
                撤销邀请
              </button>
            </div>
            {issued?.digest === i.digest && issued.invite && <InviteLink code={issued.invite} />}
          </div>
        ))}
      <h2>账号权限</h2>
      {desk.users.map((u) => (
        <div className="split" key={u.name}>
          <strong>{u.name}</strong>
          <select
            aria-label={u.name + '的权限'}
            value={u.role}
            disabled={busy || u.name === desk.user.name}
            onChange={async (event) => {
              const next = event.target.value;
              const name = roles[next] ?? '停用';
              if (
                await ask({
                  title: '变更账号权限？',
                  description: (
                    <p>
                      <strong>{u.name}</strong> 将从 {roles[u.role] ?? '停用'} 变为 <strong>{name}</strong>
                      。此账号的现有登录会话将结束。
                    </p>
                  ),
                  action: '确认变更',
                  danger: next === 'disabled',
                })
              )
                await save('role', { id: u.name, role: next });
            }}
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
    [needsRefresh, mark] = useState(false),
    [pendingInvite, retain] = useState<string>(),
    [tab, select] = useState(''),
    [filter, find] = useState('');
  useEffect(() => {
    function openInvitation() {
      if (readInvite() !== null) location.reload();
    }
    window.addEventListener('hashchange', openInvitation);
    return () => window.removeEventListener('hashchange', openInvitation);
  }, []);
  async function reconcile() {
    if (busy) return;
    load(true);
    try {
      set(await request<Desk>('desk'));
      mark(false);
      warn('');
      retain(undefined);
      notify('已读取最新记录，请核对结果。');
    } catch {
      warn('读取失败。请检查网络和登录状态后再核对。');
    } finally {
      load(false);
    }
  }
  const save: Save = async (action, b, after) => {
    if (busy || (needsRefresh && action !== 'logout')) return;
    load(true);
    warn('');
    notify('');
    let accepted: Result | undefined;
    try {
      accepted = await request<Result>(action, b);
      if (action === 'logout') {
        location.replace('/');
        return;
      }
      after?.(accepted);
      set(await request<Desk>('desk'));
      notify(action === 'invite' ? '邀请已生成' : action === 'cancel' ? '邀请已撤销' : '已保存');
    } catch (e) {
      if (accepted || e instanceof TypeError || e instanceof UnknownResponse) {
        // A missing receipt is not permission to resubmit a mutation. Only re-read the desk.
        mark(true);
        retain(accepted?.invite);
        warn(
          accepted
            ? '操作已生效，列表还没更新。请先核对最新记录。'
            : '没有收到操作结果。请先核对最新记录，避免重复提交。',
        );
      } else warn(reason(e));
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
            <button disabled={busy} onClick={() => save('logout', {})}>
              <LogOut size={18} aria-hidden /> 退出登录
            </button>
          </div>
          <div className="desk-tools">
            {!!tabs.length && (
              <div className="desk-sections" role="group" aria-label="管理栏目">
                {tabs.map((t) => (
                  <button
                    aria-pressed={active === t}
                    className={'btn ' + (active === t ? 'ink' : 'outline')}
                    key={t}
                    onClick={() => {
                      select(t);
                      if (!needsRefresh) warn('');
                      notify('');
                    }}
                  >
                    {t}
                  </button>
                ))}
              </div>
            )}
            <div className="desk-shortcuts">
              {desk.workspace && desk.user.role !== 'inbox' && (
                <>
                  <a className="btn" href="/work/resources?team=1">
                    队内资料 <ArrowUpRight size={18} aria-hidden />
                  </a>
                  {['admin', 'editor', 'publisher'].includes(desk.user.role) && (
                    <a className="btn ink" href="/work/studio">
                      稿件与审核 <ArrowUpRight size={18} aria-hidden />
                    </a>
                  )}
                  {['admin', 'archivist'].includes(desk.user.role) && (
                    <a className="btn ink" href="/work/archive">
                      内部队员档案 <ArrowUpRight size={18} aria-hidden />
                    </a>
                  )}
                  <a className="btn outline" href="/work/accounts">
                    {desk.user.role === 'admin' ? '高级账号管理' : '我的身份'}{' '}
                    <ArrowUpRight size={18} aria-hidden />
                  </a>
                </>
              )}
              {tabs.includes('内容管理') && (
                <a className="btn outline" href="/manage?kind=resource">
                  资料管理 <ArrowUpRight size={18} aria-hidden />
                </a>
              )}
            </div>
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
            <Accounts desk={desk} save={save} busy={busy} />
          )}
        </>
      ) : (
        <SignIn onLogin={set} />
      )}
      {(busy || failure || status) && (
        <div className="port-status" role={failure ? 'alert' : 'status'}>
          <div className="split">
            <span>
              {!busy && !failure && <Check size={20} aria-hidden />} {busy ? '正在处理…' : failure || status}
            </span>
            {needsRefresh ? (
              <button disabled={busy} onClick={reconcile}>
                <RefreshCw size={18} aria-hidden /> 核对结果
              </button>
            ) : (
              !busy && (
                <button
                  aria-label="关闭操作提示"
                  onClick={() => {
                    notify('');
                    warn('');
                  }}
                >
                  <X size={20} aria-hidden />
                </button>
              )
            )}
          </div>
          {pendingInvite && <InviteLink code={pendingInvite} />}
        </div>
      )}
    </div>
  );
}
