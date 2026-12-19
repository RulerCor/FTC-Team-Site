import { Fragment, type ReactNode, useLayoutEffect, useRef } from 'react';
import { ArrowDown, ArrowRight, ArrowUpRight } from 'lucide-react';
import { type Block, type Site } from './api';
import { Target } from './shell';
import { OrbitMotion } from './orbitMotion';

type Intro = { block: Block; site: Site; city?: string; dispatch?: ReactNode };

// The line box and the buttons below it stay put while the webfont loads.
// Fit an unusually wide team word at its natural aspect ratio, including fallback fonts.
function NameLine({ word }: { word: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const line = ref.current!;
    const wordElement = line.firstElementChild as HTMLElement;
    let live = true;
    function fit() {
      wordElement.style.fontSize = '';
      const ratio = line.clientWidth / wordElement.offsetWidth;
      if (ratio > 0 && ratio < 1) wordElement.style.fontSize = ratio + 'em';
    }
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(line);
    void document.fonts.ready.then(() => {
      if (live) fit();
    });
    document.fonts.addEventListener('loadingdone', fit);
    return () => {
      live = false;
      observer.disconnect();
      document.fonts.removeEventListener('loadingdone', fit);
    };
  }, []);
  return (
    <span ref={ref}>
      <b>{word}</b>
    </span>
  );
}

export function Hero({ block, site, city, dispatch }: Intro) {
  const heading = block.heading?.trim() ?? '';
  // Allow two short Latin words to share a baseline with the disc. Long editor titles wrap normally.
  const pair = /^([a-z]{1,11})\s+([a-z]{1,11})$/i.exec(heading);
  const photo = block.image;
  const extended = heading.length > 30;
  return (
    <section className={'hero ' + (photo ? 'photo-cover' : 'machine-cover')}>
      <div className="hero-view">
        {photo ? (
          <img
            fetchPriority="high"
            className="universe"
            style={
              photo.focus ? { objectPosition: `${photo.focus.x * 100}% ${photo.focus.y * 100}%` } : undefined
            }
            src={photo.url}
            alt={photo.alt}
          />
        ) : (
          <OrbitMotion />
        )}
        <div className="shade" aria-hidden />
        <div className="wrap cockpit">
          <div className="intro">
            <div className="identity">
              <span>FTC TEAM {site.site?.teamNumber && <b>#{site.site.teamNumber}</b>}</span>
              {city && <span>{city}</span>}
            </div>
            <h1 className={pair ? 'cosmic' : extended ? 'long-title' : undefined}>
              {pair ? (
                <>
                  <NameLine word={pair[1]} /> <NameLine word={pair[2]} />
                </>
              ) : extended ? (
                heading.split(/(?<=[a-z])(?=[A-Z])/).map((part, i) => (
                  <Fragment key={i}>
                    {i > 0 && <wbr />}
                    {part}
                  </Fragment>
                ))
              ) : (
                heading
              )}
            </h1>
            {block.body && (
              <p>
                {block.body.split(/(FIRST 科技挑战赛)/g).map((text, i) =>
                  i % 2 ? (
                    <span key={i} className="competition">
                      {text}
                    </span>
                  ) : (
                    text
                  ),
                )}
              </p>
            )}
            <div className="row actions">
              {block.buttons?.map((l, i) => (
                <Target key={i} link={l} className={'btn ' + (i ? 'glass' : 'signal')}>
                  {l.label}
                  {i ? <ArrowRight size={21} aria-hidden /> : <ArrowUpRight aria-hidden />}
                </Target>
              ))}
            </div>
          </div>
        </div>
        {photo?.credit && <span className="credit">{photo.credit}</span>}
      </div>
      <div className="flight wrap">
        {dispatch}
        <a href="#feed" className="further" aria-label="浏览下方内容">
          <span>向下浏览</span>
          <ArrowDown aria-hidden size={21} />
        </a>
      </div>
    </section>
  );
}
