import { useState } from 'react';
import { ArrowRight, ArrowUpRight, CalendarDays, ChevronLeft, ChevronRight, Newspaper } from 'lucide-react';
import { Memories } from './library';
import { pages } from './schema';
import { SectionIcon } from './sectionIcon';
import type { Entry, PageProps } from './model';
import './front.css';

type Front = PageProps & { visible: string[] };
const byDate = (a: Entry, b: Entry) => (b.date || '').localeCompare(a.date || '');
const dateKey = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' });

export function Dispatch({ items, visible }: Pick<Front, 'items' | 'visible'>) {
  const [index, select] = useState(0);
  const today = dateKey.format(new Date());
  const events = visible.includes('events')
    ? items
        .filter((i) => i.kind === 'event' && i.date && i.date >= today)
        .sort((a, b) => byDate(b, a))
        .slice(0, 1)
    : [];
  const news = visible.includes('news')
    ? items
        .filter((i) => i.kind === 'news')
        .sort(byDate)
        .slice(0, 3)
    : [];
  const set = [...events, ...news];
  if (!set.length) return null;
  const current = set[index % set.length];
  const event = current.kind === 'event';
  const Glyph = event ? CalendarDays : Newspaper;
  const move = (step: number) => select((i) => (i + step + set.length) % set.length);
  return (
    <section className="dispatch" aria-label="最新日程与新闻">
      <div aria-live="polite" aria-atomic="true">
        <a href={(event ? '/events/' : '/news/') + encodeURIComponent(current.id)} key={current.id}>
          <span className="dispatch-type">
            <Glyph size={20} aria-hidden />
            {event ? '下一场' + (current.category || '活动') : '战队动态'}
          </span>
          {current.date && <time dateTime={current.date}>{current.date.replaceAll('-', '.')}</time>}
          <strong>{current.title}</strong>
          <ArrowUpRight size={21} aria-hidden />
        </a>
      </div>
      {set.length > 1 && (
        <div className="dispatch-pages">
          <button aria-label="上一条动态" onClick={() => move(-1)}>
            <ChevronLeft aria-hidden />
          </button>
          <span aria-label={`第 ${index + 1} 条，共 ${set.length} 条`}>
            {index + 1} / {set.length}
          </span>
          <button aria-label="下一条动态" onClick={() => move(1)}>
            <ChevronRight aria-hidden />
          </button>
        </div>
      )}
    </section>
  );
}

function SeasonsPreview({ items }: Pick<Front, 'items'>) {
  const seasons = items
    .filter((i) => i.kind === 'season')
    .sort((a, b) => (b.category || '').localeCompare(a.category || ''));
  const [id, choose] = useState('');
  const season = seasons.find((s) => s.id === id) ?? seasons[0];
  if (!season) return null;
  const robots = items.filter((i) => i.related === season.id && i.kind === 'robot');
  const results = items.filter((i) => i.related === season.id && i.kind === 'result');
  return (
    <section className="season-index">
      <h2>赛季档案</h2>
      {seasons.length > 1 && (
        <div role="group" aria-label="选择赛季" className="segments">
          {seasons.map((s) => (
            <button key={s.id} aria-pressed={s.id === season.id} onClick={() => choose(s.id)}>
              {s.category || s.title}
            </button>
          ))}
        </div>
      )}
      <a href={'/seasons/' + encodeURIComponent(season.id)} className="season-view" aria-live="polite">
        <div key={season.id}>
          <strong>{season.title}</strong>
          {!!robots.length && <p>{robots.map((r) => r.title).join('　/　')}</p>}
          <span>
            {results.length ? results.length + ' 场赛事' : '查看赛季记录'}
            <ArrowRight aria-hidden />
          </span>
        </div>
        {season.image && <img src={season.image} loading="lazy" alt="" />}
      </a>
    </section>
  );
}

export function FrontPage(props: Front) {
  const { items, sections, visible } = props;
  const picks = items
    .filter((i) => i.kind === 'news')
    .sort(byDate)
    .slice(0, 3);
  const tool = items.find((i) => i.kind === 'tool');
  const navigation = visible.filter(
    (id) =>
      !['news', 'seasons', 'resources', 'tool'].includes(id) ||
      (id === 'tool' && !tool) ||
      (id === 'seasons' && !items.some((i) => i.kind === 'season')) ||
      (id === 'news' && !picks.length),
  );
  return (
    <div id="feed" className="wrap front">
      <div className="front-lead">
        {visible.includes('seasons') && <SeasonsPreview items={items} />}
        {visible.includes('news') && !!picks.length && (
          <section className="bulletins">
            <div className="split">
              <h2>战队动态</h2>
              <a href="/news">
                全部新闻 <ArrowRight aria-hidden />
              </a>
            </div>
            {picks.map((i) => (
              <a className="story" key={i.id} href={'/news/' + encodeURIComponent(i.id)}>
                {i.image && <img src={i.image} loading="lazy" alt="" />}
                <div>
                  <span>
                    {[i.date, i.category, ...(i.tags ?? []).slice(0, 2)].filter(Boolean).join('　/　')}
                  </span>
                  <h3>{i.title}</h3>
                </div>
                <ArrowUpRight aria-hidden />
              </a>
            ))}
          </section>
        )}
      </div>
      {visible.includes('media') && <Memories {...props} />}
      {visible.includes('resources') && (
        <section className="home-shelf">
          <div className="split">
            <h2>资料分享</h2>
            <a href="/resources">
              全部资料 <ArrowRight aria-hidden />
            </a>
          </div>
          <div className="shelf-links">
            {sections?.map((d) => (
              <a key={d.id} href={'/resources?section=' + encodeURIComponent(d.id)}>
                <SectionIcon id={d.id} size={32} />
                <strong>{d.name}</strong>
                <ArrowUpRight aria-hidden />
              </a>
            ))}
          </div>
        </section>
      )}
      {visible.includes('tool') && tool && (
        <a href="/tool" className="port-call">
          <div>
            <h2>{tool.title}</h2>
            {tool.body && <p>{tool.body}</p>}
          </div>
          {tool.id === 'rubber-band' && (
            <svg className="belt-sketch" viewBox="0 0 360 154" aria-hidden="true">
              <g fill="none" stroke="currentColor">
                <path
                  d="M77 13 291 34A43.2 43.2 0 0 1 291 120L77 141A64.3 64.3 0 1 1 77 13Z"
                  stroke="var(--fire)"
                  strokeWidth="8"
                />
                {[
                  [71, 60],
                  [287, 39],
                ].map(([x, r]) => (
                  <g key={x} transform={'translate(' + x + ' 77)'}>
                    <circle r={r} />
                    <circle r={r * 0.83} />
                    <circle r={r * 0.46} />
                    <circle r="9" />
                    {Array.from({ length: 8 }, (_, j) => (
                      <circle key={j} transform={'rotate(' + j * 45 + ')'} cx={r * 0.65} r={r * 0.085} />
                    ))}
                  </g>
                ))}
                <path d="M0 77H360M71 2v150M287 25v103" strokeDasharray="7 3 1 3" />
              </g>
            </svg>
          )}
          <ArrowUpRight size={36} aria-hidden />
        </a>
      )}
      {!!navigation.length && (
        <section className="front-more">
          <h2>探索战队</h2>
          <div className="port-directory">
            {navigation.map((id) => (
              <a key={id} href={'/' + id}>
                {pages[id]} <ArrowUpRight aria-hidden />
              </a>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
