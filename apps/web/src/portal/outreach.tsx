import { returnUrl } from './readingPosition';
import { LogoContext } from './logo';
import { useContext, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Download,
  Maximize,
  Printer,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import type { Entry, PageProps } from './model';
import './outreach.css';

// Event.date is a start date. A second ISO date in extra means an inclusive end date.
function link(raw?: string) {
  if (!raw) return;
  try {
    if (raw.startsWith('https://')) return new URL(raw).href;
    if (raw.startsWith('/files/')) {
      const url = new URL(raw, location.origin);
      if (url.pathname.startsWith('/files/')) return url.pathname + url.search + url.hash;
    }
  } catch {
    return;
  }
}

const form = (action: string, id: string) => `/community/${action}?ref=${encodeURIComponent(id)}`;
const eventPath = (entry: Entry) => '/events/' + encodeURIComponent(entry.id);
const entries = (items: Entry[], kind: string) => items.filter((item) => item.kind === kind);

function Section({ title, children, id }: { title: string; children: ReactNode; id?: string }) {
  return (
    <section className="piece" id={id}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function Missing({ path, label }: { path: string; label: string }) {
  return (
    <div className="outreach stack">
      <p>这条内容暂未公开，或地址有误。</p>
      <div>
        <a className="btn ink" href={path}>
          返回{label}
        </a>
      </div>
    </div>
  );
}

function FileLink({ url, children }: { url?: string; children: ReactNode }) {
  const href = link(url);
  return href ? (
    <a className="out-link" href={href}>
      {children}
      <ArrowUpRight aria-hidden size={20} />
    </a>
  ) : null;
}

function Artwork({ item }: { item: Entry }) {
  const src = link(item.image);
  return src ? <img className="out-art" src={src} alt={item.title} loading="lazy" /> : null;
}

// All calendar keys are civil dates in the team's time zone.
const dayFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' });
function isoDate(date?: string) {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
  const parsed = new Date(date);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().startsWith(date) ? date : '';
}
const dateOf = (event: Entry) => isoDate(event.date);
function endOf(event: Entry) {
  const start = dateOf(event);
  const end = isoDate(event.extra);
  return start && end > start ? end : start;
}
function EventDate({ event }: { event: Entry }) {
  const start = dateOf(event);
  const end = endOf(event);
  return (
    <span>
      {start ? <time dateTime={start}>{start}</time> : '日期待公布'}
      {end !== start ? (
        <>
          {' '}
          至 <time dateTime={end}>{end}</time>
        </>
      ) : (
        event.extra && !isoDate(event.extra) && '　' + event.extra
      )}
    </span>
  );
}
function registration(event: Entry, today: string) {
  const start = dateOf(event);
  if (start && endOf(event) < today) return '已结束';
  // The community form accepts sign-ups through the start date.
  if (start && start < today) return '进行中';
  if (event.category === '比赛' && !event.open && start) return start > today ? '即将举行' : '进行中';
  return event.open ? '报名开放' : '未开放报名';
}

function calendarQuery(month: string, day: string) {
  return '?month=' + month + (day ? '&day=' + day : '');
}
function calendarChoice() {
  const params = new URLSearchParams(location.search);
  const raw = params.get('month') ?? '';
  const month = /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(raw) ? raw : '';
  const day = isoDate(params.get('day') ?? '');
  return { month, day: month && day.startsWith(month) ? day : '' };
}
function Agenda({ events, today, query = '' }: { events: Entry[]; today: string; query?: string }) {
  return (
    <ul className="out-list">
      {events.map((event) => {
        const date = dateOf(event);
        const status = registration(event, today);
        return (
          <li key={event.id}>
            <a className="out-event" href={eventPath(event) + query}>
              <span>
                {date && <EventDate event={event} />}
                {date && event.category && ' · '}
                {event.category}
                <strong>{event.title}</strong>
                {!date && event.extra}
              </span>
              <span className="out-status" data-open={status === '报名开放'}>
                {status}
              </span>
              <ArrowRight aria-hidden />
            </a>
          </li>
        );
      })}
    </ul>
  );
}

function Calendar({ events, today }: { events: Entry[]; today: string }) {
  const current = today.slice(0, 7);
  const [choice, select] = useState(calendarChoice);
  const month = choice.month || current;
  const plan = useRef<HTMLDivElement>(null);
  const jump = useRef(false);
  function choose(nextMonth: string, nextDay = '') {
    jump.current = !!nextDay;
    select({ month: nextMonth, day: nextDay });
    history.replaceState(history.state, '', '/events' + calendarQuery(nextMonth, nextDay));
  }
  useLayoutEffect(() => {
    if (!jump.current) return;
    jump.current = false;
    if (matchMedia('(max-width:760px)').matches) plan.current?.scrollIntoView({ block: 'nearest' });
  }, [choice]);
  const dated = events.filter((event) => dateOf(event));
  const pending = events.filter((event) => !dateOf(event));
  const scheduled = dated.filter(
    (event) => dateOf(event).slice(0, 7) <= month && endOf(event).slice(0, 7) >= month,
  );
  const daily = choice.day
    ? scheduled.filter((item) => dateOf(item) <= choice.day && endOf(item) >= choice.day)
    : [];
  const day = daily.length ? choice.day : '';
  const query = calendarQuery(month, day);
  const months = [
    ...new Set([
      current,
      month,
      ...dated.flatMap((event) => [dateOf(event).slice(0, 7), endOf(event).slice(0, 7)]),
    ]),
  ].sort();
  const [year, m] = month.split('-').map(Number);
  const first = (new Date(year, m - 1, 1).getDay() + 6) % 7;
  const count = new Date(year, m, 0).getDate();
  function step(delta: number) {
    choose(dayFormat.format(new Date(Date.UTC(year, m - 1 + delta, 1))).slice(0, 7));
  }
  const others = dated.filter((event) => !scheduled.includes(event));
  const future = others.filter((event) => endOf(event) >= today);
  const past = others.filter((event) => endOf(event) < today).reverse();
  return (
    <>
      <section className="piece">
        <div className="split">
          <h2>按月查看</h2>
          <a href={form('workshop', 'events')}>
            邀请我们开展讲座 <ArrowRight aria-hidden />
          </a>
        </div>
        <div className="out-calendar">
          <div className="out-month">
            <div className="out-controls">
              <button
                disabled={month === '1000-01'}
                onClick={() => step(-1)}
                type="button"
                aria-label="上个月"
              >
                <ChevronLeft aria-hidden />
              </button>
              <select
                value={month}
                onChange={(e) => choose(e.target.value)}
                aria-label="跳到有活动的月份或本月"
              >
                {months.map((key) => (
                  <option key={key} value={key}>
                    {key.replace('-', ' 年 ')} 月
                  </option>
                ))}
              </select>
              <button
                disabled={month === '9999-12'}
                onClick={() => step(1)}
                type="button"
                aria-label="下个月"
              >
                <ChevronRight aria-hidden />
              </button>
            </div>
            <div className="out-days">
              {Array.from('一二三四五六日', (day) => (
                <b key={day} aria-hidden>
                  {day}
                </b>
              ))}
              {Array.from({ length: count }, (_, i) => {
                const date = month + '-' + String(i + 1).padStart(2, '0');
                const matches = scheduled.filter((item) => dateOf(item) <= date && endOf(item) >= date);
                const props = {
                  style: i === 0 ? { gridColumnStart: first + 1 } : undefined,
                  'aria-current': date === today ? ('date' as const) : undefined,
                };
                return matches.length ? (
                  <button
                    type="button"
                    {...props}
                    key={date}
                    aria-pressed={date === day}
                    onClick={() => choose(month, day === date ? '' : date)}
                    aria-controls="month-plan"
                    aria-label={date + ' ' + matches.map((item) => item.title).join('、')}
                  >
                    {i + 1}
                  </button>
                ) : (
                  <span {...props} key={date}>
                    {i + 1}
                  </span>
                );
              })}
            </div>
            <div className="out-clock">
              <span>北京时间</span>
              <button type="button" onClick={() => choose(current)}>
                回到本月
              </button>
            </div>
          </div>
          <div className="out-plan">
            <div ref={plan} id="month-plan" aria-live="polite">
              <div className="out-plan-title">
                <h3>
                  {year} 年 {m} 月{day && ' ' + Number(day.slice(-2)) + ' 日'}
                </h3>
                {day && (
                  <button type="button" onClick={() => choose(month)}>
                    显示整月
                  </button>
                )}
              </div>
              {scheduled.length ? (
                <Agenda events={day ? daily : scheduled} today={today} query={query} />
              ) : (
                <p>这个月还没有公布日程。</p>
              )}
            </div>
            {!!pending.length && (
              <div>
                <h3>日期待公布</h3>
                <Agenda events={pending} today={today} query={query} />
              </div>
            )}
          </div>
        </div>
      </section>
      {!!future.length && (
        <Section title="其他即将举行的活动">
          <Agenda events={future} today={today} query={query} />
        </Section>
      )}
      {!!past.length && (
        <Section title="往期活动">
          <Agenda events={past} today={today} query={query} />
        </Section>
      )}
    </>
  );
}

function EventCode({ event }: { event: Entry }) {
  const modal = useRef<HTMLDialogElement>(null);
  const url = location.origin + eventPath(event);
  const code = (
    <QRCodeSVG value={url} title={event.title + '活动页二维码'} level="M" marginSize={4} size={196} />
  );
  return (
    <div className="out-code">
      <button type="button" onClick={() => modal.current?.showModal()}>
        {code}
        <span>
          <Maximize aria-hidden size={18} /> 放大二维码
        </span>
      </button>
      <dialog ref={modal} aria-labelledby="out-code-title">
        <div className="out-projection">
          <div className="split">
            <h2 id="out-code-title">{event.title}</h2>
            <button type="button" className="btn outline" onClick={() => modal.current?.close()}>
              <X aria-hidden />
              关闭
            </button>
          </div>
          {code}
          <a className="out-link" href={url}>
            {url}
          </a>
        </div>
      </dialog>
    </div>
  );
}

function LessonLinks({ list, path }: { list: Entry[]; path: string }) {
  return (
    <ul className="out-list">
      {list.map((item) => (
        <li key={item.id}>
          <a className="out-link" href={link(item.url) || path + '/' + encodeURIComponent(item.id)}>
            {item.title}
            <ArrowUpRight aria-hidden size={20} />
          </a>
        </li>
      ))}
    </ul>
  );
}

export function Events({ items, slug }: PageProps) {
  const today = dayFormat.format(new Date());
  const events = entries(items, 'event').sort((a, b) => dateOf(a).localeCompare(dateOf(b)));
  if (!slug)
    return (
      <div className="outreach">
        <Calendar events={events} today={today} />
      </div>
    );
  const next = events.filter((event) => endOf(event) >= today && event.id !== slug).slice(0, 3);
  const upcoming = !!next.length && (
    <Section title="接下来的活动">
      <Agenda events={next} today={today} />
    </Section>
  );
  const event = events.find((item) => item.id === slug);
  const { month, day } = calendarChoice();
  if (!event) return <Missing path="/events" label="活动日历" />;
  const related = items.filter((item) => item.related === slug || event.related === item.id);
  const resources = entries(related, 'resource');
  const videos = entries(related, 'video');
  const race = event.category === '比赛';
  const season = related.find((item) => item.kind === 'season');
  const status = registration(event, today);
  return (
    <div className="outreach">
      <section className="piece out-ticket">
        <div className="stack">
          <a className="out-link" href={returnUrl('/events' + (month ? calendarQuery(month, day) : ''))}>
            <ChevronLeft aria-hidden />
            活动日历
          </a>
          <h2>{event.title}</h2>
          <div className="row">
            {event.category && <strong>{event.category}</strong>}
            <EventDate event={event} />
          </div>
          {!!event.tags?.length && <p>适合年级　{event.tags.join('、')}</p>}
          {event.body && <p>{event.body}</p>}
          <div className="row">
            {status === '报名开放' ? (
              <a className="btn" href={form('event', event.id)}>
                报名参加 <ArrowRight aria-hidden />
              </a>
            ) : (
              <strong>{status}</strong>
            )}
            {race && <FileLink url={event.url}>查看官方赛事页</FileLink>}
            {season && (
              <a className="out-link" href={'/seasons/' + encodeURIComponent(season.id)}>
                {season.title} 赛季档案
              </a>
            )}
            <a className="out-link" href={form('question', event.id)}>
              咨询活动
            </a>
          </div>
        </div>
        <EventCode event={event} />
      </section>
      <Artwork item={event} />
      {(!race || !!resources.length || !!videos.length) && (
        <div className="out-lessons">
          <Section title={race ? '赛事资料' : '课后资料'}>
            {!race && <FileLink url={event.url}>打开课件</FileLink>}
            {resources.length ? (
              <LessonLinks list={resources} path="/resources" />
            ) : (
              (!link(event.url) || race) && (
                <p>
                  资料暂未发布。
                  <a className="out-link" href="/resources">
                    浏览资源库
                  </a>
                </p>
              )
            )}
          </Section>
          <Section title="相关视频">
            {videos.length ? (
              <LessonLinks list={videos} path="/media" />
            ) : (
              <p>
                暂无关联视频。
                <a className="out-link" href="/media">
                  查看机器人演示与视频
                </a>
              </p>
            )}
          </Section>
        </div>
      )}
      {upcoming || (
        <Section title="下一次活动">
          <p>
            后续日期还未公布。
            <a className="out-link" href="/events">
              查看所有活动
            </a>
          </p>
        </Section>
      )}
    </div>
  );
}

function PartnerLocation({ item }: { item: Entry }) {
  // Optional longitude and latitude of a public institution, in that order.
  const [lon, lat] = (item.tags ?? []).map((value) => (value.trim() ? Number(value) : NaN));
  if (!(Math.abs(lon) <= 180 && Math.abs(lat) <= 90)) return null;
  return (
    <FileLink url={`https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=13/${lat}/${lon}`}>
      在地图上查看{item.title}
    </FileLink>
  );
}

function Directory({ list }: { list: Entry[] }) {
  return (
    <ul className="out-list">
      {list.map((item) => {
        const { kind, id, title, category, body, extra, tags, url } = item;
        return (
          <li key={id} className="out-record">
            <Artwork item={item} />
            <div>
              {(category || item.date) && <p>{[category, item.date].filter(Boolean).join(' · ')}</p>}
              <h3>{title}</h3>
              {kind === 'workshop' && <p>适合年级　{tags?.join('、') || '请联系战队确认'}</p>}
              {body && <p>{body}</p>}
              {extra && kind !== 'partner' && <p>{extra}</p>}
              <div className="row">
                <FileLink url={url}>
                  {kind === 'kit'
                    ? '获取素材'
                    : kind === 'press'
                      ? '阅读原文'
                      : kind === 'friend'
                        ? '访问战队官网'
                        : '查看详情'}
                </FileLink>
                {kind === 'partner' && <PartnerLocation item={item} />}
              </div>
            </div>
            {kind === 'need' && (
              <a className="btn outline" href={form('sponsor', id)}>
                支持这项需求
              </a>
            )}
            {kind === 'workshop' && (
              <a className="btn outline" href={form('workshop', id)}>
                邀请讲座
              </a>
            )}
            {kind === 'contact' && (
              <a className="btn outline" href={form('message', id)}>
                联系{title}
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}

function PartnerMap({ list, team }: { list: Entry[]; team: string }) {
  const regions = new Map<string, Entry[]>();
  for (const item of list) {
    const region = item.extra?.trim() || '其他地区';
    const members = regions.get(region) ?? [];
    members.push(item);
    regions.set(region, members);
  }
  return (
    <div className="out-network">
      <div className="out-hub">
        <img src={useContext(LogoContext)} alt="" />#{team}
      </div>
      <div>
        {Array.from(regions, ([region, members]) => (
          <div key={region} className="out-region">
            <strong>{region}</strong>
            <Directory list={members} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function Support({ items, slug, team }: PageProps) {
  const workshops = entries(items, 'workshop');
  const needs = entries(items, 'need');
  const contacts = entries(items, 'contact');
  const partners = entries(items, 'partner');
  const friends = entries(items, 'friend');
  if (slug) {
    const item = [...workshops, ...needs, ...contacts, ...partners, ...friends].find(
      (item) => item.id === slug,
    );
    if (!item) return <Missing path="/support" label="支持我们" />;
    return (
      <div className="outreach stack">
        <a className="out-link" href="/support">
          <ChevronLeft aria-hidden />
          支持我们
        </a>
        {item.kind === 'partner' ? <PartnerMap list={[item]} team={team} /> : <Directory list={[item]} />}
      </div>
    );
  }
  const paths = [
    ['学生', '加入 ' + team, form('join', 'support')],
    ['老师', '邀请我们开展讲座', '#out-workshops'],
    ['企业', '了解队伍需求', '#out-needs'],
  ];
  return (
    <div className="outreach">
      <div className="piece out-paths">
        {paths.map(([role, label, href]) => (
          <a key={role} href={href}>
            <span>我是{role}</span>
            <strong>
              {label}
              <ArrowRight aria-hidden />
            </strong>
          </a>
        ))}
      </div>
      <Section title="校园讲座" id="out-workshops">
        {workshops.length ? (
          <Directory list={workshops} />
        ) : (
          <p className="copy">
            还没有公布课程适合的年级。邀请时请告诉我们学生的年级、接触机器人的经历和想了解的主题。
          </p>
        )}
        <div className="row">
          <a className="btn" href={form('workshop', 'support')}>
            邀请我们开展讲座 <ArrowRight aria-hidden />
          </a>
          <a className="out-link" href="/events">
            浏览活动与课后资料
          </a>
        </div>
      </Section>
      <Section title="队伍需求" id="out-needs">
        {needs.length ? (
          <Directory list={needs} />
        ) : (
          <p className="copy">
            具体清单尚未公布。如果您能提供零件、材料或经费支持，欢迎先与我们沟通用途和合作方式。
          </p>
        )}
        <div className="row">
          <a className="btn ink" href={form('sponsor', 'support')}>
            洽谈赞助 <ArrowRight aria-hidden />
          </a>
          <a className="out-link" href="/brand/proposal">
            查看赞助方案草案
          </a>
        </div>
      </Section>
      <Section title="联系我们">
        {contacts.length > 0 && <Directory list={contacts} />}
        <div className="row">
          <a className="btn ink" href={form('message', 'support')}>
            给战队留言
          </a>
          <a className="btn outline" href={form('partner', 'support')}>
            申请校际或战队合作
          </a>
          <a className="out-link" href={form('feedback', 'support')}>
            反馈网站问题
          </a>
        </div>
      </Section>
      <Section title="赞助商与合作伙伴地图">
        {partners.length ? (
          <PartnerMap list={partners} team={team} />
        ) : (
          <p>
            暂无公开的合作名单。
            <a className="out-link" href={form('partner', 'partners')}>
              介绍合作计划
            </a>
          </p>
        )}
      </Section>
      <Section title="战队友链">
        {friends.length > 0 && <Directory list={friends} />}
        <a className="out-link" href={form('partner', 'friends')}>
          推荐战队官网 <ArrowRight aria-hidden />
        </a>
      </Section>
    </div>
  );
}

function Proposal({ items, team, name, slug }: PageProps) {
  const draft = entries(items, 'proposal').find((item) => item.id === slug) ?? entries(items, 'proposal')[0];
  const needs = entries(items, 'need');
  const title = (draft?.title || '赞助合作方案') + '（草案）';
  const href = form('sponsor', draft?.id || 'proposal');
  const contact = location.origin + href;
  const sections = [
    [
      '合作意向',
      draft?.body ||
        '欢迎企业和机构支持学生参与机器人设计、制作和测试。我们希望先一起选定一个具体项目，再确认支持方式和完成时间。',
    ],
    [
      '支持方向',
      needs.length
        ? needs.map((item) => [item.title, item.body, item.extra].filter(Boolean).join(' · ')).join('\n')
        : '具体需求待双方确认。可以先讨论零件的规格和适配性、材料的用途，或经费支持的范围。',
    ],
    [
      '如何开展合作',
      '请说明可提供的资源、时间和使用条件。双方共同确认项目目标、交付方式、负责人及回顾进度的时间。',
    ],
    [
      '成果与署名',
      draft?.extra ||
        '建议以项目记录、演示或测试结果回顾支持的效果。公开名称、标志、照片和成果前，双方另行确认使用范围。',
    ],
    ['联系战队', contact],
  ];
  const note = '本草案仅供讨论，具体金额、权益及履行条件以双方书面约定为准。';
  const text = [title, name + ' · FTC #' + team, ...sections.map((parts) => parts.join('\n')), note].join(
    '\n\n',
  );
  return (
    <div className="outreach stack">
      <div className="row">
        <a className="out-link" href="/brand">
          <ChevronLeft aria-hidden />
          品牌与媒体
        </a>
        <a
          className="btn ink"
          href={'data:text/plain;charset=utf-8,%EF%BB%BF' + encodeURIComponent(text)}
          download={'FTC-' + team + '-赞助方案草案.txt'}
        >
          下载草案（TXT）
          <Download aria-hidden />
        </a>
        <button type="button" className="btn outline" onClick={() => window.print()}>
          打印或存为 PDF <Printer aria-hidden />
        </button>
      </div>
      <article className="out-proposal">
        <strong>
          {name} · FTC #{team}
        </strong>
        <h2>{title}</h2>
        {sections.map(([label, body]) => (
          <div key={label}>
            <h3>{label}</h3>
            <p>
              {body === contact ? (
                <a className="out-link" href={href}>
                  {contact}
                </a>
              ) : (
                body
              )}
            </p>
          </div>
        ))}
        <p>{note}</p>
      </article>
      <div className="row">
        <a className="btn" href={href}>
          洽谈赞助 <ArrowRight aria-hidden />
        </a>
        <FileLink url={draft?.url}>查看随附文件</FileLink>
      </div>
    </div>
  );
}

function Concept({ item, team }: { item: Entry; team: string }) {
  const logo = useContext(LogoContext);
  if (link(item.image)) return <Artwork item={item} />;
  const shirt = item.category === '队服';
  const pin = item.category === '徽章';
  return (
    <svg viewBox="0 0 300 200" className="out-concept" role="img" aria-label={item.title + '队标应用示意'}>
      {shirt ? (
        <g>
          <path
            d="M121 18Q150 36 179 18L212 28L250 75L216 99L201 82V185H99V82L84 99L50 75L88 28Z"
            fill="var(--dark)"
          />
          <path
            d="M121 18Q150 65 179 18M56 70L88 92M244 70L212 92"
            fill="none"
            stroke="var(--fire)"
            strokeWidth="5"
          />
          <image href={logo} x="116" y="57" width="68" height="51" />
          <text x="150" y="143" textAnchor="middle" fill="white" fontSize="35">
            {team}
          </text>
        </g>
      ) : (
        <g transform="rotate(-10 150 100)">
          {pin ? (
            <>
              <circle cx="150" cy="100" r="81" fill="var(--dark)" stroke="white" strokeWidth="6" />
              <circle cx="150" cy="100" r="71" fill="none" stroke="var(--fire)" strokeWidth="3" />
              <image href={logo} x="95" y="59" width="110" height="82" />
            </>
          ) : (
            <>
              <path d="M42 54H262L247 146H27Z" fill="var(--dark)" stroke="white" strokeWidth="8" />
              <image href={logo} x="52" y="70" width="80" height="60" />
              <text x="138" y="120" fill="white" fontSize="61">
                {team}
              </text>
            </>
          )}
        </g>
      )}
    </svg>
  );
}

function Merchandise({ list, team }: { list: Entry[]; team: string }) {
  return (
    <Section title="战队周边">
      <p className="copy">仅供展示和咨询，不提供下单或付款。</p>
      <ul className="out-merch">
        {list.map((item) => (
          <li key={item.id}>
            <Concept item={item} team={team} />
            <h3>
              {item.title}
              {!link(item.image) && ' · 概念示意'}
            </h3>
            {item.body && <p>{item.body}</p>}
            {item.extra && <p>{item.extra}</p>}
            <a className="out-link" href={form('merch', item.id)}>
              咨询{item.title} <ArrowRight aria-hidden />
            </a>
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function BrandPage(props: PageProps) {
  const { items, slug, team, name } = props;
  const logo = useContext(LogoContext);
  const kit = entries(items, 'kit');
  const press = entries(items, 'press').sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const merch = entries(items, 'merch');
  if (slug === 'proposal' || items.some((item) => item.kind === 'proposal' && item.id === slug))
    return <Proposal {...props} />;
  if (slug) {
    const item = [...kit, ...press, ...merch].find((item) => item.id === slug);
    if (!item) return <Missing path="/brand" label="品牌与媒体" />;
    return (
      <div className="outreach">
        <a className="out-link" href="/brand">
          <ChevronLeft aria-hidden />
          品牌与媒体
        </a>
        {item.kind === 'merch' ? <Merchandise list={[item]} team={team} /> : <Directory list={[item]} />}
      </div>
    );
  }
  return (
    <div className="outreach">
      <section className="piece out-kit">
        <div className="out-lockup">
          <img src={logo} alt={name + ' 队标'} />
          <strong>FTC #{team}</strong>
        </div>
        <div className="stack">
          <h2>媒体资料包</h2>
          <h3>{name}</h3>
          <p>建议使用深色背景，保持队标原始比例，四周留白。使用前请联系战队确认授权范围。</p>
          <div className="row out-colors">
            <span>#0B0D11</span>
            <span>#FF422E</span>
            <span>#FFFFFF</span>
          </div>
          <div className="row">
            <a
              className="btn"
              download={'FTC-' + team + '-logo.' + (logo.split('.').pop()?.split('?')[0] || 'png')}
              href={logo}
            >
              下载队标
              <Download aria-hidden />
            </a>
            <a className="out-link" href={form('message', 'kit')}>
              索取授权照片及宣传素材
            </a>
          </div>
        </div>
      </section>
      {!!kit.length && (
        <Section title="照片与宣传素材">
          <Directory list={kit} />
        </Section>
      )}
      <Section title="赞助合作方案">
        <p className="copy">草案列出支持方向、合作步骤和成果署名建议，可下载文本或打印为 PDF。</p>
        <div className="row">
          <a className="btn ink" href="/brand/proposal">
            查看与下载草案 <ArrowRight aria-hidden />
          </a>
          <a className="out-link" href={form('sponsor', 'brand')}>
            联系战队洽谈赞助
          </a>
        </div>
      </Section>
      {!!merch.length && <Merchandise list={merch} team={team} />}
      <Section title="公众号与媒体报道">
        {press.length ? <Directory list={press} /> : <p>暂未收录公开报道。</p>}
        <div className="row">
          <a className="out-link" href={form('message', 'press')}>
            联系采访 <ArrowRight aria-hidden />
          </a>
          <a className="out-link" href="/news">
            阅读战队新闻
          </a>
        </div>
      </Section>
    </div>
  );
}
