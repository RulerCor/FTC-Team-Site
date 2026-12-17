import { DatabaseSync } from 'node:sqlite';
import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { forms, roles, states, shareable, contactOptional } from '../web/src/portal/forms.ts';
import { defaultSections, kinds } from '../web/src/portal/schema.ts';

const hash = (value) => createHash('sha256').update(value).digest('hex');
const token = () => randomBytes(32).toString('hex');
const day = 86400000;
export function check(ok, message = '请核对填写内容', status = 400) {
  if (!ok) throw Object.assign(new Error(message), { status });
}
function str(value, max = 2000, required = false) {
  check(typeof value === 'string' && value.length <= max && (!required || value.trim()));
  return value.trim();
}
function link(value) {
  if (!value || /^\/files\/[a-f0-9]{64}\.[a-z0-9]+$/.test(value)) return value;
  check(URL.canParse(value), '请输入有效地址');
  const u = new URL(value);
  check(u.protocol === 'https:' && !u.username && !u.password, '外部链接必须使用 HTTPS');
  return value;
}
function clean(e) {
  check(e && Object.hasOwn(kinds, e.kind) && /^[a-z0-9_-]{1,96}$/.test(str(e.id, 96, true)));
  const v = { id: e.id, kind: e.kind, title: str(e.title, 180, true), open: e.open === true };
  for (const k of ['body', 'extra', 'category', 'date', 'related', 'image', 'url']) {
    const field = str(e[k] ?? '', k === 'body' ? 40000 : k === 'extra' ? 5000 : 2048);
    if (field) v[k] = ['image', 'url'].includes(k) ? link(field) : field;
  }
  if (e.tags) {
    check(Array.isArray(e.tags) && e.tags.length <= 40);
    v.tags = e.tags.map((t) => str(t, 128, true));
  }
  if (['home', 'navigation'].includes(v.kind)) check(v.id === v.kind);
  if (v.kind === 'home') check(!v.category || /^\d{1,8}$/.test(v.category), '队号应为数字');
  if (v.kind === 'event' && v.open) check(v.date, '开放报名需要活动日期');
  if (v.date)
    check(
      (['news', 'timeline'].includes(v.kind) && /^\d{4}$/.test(v.date)) ||
        (/^\d{4}-\d\d-\d\d$/.test(v.date) && Number.isFinite(Date.parse(v.date))),
      '日期无效',
    );
  return v;
}
export function openStore(path, seeds = [], bootstrap = '') {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA secure_delete=ON; PRAGMA busy_timeout=3000;
 CREATE TABLE IF NOT EXISTS users (name TEXT PRIMARY KEY,role TEXT,salt TEXT,verifier BLOB);
 CREATE TABLE IF NOT EXISTS invites (digest TEXT PRIMARY KEY,role TEXT,expiry INTEGER,used INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS sessions (digest TEXT PRIMARY KEY,name TEXT,expiry INTEGER);
 CREATE TABLE IF NOT EXISTS pages (id TEXT PRIMARY KEY, data TEXT, visible INTEGER, revision INTEGER, author TEXT);
 CREATE TABLE IF NOT EXISTS resource_sections (id INTEGER PRIMARY KEY CHECK(id=1), data TEXT NOT NULL, revision INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS inbox (id TEXT PRIMARY KEY,digest TEXT,data TEXT,created INTEGER,status TEXT, reply TEXT DEFAULT '',shared INTEGER DEFAULT 0);
 CREATE TABLE IF NOT EXISTS audit (time INTEGER,actor TEXT,action TEXT,target TEXT);`);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  function tx(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  function prune() {
    run('DELETE FROM sessions WHERE expiry<=?', Date.now());
    // Before the first account, expired digests prevent a restart from reissuing the same link.
    run('DELETE FROM invites WHERE expiry<=? AND EXISTS (SELECT 1 FROM users)', Date.now() - 30 * day);
    run('DELETE FROM inbox WHERE created<?', Date.now() - day * 90);
  }
  prune();
  if (bootstrap)
    tx(() => {
      if (get('SELECT 1 FROM users LIMIT 1')) return;
      check(/^[a-f0-9]{64}$/.test(bootstrap));
      if (get('SELECT 1 FROM invites WHERE digest=?', bootstrap)) return;
      run('UPDATE invites SET expiry=0');
      run('INSERT INTO invites(digest,role,expiry) VALUES (?,?,?)', bootstrap, 'admin', Date.now() + 7 * day);
    });
  tx(() => {
    // The singleton row, even with an empty list, marks the migration as complete.
    const first = run(
      'INSERT OR IGNORE INTO resource_sections VALUES (1,?,1)',
      JSON.stringify(defaultSections),
    );
    const ids = new Set(sectionState().sections.map((s) => s.id));
    for (const seed of [...seeds].reverse()) {
      const entry = { ...seed };
      if (entry.kind === 'resource' && !ids.has(entry.section)) delete entry.section;
      const inserted = run(
        'INSERT OR IGNORE INTO pages VALUES (?,?,1,1,?)',
        entry.id,
        JSON.stringify(entry),
        '初始内容',
      );
      if (first.changes && !inserted.changes && entry.kind === 'resource' && entry.section) {
        run(
          `UPDATE pages SET data=json_set(data,'$.section',?)
           WHERE id=? AND author='初始内容' AND revision=1 AND json_extract(data,'$.kind')='resource'
           AND COALESCE(json_extract(data,'$.section'),'')=''`,
          entry.section,
          entry.id,
        );
      }
    }
  });
  function who(cookie) {
    return get(
      'SELECT u.name,u.role FROM sessions s JOIN users u ON s.name=u.name WHERE s.digest=? AND s.expiry>? AND u.role!=?',
      hash(cookie),
      Date.now(),
      'disabled',
    );
  }
  const published = () =>
    all('SELECT data FROM pages WHERE visible=1 ORDER BY rowid DESC').map((row) => JSON.parse(row.data));
  function sectionState(expected) {
    const { data, revision } = get('SELECT data,revision FROM resource_sections WHERE id=1');
    check(expected === undefined || revision === expected, '分区已变化，请刷新后核对', 409);
    return { sections: JSON.parse(data), sectionsRevision: revision };
  }
  function resourceFields(user, input, previous, sections) {
    const section = input.section === undefined ? previous?.section : input.section;
    const pinned = input.pinned === undefined ? previous?.pinned : input.pinned;
    check(pinned === undefined || typeof pinned === 'boolean', '请核对置顶状态');
    if (user.role !== 'admin') {
      check(!previous?.section || section === previous.section, '只有管理员可以移动已分区的资料', 403);
      check(!!pinned === !!previous?.pinned, '只有管理员可以更改置顶状态', 403);
    }
    if (section !== undefined && section !== '')
      check(
        sections.some((s) => s.id === section),
        '分区不存在，请刷新后重新选择',
        409,
      );
    return { section: section || undefined, pinned };
  }
  // Moving or pinning must never republish a withdrawn page or rewrite its content.
  function updateResource(user, entry) {
    run(
      'UPDATE pages SET data=?,revision=revision+1,author=? WHERE id=?',
      JSON.stringify(entry),
      user.name,
      entry.id,
    );
  }
  function editSections(user, b, id) {
    const { sections } = sectionState(b.revision ?? null);
    const index = sections.findIndex((s) => s.id === id);
    const source = sections[index];
    let detail;
    if (b.op === 'add' || b.op === 'rename') {
      const name = str(b.name, 32, true);
      const key = (s) => s.normalize('NFKC').replace(/\s+/g, '').toLowerCase();
      check(!/[\u0000-\u001f\u007f]/.test(name), '分区名称只能有一行');
      check(!['全部', '未分区', '通用资料', '全部资料'].includes(key(name)), '请换一个分区名称');
      check(!sections.some((s) => s !== source && key(s.name) === key(name)), '分区名称重复');
      if (b.op === 'add') {
        check(!id);
        sections.push({ id: randomBytes(12).toString('hex'), name });
        detail = '新增 ' + name;
      } else {
        check(source && source.name !== name, '请填写新的分区名称');
        detail = '改名 ' + source.name + ' → ' + name;
        source.name = name;
      }
    } else if (b.op === 'up' || b.op === 'down') {
      const to = index + (b.op === 'up' ? -1 : 1);
      check(source && sections[to], '无法继续移动分区');
      [sections[index], sections[to]] = [sections[to], source];
      detail = source.name + ' → 第 ' + (to + 1) + ' 位';
    } else {
      check(source || (b.op === 'move' && id === ''));
      const rows = all(
        `SELECT data,revision FROM pages WHERE json_extract(data,'$.kind')='resource'
         AND COALESCE(json_extract(data,'$.section'),'')=?`,
        id,
      );
      if (b.op === 'move') {
        const to = sections.find((s) => s.id === b.to);
        check(to && to !== source && rows.length, '请选择其他分区并核对资料');
        const versions = b.versions;
        check(versions && typeof versions === 'object' && !Array.isArray(versions));
        const entries = rows.map((r) => JSON.parse(r.data));
        check(
          Object.keys(versions).length === rows.length &&
            entries.every((e, i) => versions[e.id] === rows[i].revision),
          '分区内的资料已变化，请刷新后重新核对',
          409,
        );
        for (const entry of entries) updateResource(user, { ...entry, section: to.id });
        return (source?.name ?? '未分区') + ' → ' + to.name + ' · ' + rows.length + ' 条';
      }
      check(b.op === 'delete');
      check(!rows.length, '请先移走全部资料，包括已撤下的资料', 409);
      sections.splice(index, 1);
      detail = '删除 ' + source.name;
    }
    run('UPDATE resource_sections SET data=?,revision=revision+1 WHERE id=1', JSON.stringify(sections));
    return detail;
  }
  function portal() {
    const wall = all(
      'SELECT id,data,reply FROM inbox WHERE shared=1 AND created>? ORDER BY created DESC LIMIT 100',
      Date.now() - 90 * day,
    ).map(({ id, data, reply }) => {
      const { kind, answers } = JSON.parse(data);
      return { id, kind, text: answers[0], reply };
    });
    return { items: published(), wall, sections: sectionState().sections };
  }
  function submit(body) {
    const { kind, answers, consent, id } = body;
    check(
      typeof kind === 'string' &&
        Object.hasOwn(forms, kind) &&
        consent === true &&
        Array.isArray(answers) &&
        answers.length === forms[kind].length - 1,
    );
    check(typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id));
    const ref = str(body.ref ?? '', 96);
    const data = {
      kind,
      ref,
      answers: answers.map((a) => str(a, 2000, true)),
      contact: str(body.contact, 180, !contactOptional.includes(kind)),
      allow: shareable.includes(kind) && body.allow === true,
    };
    if (kind === 'contribute') check(link(data.answers[1]).startsWith('https://'), '请填写公开的 HTTPS 链接');
    const digest = hash(JSON.stringify(data));
    const old = get('SELECT digest FROM inbox WHERE id=?', id);
    if (old) {
      check(digest === old.digest, '此回执已使用，请核对提交记录', 409);
      return { id };
    }
    if (kind === 'event') {
      const event = published().find((e) => e.kind === 'event' && e.id === ref);
      check(
        event?.open &&
          (!event.date ||
            (event.extra?.match(/^\d{4}-\d\d-\d\d$/) ? event.extra : event.date) >=
              new Date(Date.now() + 28800000).toISOString().slice(0, 10)),
        '本场活动未开放报名',
        409,
      );
      check(/^[1-9]\d?$/.test(data.answers[0]), '请填写 1 至 99 人');
    }
    run(
      'INSERT INTO inbox(id,digest,data,created,status) VALUES (?,?,?,?,?)',
      id,
      digest,
      JSON.stringify(data),
      Date.now(),
      states[0],
    );
    return { id };
  }
  function inviteState(code) {
    const value = str(code, 256).toLowerCase().replace(/\s+/g, '');
    check(/^[a-f0-9]{64}$/.test(value), '请粘贴完整的网站邀请链接或 64 位邀请码。');
    const digest = hash(value);
    const row = get('SELECT role,expiry,used FROM invites WHERE digest=?', digest);
    check(row, '邀请码有误或已撤销，请核对网站邀请或联系管理员。', 403);
    check(!row.used, '此邀请已使用，请用注册时的用户名和密码登录。', 409);
    check(row.expiry > Date.now(), '邀请已到期，请联系管理员重新邀请。', 410);
    return { digest, role: row.role, expiry: row.expiry };
  }
  async function login(body) {
    const name = str(body.name, 40).toLowerCase();
    check(/^[\p{L}0-9_.-]{2,40}$/u.test(name), '用户名需为 2 至 40 个字，可含字母、中文、数字和 ._-');
    check(
      typeof body.password === 'string' && body.password.length >= 12 && body.password.length <= 160,
      '密码需为 12 至 160 个字符',
    );
    const invite = body.invite;
    if (invite) inviteState(invite);
    const existing = get('SELECT * FROM users WHERE name=?', name);
    const salt = existing?.salt ?? token();
    const verifier = await promisify(scrypt)(body.password, salt, 64, { N: 32768, maxmem: 67108864 });
    return tx(() => {
      if (invite) {
        // Verification may have raced another registration, revocation or expiry during scrypt.
        const entry = inviteState(invite);
        check(
          !get('SELECT name FROM users WHERE name=?', name),
          '用户名已占用，请换一个用户名或直接登录。',
          409,
        );
        run('INSERT INTO users VALUES (?,?,?,?)', name, entry.role, salt, verifier);
        run('UPDATE invites SET used=1 WHERE digest=?', entry.digest);
      } else
        check(
          existing &&
            timingSafeEqual(verifier, existing.verifier) &&
            get("SELECT 1 FROM users WHERE name=? AND role!='disabled'", name),
          '用户名或密码有误，或权限已停用',
          403,
        );
      const cookie = token();
      run('INSERT INTO sessions VALUES (?,?,?)', hash(cookie), name, Date.now() + day);
      return cookie;
    });
  }
  function access(user, role) {
    check(user && (user.role === 'admin' || user.role === role), '需要相应的管理权限', 403);
  }
  function desk(user) {
    access(user, user?.role);
    const admin = user.role === 'admin';
    return {
      user,
      ...sectionState(),
      pages:
        admin || user.role === 'editor'
          ? all('SELECT * FROM pages ORDER BY rowid DESC').map((p) => ({ ...p, data: JSON.parse(p.data) }))
          : [],
      inbox:
        admin || user.role === 'inbox'
          ? all('SELECT id,created,data,status,reply,shared FROM inbox ORDER BY created DESC').map((p) => ({
              ...p,
              data: JSON.parse(p.data),
            }))
          : [],
      users: admin ? all('SELECT name,role FROM users') : [],
      invites: admin
        ? all(
            'SELECT digest,role,expiry FROM invites WHERE used=0 AND expiry>? ORDER BY expiry DESC',
            Date.now(),
          )
        : [],
      audit: admin ? all('SELECT * FROM audit ORDER BY time DESC LIMIT 60') : [],
    };
  }
  function change(user, action, b) {
    access(
      user,
      ['save', 'hide'].includes(action) ? 'editor' : ['review', 'erase'].includes(action) ? 'inbox' : 'admin',
    );
    return tx(() => {
      let result = { ok: true };
      let target = str(b.id ?? '', 100);
      switch (action) {
        case 'invite': {
          check(Object.hasOwn(roles, b.role));
          const value = token();
          const digest = hash(value);
          run('INSERT INTO invites(digest,role,expiry) VALUES (?,?,?)', digest, b.role, Date.now() + day);
          result = { invite: value, digest };
          target = b.role;
          break;
        }
        case 'cancel':
          run('DELETE FROM invites WHERE digest=? AND used=0', target);
          break;
        case 'role': {
          check(
            (Object.hasOwn(roles, b.role) || b.role === 'disabled') &&
              target !== user.name &&
              get('SELECT name FROM users WHERE name=?', target),
          );
          run('UPDATE users SET role=? WHERE name=?', b.role, target);
          run('DELETE FROM sessions WHERE name=?', target);
          target += ' → ' + b.role;
          break;
        }
        case 'sections':
          target = editSections(user, b, target);
          break;
        case 'resource-meta': {
          const current = get('SELECT data,revision FROM pages WHERE id=?', target);
          check(current && current.revision === b.revision, '资料已变化，请刷新后核对', 409);
          const entry = JSON.parse(current.data);
          check(entry.kind === 'resource' && (b.section !== undefined) !== (b.pinned !== undefined));
          const { sections } = sectionState(b.sectionsRevision);
          const fields = resourceFields(user, b, entry, sections);
          check(fields.section !== entry.section || !!fields.pinned !== !!entry.pinned, '资料没有变化');
          const name = (id) => sections.find((s) => s.id === id)?.name ?? '未分区';
          const detail =
            b.section !== undefined
              ? name(entry.section) + ' → ' + name(fields.section)
              : fields.pinned
                ? '置顶'
                : '取消置顶';
          updateResource(user, { ...entry, ...fields });
          target += ' · ' + detail;
          break;
        }
        case 'save':
        case 'hide': {
          const current = get('SELECT * FROM pages WHERE id=?', target);
          check((current?.revision ?? 0) === b.revision, '内容已变化，请刷新并重新核对', 409);
          if (action === 'hide') {
            check(current);
            run('UPDATE pages SET visible=0,revision=revision+1,author=? WHERE id=?', user.name, target);
          } else {
            const entry = clean(b.entry);
            const previous = current && JSON.parse(current.data);
            check(entry.id === target && (!previous || previous.kind === entry.kind));
            if (entry.kind === 'resource') {
              const { sections } = sectionState(b.sectionsRevision);
              Object.assign(entry, resourceFields(user, b.entry, previous, sections));
            }
            if (entry.kind === 'member' || entry.kind === 'photo' || entry.image)
              check(b.permission === true, '请确认本次公开授权');
            run(
              'INSERT INTO pages VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data, visible=1, revision=excluded.revision, author=excluded.author',
              target,
              JSON.stringify(entry),
              1,
              b.revision + 1,
              user.name,
            );
          }
          break;
        }
        case 'review': {
          const row = get('SELECT data FROM inbox WHERE id=?', target);
          check(row && states.includes(b.status));
          const { kind, allow } = JSON.parse(row.data);
          const reply = str(b.reply);
          if (b.shared)
            check(allow && shareable.includes(kind) && reply, '只能公开已获许可并答复的留言或问题');
          run(
            'UPDATE inbox SET status=?,reply=?,shared=? WHERE id=?',
            b.status,
            reply,
            b.shared ? 1 : 0,
            target,
          );
          break;
        }
        case 'erase':
          run('DELETE FROM inbox WHERE id=?', target);
          break;
        default:
          check(false, '无此操作', 404);
      }
      run('INSERT INTO audit VALUES (?,?,?,?)', Date.now(), user.name, action, target);
      return result;
    });
  }
  return {
    who,
    inspect(code) {
      const { role, expiry } = inviteState(code);
      return { role, expiry };
    },
    login,
    change,
    access,
    desk,
    portal,
    submit,
    published,
    prune,
    logout: (cookie) => run('DELETE FROM sessions WHERE digest=?', hash(cookie)),
    close: () => db.close(),
  };
}
