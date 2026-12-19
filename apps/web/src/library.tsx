import { useDecision } from './decision';
import { useState, type FormEvent } from 'react';
import { api, labels, query, useApi, web, workspace, type Page, type Site } from './api';
import { Modal, Notice, Pager } from './shell';
import { useTask, type Asset, type Draft } from './fields';
const scopes: Record<string, string> = { ...labels, 'file-public': '公开资料', 'file-team': '内部资料' };
function Authorization() {
  return (
    <>
      <label>
        授权依据编号
        <input required name="evidence" maxLength={100} />
      </label>
      <label>
        授权截止时间（本地）
        <input type="datetime-local" name="expiresAt" required />
      </label>
    </>
  );
}
function grant(form: FormData) {
  return { evidence: form.get('evidence'), expiresAt: new Date(String(form.get('expiresAt'))).toISOString() };
}
function Approval({
  asset,
  close,
  features,
}: {
  asset: Asset;
  close: () => void;
  features: Site['features'];
}) {
  const ask = useDecision();
  const task = useTask(),
    img = asset.media_type === 'image';
  const url = '/editor/assets/' + asset.id;
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    task.run(async () => {
      await api(
        url + '/permission',
        {
          action: 'approve',
          expectedVersion: asset.version,
          scopes: [f.get('scope')],
          ...grant(f),
          alt: f.get('alt') || '',
          credit: f.get('credit'),
          people: f.get('people') || undefined,
          reviewed: true,
        },
        'PUT',
      );
      location.reload();
    });
  }
  return (
    <Modal close={close} title="素材许可">
      <strong>{asset.filename}</strong>
      {img ? (
        <img src={'/api/v1' + url + '/preview/web'} alt="待审核图片" />
      ) : (
        <a href={'/api/v1' + url + '/review-file'}>下载核对文件</a>
      )}
      {!img && !features.resources && <p>资料模块已停用。现有文件可以核查或停用。</p>}
      {asset.status !== 'approved' && (img || features.resources) && (
        <form className="stack" onSubmit={submit}>
          <label>
            允许用途
            <select name="scope">
              {(img
                ? [
                    'post',
                    'page',
                    'site',
                    ...(features.resources ? ['resource'] : []),
                    ...(features.seasons ? ['season'] : []),
                    ...(features.members ? ['profile'] : []),
                  ]
                : ['file-team', 'file-public']
              ).map((s) => (
                <option value={s} key={s}>
                  {scopes[s]}
                </option>
              ))}
            </select>
          </label>
          <label>
            署名
            <input name="credit" required />
          </label>
          {img && (
            <>
              <label>
                替代说明
                <input name="alt" required />
              </label>
              <label>
                肖像许可
                <select required name="people" defaultValue="">
                  <option disabled value="">
                    请选择
                  </option>
                  <option value="none">无人像</option>
                  <option value="authorized">人像授权已核实</option>
                </select>
              </label>
            </>
          )}
          <Authorization />
          <label className="check">
            <input type="checkbox" required />
            已复核内容与授权用途
          </label>
          <button className="btn" disabled={task.busy}>
            确认授权
          </button>
        </form>
      )}
      <button
        className="btn outline"
        disabled={task.busy}
        onClick={async () => {
          const reason = await ask({
            title: '全站停用素材？',
            description: (
              <p>
                停用后，所有页面都无法访问 <strong>{asset.filename}</strong>。恢复需要重新上传。
              </p>
            ),
            reason: '停用原因',
            action: '确认停用',
            danger: true,
          });
          if (reason)
            task.run(async () => {
              await api(
                url + '/permission',
                { action: 'revoke', reason, expectedVersion: asset.version },
                'PUT',
              );
              location.reload();
            });
        }}
      >
        全站停用
      </button>
      {task.error && <p role="alert">{task.error}</p>}
    </Modal>
  );
}
export function MediaLibrary({ publisher, features }: { publisher: boolean; features: Site['features'] }) {
  const task = useTask(),
    [asset, open] = useState<Asset>();
  const { value, error } = useApi<Page<Asset> & { limit: number }>(
    '/editor/assets?page=' + (query.get('page') || 1),
  );
  return (
    <>
      <h1>素材库</h1>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          const f = new FormData(e.currentTarget);
          task.run(async () => {
            await api('/editor/assets', f);
            location.assign(web('/studio?media=1'));
          });
        }}
      >
        <label>
          图片不超过 10 MiB{features.resources && '，资料不超过 32 MiB'}
          <input
            type="file"
            name="file"
            required
            accept={
              features.resources
                ? '.jpg,.jpeg,.png,.webp,.pdf,.zip,.md,.txt,.csv,.json,.step,.stp'
                : '.jpg,.jpeg,.png,.webp'
            }
          />
        </label>
        <button className="btn" disabled={task.busy}>
          {task.busy ? '正在上传…' : '上传待审'}
        </button>
      </form>
      {task.error && <p role="alert">{task.error}</p>}
      {!value ? (
        <Notice error={error} />
      ) : (
        <>
          <div className="entries">
            {value.items.map((a) => (
              <div className="split editRow" key={a.id}>
                <strong>{a.filename}</strong>
                <span>
                  {
                    (
                      {
                        approved: '已许可',
                        pending: '待审核',
                        expired: '已过期',
                        revoked: '已停用',
                      } as Record<string, string>
                    )[a.status]
                  }{' '}
                  · {a.scopes?.map((s) => scopes[s]).join('、')}
                </span>
                {publisher && a.status !== 'revoked' && (
                  <button className="btn outline" onClick={() => open(a)}>
                    核查许可
                  </button>
                )}
              </div>
            ))}
          </div>
          <Pager page={value.page} pages={Math.ceil(value.total / value.limit)} />
        </>
      )}
      {asset && <Approval asset={asset} close={() => open(undefined)} features={features} />}
    </>
  );
}
const people = '/archive/members';
type Person = { id: string; name: string; code: string; group?: string; role?: string; standing: string };
type RecordData = {
  id: string;
  version: number;
  record: Person & { joined?: string; notes: string; skills: string[] };
  profile?: {
    id: string;
    draft?: number;
    data: Draft;
    grants: { rev: number; expires_at: string; revoked: boolean }[];
  };
};
function RecordEditor({ person }: { person?: RecordData }) {
  const ask = useDecision();
  const task = useTask(),
    r = person?.record,
    p = person?.profile;
  const url = people + '/' + person?.id;
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget),
      values = Object.fromEntries(f);
    const record = {
      ...r,
      ...values,
      role: values.role || undefined,
      group: values.group || undefined,
      joined: values.joined || undefined,
      skills: String(values.skills)
        .split(/[,，、]/)
        .map((s) => s.trim())
        .filter(Boolean),
    };
    task.run(async () => {
      const a = person
        ? await api<Person>(url, { record, expectedVersion: person.version }, 'PUT')
        : await api<Person>(people, record);
      location.assign(web('/archive?id=' + a.id));
    });
  }
  return (
    <>
      <h1>{r ? '编辑' : '新建'}内部档案</h1>
      <p>私有记录不会同步到公开简介。{!workspace && '演示环境请勿填写真实个人信息。'}</p>
      <form className="stack fact" onSubmit={save}>
        <div className="fields">
          <label>
            姓名
            <input name="name" defaultValue={r?.name} required />
          </label>
          <label>
            内部编号
            <input name="code" defaultValue={r?.code} required pattern="[A-Za-z0-9_\-]+" />
          </label>
          <label>
            组别
            <input name="group" defaultValue={r?.group} />
          </label>
          <label>
            分工
            <input name="role" defaultValue={r?.role} />
          </label>
          <label>
            加入日期
            <input name="joined" type="date" defaultValue={r?.joined} />
          </label>
          <label>
            成员状态
            <select name="standing" defaultValue={r?.standing || 'active'}>
              <option value="active">现任</option>
              <option value="leave">暂离</option>
              <option value="alumni">往届</option>
            </select>
          </label>
        </div>
        <label>
          技能（逗号分隔）
          <input name="skills" defaultValue={r?.skills.join('、')} />
        </label>
        <label>
          内部备注
          <textarea rows={4} name="notes" defaultValue={r?.notes} />
        </label>
        <button disabled={task.busy} className="btn ink">
          保存内部档案
        </button>
      </form>
      {person && (
        <section className="stack unit">
          <h2>公开简介</h2>
          {p ? (
            <>
              <a href={web('/studio?id=' + p.id)}>编辑公开版本 →</a>
              <strong>
                {p.data.title} · {String(p.data.role || '')}
              </strong>
              <p>{p.data.summary}</p>
              {p.grants.map((g) => (
                <span key={g.rev}>
                  v{g.rev} · {g.revoked ? '已撤销' : '授权至 ' + new Date(g.expires_at).toLocaleString()}
                </span>
              ))}
              {p.draft && (
                <form
                  className="stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const f = new FormData(e.currentTarget);
                    task.run(async () => {
                      await api(url + '/consent', { action: 'grant', revision: p.draft, ...grant(f) }, 'PUT');
                      location.reload();
                    });
                  }}
                >
                  <Authorization />
                  <label className="check">
                    <input type="checkbox" required />
                    已核对 v{p.draft} 的完整预览及相应授权
                  </label>
                  <button className="btn" disabled={task.busy}>
                    核准 v{p.draft} 公开授权
                  </button>
                </form>
              )}
              <button
                className="btn outline"
                disabled={task.busy}
                onClick={async () => {
                  const reason = await ask({
                    title: '撤销公开授权？',
                    description: (
                      <p>
                        <strong>{r?.name}</strong> 的全部授权将立即撤销，已发布的简介也将下线。
                      </p>
                    ),
                    reason: '撤销原因',
                    action: '确认撤销',
                    danger: true,
                  });
                  if (reason)
                    task.run(async () => {
                      await api(url + '/consent', { action: 'revoke', reason }, 'PUT');
                      location.reload();
                    });
                }}
              >
                撤销全部公开授权
              </button>
            </>
          ) : (
            <button
              className="btn"
              disabled={task.busy}
              onClick={() =>
                task.run(async () => {
                  const result = await api<{ id: string }>(url + '/profile', { kind: 'profile' });
                  location.assign(web('/studio?id=' + result.id));
                })
              }
            >
              起草独立公开简介
            </button>
          )}
        </section>
      )}
      {task.error && <p role="alert">{task.error}</p>}
    </>
  );
}
export function Archive() {
  const id = query.get('id'),
    add = query.has('new');
  const one = useApi<RecordData>(id ? people + '/' + id : null),
    list = useApi<Page<Person>>(id || add ? null : people + '?' + query);
  if (id && !one.value) return <Notice error={one.error} />;
  if (id || add) return <RecordEditor person={one.value} />;
  return (
    <>
      <h1>成员档案</h1>
      <form className="row filters">
        <input
          type="search"
          placeholder="姓名或编号"
          name="q"
          aria-label="成员关键词"
          defaultValue={query.get('q') || ''}
        />
        <button className="btn ink">查询</button>
        <a className="btn" href={web('/archive?new=1')}>
          新建档案
        </a>
      </form>
      {list.value ? (
        <>
          <div className="entries">
            {list.value.items.map((p) => (
              <a href={web('/archive?id=' + p.id)} key={p.id} className="split editRow">
                <b>
                  {p.code} · {p.name}
                </b>
                {p.group} {p.role} →
              </a>
            ))}
          </div>
          <Pager {...list.value} />
        </>
      ) : (
        <Notice error={list.error} />
      )}
    </>
  );
}
