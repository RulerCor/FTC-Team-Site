import { DatabaseSync } from 'node:sqlite';
import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { forms, roles, states, shareable, contactOptional } from '../web/src/portal/forms.ts';
import { kinds } from '../web/src/portal/schema.ts';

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
    run('DELETE FROM invites WHERE expiry<=?', Date.now());
    run('DELETE FROM inbox WHERE created<?', Date.now() - day * 90);
  }
  prune();
  if (bootstrap && !get('SELECT name FROM users LIMIT 1')) {
    check(/^[a-f0-9]{64}$/.test(bootstrap));
    run('DELETE FROM invites WHERE digest!=?', bootstrap);
    run(
      'INSERT OR IGNORE INTO invites(digest,role,expiry) VALUES (?,?,?)',
      bootstrap,
      'admin',
      Date.now() + 7 * day,
    );
  }
  for (const e of [...seeds].reverse()) {
    run('INSERT OR IGNORE INTO pages VALUES (?,?,1,1,?)', e.id, JSON.stringify(e), '初始内容');
  }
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
  function portal() {
    const wall = all(
      'SELECT id,data,reply FROM inbox WHERE shared=1 AND created>? ORDER BY created DESC LIMIT 100',
      Date.now() - 90 * day,
    ).map(({ id, data, reply }) => {
      const { kind, answers } = JSON.parse(data);
      return { id, kind, text: answers[0], reply };
    });
    return { items: published(), wall };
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
    const value = str(code, 128, true).toLowerCase().replace(/\s+/g, '');
    check(/^[a-f0-9]{64}$/.test(value), '邀请不完整，请重新打开邀请文件或粘贴完整邀请码。');
    const digest = hash(value);
    const row = get('SELECT role,expiry,used FROM invites WHERE digest=?', digest);
    check(row, '找不到有效邀请，请使用最新的邀请。', 403);
    check(!row.used, '此邀请已开通过账号，请直接登录。', 409);
    check(row.expiry > Date.now(), '邀请已到期，请联系管理员重新邀请。', 410);
    return { digest, role: row.role, expiry: row.expiry };
  }
  async function login(body) {
    const name = str(body.name, 40, true).toLowerCase();
    check(/^[\p{L}0-9_.-]{2,40}$/u.test(name), '用户名需为 2 至 40 个字，可含字母、中文、数字和 ._-');
    check(
      typeof body.password === 'string' && body.password.length >= 12 && body.password.length <= 160,
      '密码需为 12 至 160 个字符',
    );
    const invite = body.invite ? inviteState(body.invite).digest : null;
    const existing = get('SELECT * FROM users WHERE name=?', name);
    const salt = existing?.salt ?? token();
    const verifier = await promisify(scrypt)(body.password, salt, 64, { N: 32768, maxmem: 67108864 });
    return tx(() => {
      if (invite) {
        const entry = get('SELECT * FROM invites WHERE digest=? AND used=0 AND expiry>?', invite, Date.now());
        check(entry, '邀请已过期或已使用', 403);
        check(!get('SELECT name FROM users WHERE name=?', name), '用户名已占用', 409);
        run('INSERT INTO users VALUES (?,?,?,?)', name, entry.role, salt, verifier);
        run('UPDATE invites SET used=1 WHERE digest=?', invite);
      } else
        check(
          existing && existing.role !== 'disabled' && timingSafeEqual(verifier, existing.verifier),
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
        ? all('SELECT digest,role,expiry FROM invites WHERE used=0 AND expiry>?', Date.now())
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
          run(
            'INSERT INTO invites(digest,role,expiry) VALUES (?,?,?)',
            hash(value),
            b.role,
            Date.now() + day,
          );
          result = { invite: value };
          target = b.role;
          break;
        }
        case 'cancel':
          run('DELETE FROM invites WHERE digest=?', target);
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
        case 'save':
        case 'hide': {
          const current = get('SELECT * FROM pages WHERE id=?', target);
          check((current?.revision ?? 0) === b.revision, '内容已变化，请刷新并重新核对', 409);
          if (action === 'hide') {
            check(current);
            run('UPDATE pages SET visible=0,revision=revision+1,author=? WHERE id=?', user.name, target);
          } else {
            const entry = clean(b.entry);
            check(entry.id === target && (!current || JSON.parse(current.data).kind === entry.kind));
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
