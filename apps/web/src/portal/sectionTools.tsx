import { useDecision } from '../decision';
import { useState } from 'react';
import type { Desk, Row } from './client';
import type { Section } from './model';
import './sectionTools.css';

type Tools = {
  desk: Desk;
  save: (action: string, body: unknown, after?: () => void) => Promise<void>;
};
type Group = Section & { rows: Row[] };

export const sectionName = (sections: Section[], id?: string) =>
  sections.find((s) => s.id === id)?.name ?? '未分区';

export function SectionField({ row, desk }: { row: Row; desk: Desk }) {
  const { section, pinned } = row.data;
  const admin = desk.user.role === 'admin';
  const [missing, warn] = useState(!!section && !desk.sections.some((s) => s.id === section));
  const required = !row.revision && desk.sections.length > 0;
  return (
    <div className="section-field">
      <label>
        资料分区
        <select
          name="section"
          defaultValue={missing ? '' : section || ''}
          onChange={() => warn(false)}
          required={required}
          disabled={!admin && !!row.revision && !!section}
        >
          <option value="" disabled={required}>
            {required ? '请选择分区' : '未分区'}
          </option>
          {desk.sections.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      {admin ? (
        <label className="port-check">
          <input name="pinned" type="checkbox" defaultChecked={pinned} />
          分区内置顶
        </label>
      ) : (
        pinned && <strong>已置顶</strong>
      )}
      {missing && <p role="alert">原分区已不存在，请重新选择分区。</p>}
    </div>
  );
}

function MoveTo({ desk, group, move }: { desk: Desk; group: Group; move: (id: string) => void }) {
  const ask = useDecision();
  const [to, choose] = useState('');
  const destination = desk.sections.find((s) => s.id === to);
  const hidden = group.rows.filter((r) => !r.visible).length;
  const counts = new Map<string, number>();
  for (const row of group.rows) counts.set(row.data.title, (counts.get(row.data.title) ?? 0) + 1);
  return (
    <form
      className="section-line"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!destination) return;
        const count = group.rows.length;
        const origin = sectionName(desk.sections, group.id);
        if (
          await ask({
            title: '移动 ' + count + ' 条资料？',
            action: '移至' + destination.name,
            description: (
              <>
                <p>
                  从 <strong>{origin}</strong> 移到 <strong>{destination.name}</strong>。
                </p>
                {!!hidden && <p>{hidden} 条已撤下的资料仍会保持撤下。</p>}
                <ul>
                  {group.rows.map((r) => (
                    <li key={r.id}>
                      {r.data.title}
                      {(counts.get(r.data.title) ?? 0) > 1 && ' · ' + r.id}
                    </li>
                  ))}
                </ul>
              </>
            ),
          })
        )
          move(to);
      }}
    >
      <select aria-label="移至分区" required value={to} onChange={(e) => choose(e.target.value)}>
        <option value="" disabled>
          选择目标分区
        </option>
        {desk.sections
          .filter((s) => s.id !== group.id)
          .map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
      </select>
      <button className="btn ink" disabled={!destination}>
        确认移动
      </button>
    </form>
  );
}

export function ResourceActions({ desk, row, save }: Tools & { row: Row }) {
  const [moving, toggle] = useState(false);
  const { id, revision, data } = row;
  const payload = { id, revision, sectionsRevision: desk.sectionsRevision };
  return (
    <>
      <button
        aria-pressed={!!data.pinned}
        onClick={() => save('resource-meta', { ...payload, pinned: !data.pinned })}
      >
        {data.pinned ? '取消置顶' : '置顶'}
      </button>
      {desk.sections.some((s) => s.id !== data.section) && (
        <button aria-expanded={moving} onClick={() => toggle(!moving)}>
          {moving ? '取消移动' : '移动'}
        </button>
      )}
      {moving && (
        <MoveTo
          desk={desk}
          group={{ id: data.section ?? '', name: sectionName(desk.sections, data.section), rows: [row] }}
          move={(section) => save('resource-meta', { ...payload, section }, () => toggle(false))}
        />
      )}
    </>
  );
}

