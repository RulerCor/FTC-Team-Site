import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';

// The rotor tilts 34 degrees from the image plane. Keep its etched tracks
// concentric with the steel rim while the light moves independently.
function rotor(ctx: CanvasRenderingContext2D, t: number, power: number) {
  ctx.save();
  ctx.translate(500, 500);
  ctx.rotate(0.506);
  ctx.scale(0.83, 1);
  const arc = (r: number, start: number, length: number, width: number, color: string) => {
    ctx.beginPath();
    ctx.arc(0, 0, r, start, start + length);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
  };
  const turn = 2 * Math.PI;
  ctx.globalAlpha = 0.7;
  arc(405, 0, turn, 1, '#c0d3e173');
  ctx.setLineDash([1.35, 8]);
  arc(413, 0, turn, 8, '#ccd6ebaa');
  ctx.setLineDash([]);
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 3; i++) {
    const base = (i * turn) / 3;
    const lead = base + t * 0.19;
    const reverse = base - t * 0.37;
    arc(421, lead, 0.45, 3, '#ff381f');
    arc(421, lead + 0.49, 0.044, 3, '#fff2da');
    arc(396, reverse, 0.67, 1.5, '#ff5a2f');
    for (let j = 1; j <= 12; j++) {
      ctx.globalAlpha = j / 13;
      arc(404, reverse - 0.028 * j, 0.0285, 2.4 + power * 4, '#ff5326');
    }
    ctx.globalAlpha = 0.82;
    arc(404, reverse - 0.37, 0.035, 3, '#fff6cb');
    arc(430, lead + 0.58, 0.075, 8, '#fa3012');
  }
  ctx.restore();
}
function plasma(ctx: CanvasRenderingContext2D, t: number, power: number) {
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const stream = ctx.createLinearGradient(-500, 0, 500, 0);
  stream.addColorStop(0, '#ff290000');
  stream.addColorStop(0.4, '#ff5b1a');
  stream.addColorStop(0.55, '#ffcca5');
  stream.addColorStop(0.85, '#ff3518');
  stream.addColorStop(1, '#ff290000');
  ctx.strokeStyle = stream;
  for (let i = 0; i < 14; i++) {
    const phase = i * 2.399 + t * ((i % 3) + 1) * 0.55;
    const v = 44 + Math.sin(phase) * 9;
    ctx.globalAlpha = (0.15 + power * 0.4) * (0.5 + 0.5 * Math.cos(phase));
    ctx.lineWidth = i % 4 === 0 ? 6 : 1.4;
    ctx.beginPath();
    ctx.moveTo(-470, v - 42);
    ctx.quadraticCurveTo(0, v + 47, 470, v - 53);
    ctx.stroke();
  }
  const hot = ctx.createRadialGradient(-110, 44, 0, -110, 44, 124);
  hot.addColorStop(0, '#ffdfae');
  hot.addColorStop(0.22, '#ff5a18a6');
  hot.addColorStop(1, '#ff330000');
  ctx.globalAlpha = 0.45 + Math.sin(t * 2) * 0.18 + power * 0.35;
  ctx.fillStyle = hot;
  ctx.fillRect(-235, -90, 250, 270);
  ctx.restore();
}

// Project dust moving around a tilted orbit. The near side crosses the core.
function animate(canvas: HTMLCanvasElement, trigger: HTMLButtonElement) {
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
  let lastOffset = '';
  const events = new AbortController();
  const opts = { signal: events.signal, passive: true };
  function resize() {
    const size = Math.min(1360, Math.round(canvas.clientWidth * devicePixelRatio));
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
  trigger.addEventListener(
    'click',
    () => {
      pulse = 1;
    },
    opts,
  );
  window.addEventListener('scroll', progress, opts);
  function draw(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    time += dt * (1 + pulse * pulse * 16);
    pulse = Math.max(0, pulse - dt * 0.76);
    x += (targetX - x) * dt * 5;
    y += (targetY + scroll * 40 - y) * dt * 5;
    const offset = x.toFixed(2) + 'px ' + y.toFixed(2) + 'px';
    if (lastOffset !== offset) {
      lastOffset = offset;
      canvas.style.translate = art.style.translate = offset;
    }
    ctx!.clearRect(0, 0, 1000, 1000);
    ctx!.save();
    rotor(ctx!, time, pulse);
    ctx!.translate(476, 495);
    ctx!.rotate(-0.404);
    plasma(ctx!, time, pulse);
    ctx!.lineCap = 'round';
    ctx!.strokeStyle = '#ffc88e';
    for (const particle of dust) {
      const { r, phase, offset, speed } = particle;
      const a = phase + time * speed,
        depth = Math.sin(a);
      const u = r * Math.cos(a),
        v = -0.115 * r * depth + offset;
      if (depth > 0 && Math.hypot(u, v) < 148) continue;
      ctx!.globalAlpha = (0.4 + 0.24 * Math.sin(time * 2 + phase) + pulse * 0.35) * (depth > 0 ? 0.5 : 1);
      ctx!.lineWidth = 1.2 + speed;
      ctx!.beginPath();
      ctx!.moveTo(u, v);
      ctx!.lineTo(u + depth * (6 + pulse * 34), v + Math.cos(a) * (1 + pulse * 4));
      ctx!.stroke();
    }
    if (pulse) {
      ctx!.globalAlpha = pulse * 0.84;
      ctx!.lineWidth = 3 * pulse;
      ctx!.strokeStyle = '#ff5029';
      ctx!.setLineDash([45, 8, 6, 4]);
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
  const trigger = useRef<HTMLButtonElement>(null);
  const [paused, pause] = useState(false);
  const [reduced, reduce] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => reduce(media.matches);
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  useEffect(() => {
    if (!paused && !reduced && ref.current && trigger.current) return animate(ref.current, trigger.current);
  }, [paused, reduced]);
  if (reduced) return null;
  return (
    <>
      {!paused && (
        <>
          <canvas className="particles" aria-hidden ref={ref} />
          <button ref={trigger} className="orbit-trigger" aria-label="加速轨道" title="加速轨道" />
        </>
      )}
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
