import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { useIon } from './appearance';

// Project dust moving around a tilted orbit. The near side crosses the core.
function animate(canvas: HTMLCanvasElement, ion: boolean) {
  const hero = canvas.closest<HTMLElement>('.machine-cover');
  const ctx = canvas.getContext('2d');
  if (!hero || !ctx) return;
  const art = hero.querySelector<HTMLImageElement>('.universe')!;
  const dust = Array.from({ length: 148 }, (_, i) => ({
    r: 150 + ((i * 131.5) % 380),
    phase: i * 2.4,
    offset: Math.sin(i * 24.4) * ((i * 73) % 31),
    speed: 0.24 + 0.68 * (1 - ((i * 131.5) % 380) / 380),
  }));
  let frame = 0,
    last = 0,
    time = 0,
    targetX = 0,
    targetY = 0,
    x = 0,
    y = 0,
    pulse = 0,
    scroll = 0,
    inView = false;
  const events = new AbortController();
  const opts = { signal: events.signal, passive: true };
  function resize() {
    const size = Math.min(1600, Math.round(canvas.clientWidth * devicePixelRatio));
    canvas.width = canvas.height = size;
    ctx!.setTransform(size / 1000, 0, 0, size / 1000, 0, 0);
  }
  function progress() {
    scroll = Math.min(1, Math.max(0, -hero!.getBoundingClientRect().top / hero!.offsetHeight));
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  hero.addEventListener(
    'pointermove',
    (event) => {
      if (event.pointerType === 'touch') return;
      const b = hero.getBoundingClientRect();
      targetX = (18 * (event.clientX - b.left)) / b.width - 9;
      targetY = (16 * (event.clientY - b.top)) / b.height - 8;
    },
    opts,
  );
  hero.addEventListener(
    'pointerleave',
    () => {
      targetX = targetY = 0;
    },
    opts,
  );
  hero.addEventListener(
    'pointerdown',
    (event) => {
      const b = canvas.getBoundingClientRect();
      if (
        Math.hypot(event.clientX - b.left - 0.476 * b.width, event.clientY - b.top - 0.495 * b.width) <
        0.42 * b.width
      )
        pulse = 1;
    },
    opts,
  );
  window.addEventListener('scroll', progress, opts);
  function draw(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt * (1 + pulse * 4);
    pulse = Math.max(0, pulse - dt * 0.95);
    x += (targetX - x) * dt * 5;
    y += (targetY + scroll * 40 - y) * dt * 5;
    canvas.style.translate = art.style.translate = x.toFixed(2) + 'px ' + y.toFixed(2) + 'px';
    ctx!.clearRect(0, 0, 1000, 1000);
    ctx!.save();
    ctx!.translate(ion ? 500 : 476, ion ? 500 : 495);
    ctx!.rotate(-0.404);
    ctx!.lineCap = 'round';
    ctx!.strokeStyle = ion ? '#ddff87' : '#ffbf72';
    for (const particle of dust) {
      const { r, phase, offset, speed } = particle;
      const a = phase + time * speed,
        depth = Math.sin(a);
      const u = r * Math.cos(a),
        v = (ion ? -0.23 : -0.115) * r * depth + offset;
      if ((ion || depth > 0) && Math.hypot(u, v) < 148) continue;
      ctx!.globalAlpha = (0.4 + 0.24 * Math.sin(time * 2 + phase) + pulse * 0.35) * (depth > 0 ? 0.5 : 1);
      ctx!.lineWidth = 1.2 + speed;
      ctx!.beginPath();
      ctx!.moveTo(u, v);
      ctx!.lineTo(u + depth * (6 + pulse * 34), v + Math.cos(a) * (1 + pulse * 4));
      ctx!.stroke();
    }
    if (pulse) {
      ctx!.globalAlpha = pulse * 0.84;
      ctx!.lineWidth = 2 * pulse;
      ctx!.beginPath();
      ctx!.arc(0, 0, 146 + 315 * (1 - pulse), 0, Math.PI * 2);
      ctx!.stroke();
    }
    ctx!.restore();
    frame = requestAnimationFrame(draw);
  }
  function sync() {
    cancelAnimationFrame(frame);
    if (inView && !document.hidden) {
      progress();
      last = performance.now();
      frame = requestAnimationFrame(draw);
    }
  }
  const visibility = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    sync();
  });
  visibility.observe(hero);
  document.addEventListener('visibilitychange', sync, opts);
  return () => {
    cancelAnimationFrame(frame);
    visibility.disconnect();
    observer.disconnect();
    events.abort();
    art.style.translate = '';
    canvas.style.translate = '';
    ctx.clearRect(0, 0, 1000, 1000);
  };
}

export function OrbitMotion() {
  const ref = useRef<HTMLCanvasElement>(null);
  const ion = useIon();
  const [paused, pause] = useState(false);
  const [reduced, reduce] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => reduce(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    if (!paused && !reduced && ref.current) return animate(ref.current, ion);
  }, [ion, paused, reduced]);
  if (reduced) return null;
  return (
    <>
      <canvas className="particles" aria-hidden ref={ref} />
      <button
        className="motion-control"
        aria-label={paused ? '播放轨道动画' : '暂停轨道动画'}
        onClick={() => pause(!paused)}
      >
        {paused ? <Play size={18} /> : <Pause size={18} />}
      </button>
    </>
  );
}