function GroupControls({ desk, save, group, deleted }: Tools & { group: Group; deleted: () => void }) {
  const ask = useDecision();
  const [mode, show] = useState<'rename' | 'move'>();
  const { id, name, rows } = group;
  const index = desk.sections.findIndex((s) => s.id === id);
  const commit = (op: string, fields = {}) =>
    save('sections', { op, id, revision: desk.sectionsRevision, ...fields }, () => {
      show(undefined);
      if (op === 'delete') deleted();
    });
  return (
    <div className="section-group" role="group" aria-label={name}>
      <div className="split">
        <strong>
          {name} · {rows.length} 条
        </strong>
        <div className="section-line">
          {mode ? (
            <button onClick={() => show(undefined)}>取消</button>
          ) : (
            <>
              {id && (
                <>
                  <button disabled={index === 0} onClick={() => commit('up')}>
                    上移
                  </button>
                  <button disabled={index === desk.sections.length - 1} onClick={() => commit('down')}>
                    下移
                  </button>
                  <button onClick={() => show('rename')}>改名</button>
                </>
              )}
              {rows.length > 0 && desk.sections.some((s) => s.id !== id) && (
                <button onClick={() => show('move')}>全部移至…</button>
              )}
              {id && !rows.length && (
                <button
                  onClick={async () =>
                    (await ask({
                      title: '删除空分区？',
                      description: (
                        <p>
                          <strong>{name}</strong> 的原分区链接将失效。
                        </p>
                      ),
                      action: '删除分区',
                      danger: true,
                    })) && commit('delete')
                  }
                >
                  删除空分区
                </button>
              )}
            </>
          )}
        </div>
      </div>
      {mode === 'rename' && (
        <form
          className="section-line"
          onSubmit={(event) => {
            event.preventDefault();
            commit('rename', { name: new FormData(event.currentTarget).get('name') });
          }}
        >
          <input autoFocus required name="name" aria-label="新分区名称" maxLength={32} defaultValue={name} />
          <button className="btn ink">保存名称</button>
        </form>
      )}
      {mode === 'move' && (
        <MoveTo
          desk={desk}
          group={group}
          move={(to) =>
            commit('move', {
              to,
              versions: Object.fromEntries(rows.map((r) => [r.id, r.revision])),
            })
          }
        />
      )}
    </div>
  );
}

export function SectionTools({
  desk,
  save,
  rows,
  filter,
  select,
}: Tools & {
  rows: Row[];
  filter: string;
  select: (id: string) => void;
}) {
  const [name, change] = useState('');
  const groups = [...desk.sections, { id: '', name: '未分区' }].map((s) => ({
    ...s,
    rows: rows.filter((row) => (row.data.section ?? '') === s.id),
  }));
  return (
    <div className="section-tools">
      <div className="section-line" role="group" aria-label="按分区筛选">
        {[{ id: '*', name: '全部', rows }, ...groups].map((s) => (
          <button key={s.id} aria-pressed={filter === s.id} onClick={() => select(s.id)}>
            {s.name} {s.rows.length}
          </button>
        ))}
      </div>
      {desk.user.role === 'admin' && (
        <details>
          <summary>管理分区</summary>
          <form
            className="section-line"
            onSubmit={(event) => {
              event.preventDefault();
              save('sections', { op: 'add', name, revision: desk.sectionsRevision }, () => change(''));
            }}
          >
            <input
              aria-label="分区名称"
              placeholder="分区名称"
              required
              maxLength={32}
              value={name}
              onChange={(e) => change(e.target.value)}
            />
            <button className="btn ink" disabled={!name.trim()}>
              新增分区
            </button>
          </form>
          <p>移空后可删除分区。全部移动包含已撤下的资料，不受搜索条件影响。</p>
          {groups
            .filter((s) => s.id || s.rows.length)
            .map((group) => (
              <GroupControls
                key={group.id}
                desk={desk}
                save={save}
                group={group}
                deleted={() => {
                  if (filter === group.id) select('*');
                }}
              />
            ))}
        </details>
      )}
    </div>
  );
}
