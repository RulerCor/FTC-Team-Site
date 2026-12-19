import { useEffect, useRef, useState } from 'react';
import { Pause, Play } from 'lucide-react';
import { advance, bearing, boost, foreshortening, tilt, type Drive } from './drive';
import { web } from './api';

type Brush = CanvasRenderingContext2D;
const turn = Math.PI * 2;
const dust = Array.from({ length: 106 }, (_, i) => ({
  radius: 160 + ((i * 137.52) % 345),
  phase: i * 2.4,
  height: Math.sin(i * 22.1) * ((i * 73) % 29),
  speed: 0.16 + 0.83 * (1 - ((i * 137.52) % 345) / 345),
}));

function tracks(ctx: Brush, { angle, energy }: Drive, impulse: number) {
  ctx.save();
  ctx.translate(500, 500);
  ctx.rotate(tilt);
  ctx.scale(foreshortening, 1);
  function arc(r: number, start: number, length: number, width: number, color: string) {
    ctx.beginPath();
    ctx.arc(0, 0, r, start, start + length);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  // Both moving tracks sit beyond the retaining jaws.
  arc(444, 0, turn, 1, '#e5ebfc62');
  ctx.setLineDash([1, 11]);
  arc(453, 0, turn, 9, '#fff8');
  ctx.setLineDash([]);
  for (let i = 0; i < 3; i++) {
    const start = (i * turn) / 3;
    const front = start + angle;
    const rear = start - 1.61 * angle;
    arc(444, front, 0.51, 2.8, '#ff3d23');
    arc(444, front + 0.48, 0.038, 3.7, '#ffecd7');
    arc(465, rear, 0.26, 2, '#ff6248');
    arc(465, rear + 0.29, 0.052, 6, '#ff4129');
    for (let j = 0; j < 11; j++) {
      ctx.globalAlpha = (11 - j) / 12;
      arc(451, front + 0.52 - j * 0.017, 0.018, 4 + 3 * energy, '#ff462c');
    }
    ctx.globalAlpha = 1;
  }
  if (energy > 0.012) {
    // Two opposite glints keep the pulse legible even if the contact was on the cropped side.
    const tip = impulse + angle;
    ctx.globalCompositeOperation = 'lighter';
    for (const start of [tip, tip + Math.PI]) {
      for (let j = 0; j < 12; j++) {
        ctx.globalAlpha = energy * (1 - j / 12);
        arc(447, start - 0.067 * (1 + j), 0.068, 6, '#ff512d');
      }
      ctx.globalAlpha = Math.min(1, energy * 1.7);
      arc(447, start - 0.09, 0.102, 5, '#fffbe1');
      arc(466, start - 0.32, 0.44, 2.8, '#ffb096');
      const x = Math.cos(start) * 446,
        y = Math.sin(start) * 446;
      const flare = ctx.createRadialGradient(x, y, 0, x, y, 64);
      flare.addColorStop(0, '#fff3c0');
      flare.addColorStop(0.14, '#ff6739ab');
      flare.addColorStop(1, '#ff202000');
      ctx.fillStyle = flare;
      ctx.fillRect(x - 64, y - 64, 128, 128);
    }
  }
  ctx.restore();
  // The event horizon remains circular while the metal tracks above it are foreshortened.
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.translate(500, 500);
  for (let j = 0; j < 8; j++) {
    const start = angle * (1.9 + (j % 4) * 0.6) + j * 2.4;
    ctx.globalAlpha = (0.21 + energy * 0.42) * (0.72 + 0.28 * Math.sin(start));
    arc(155 + ((j * 13) % 30), start, 0.35 + (j % 3) * 0.21, j % 2 ? 1.1 : 2.5, '#ff762f');
  }
  const bright = angle * 2.3;
  const x = Math.cos(bright) * 158,
    y = Math.sin(bright) * 158;
  const reflection = ctx.createRadialGradient(x, y, 0, x, y, 68);
  reflection.addColorStop(0, '#ffefbd');
  reflection.addColorStop(0.17, '#ff8d54ac');
  reflection.addColorStop(1, '#ff210000');
  ctx.globalAlpha = 0.44 + energy * 0.55;
  ctx.fillStyle = reflection;
  ctx.fillRect(x - 68, y - 68, 136, 136);
  ctx.restore();
}

function stream(ctx: Brush, { angle, energy }: Drive, fine: boolean) {
  ctx.save();
  ctx.translate(500, 500);
  ctx.rotate(-0.4);
  ctx.globalCompositeOperation = 'lighter';
  const glint = ctx.createRadialGradient(-130, 47, 0, -130, 47, 116);
  glint.addColorStop(0, '#ffdeb1');
  glint.addColorStop(0.17, '#ff7138b0');
  glint.addColorStop(1, '#ff200000');
  ctx.globalAlpha = 0.46 + 0.16 * Math.sin(angle * 7) + 0.37 * energy;
  ctx.fillStyle = glint;
  ctx.fillRect(-246, -70, 233, 234);
  const tail = ctx.createLinearGradient(-519, 0, 519, 0);
  tail.addColorStop(0, '#f42b1200');
  tail.addColorStop(0.39, '#ff4d23');
  tail.addColorStop(0.56, '#ffce99');
  tail.addColorStop(0.81, '#ff421d');
  tail.addColorStop(1, '#f42b1200');
  ctx.strokeStyle = tail;
  for (let j = 0; j < 8; j++) {
    const a = angle * ((j % 4) + 2) + j * 1.6;
    const y = Math.cos(a) * 7;
    ctx.globalAlpha = (0.14 + energy * 0.35) * (0.6 + 0.4 * Math.sin(a));
    ctx.beginPath();
    ctx.lineWidth = j % 3 ? 1.4 : 4;
    ctx.moveTo(-520, y - 4);
    ctx.quadraticCurveTo(0, 99 + y, 520, y - 15);
    ctx.stroke();
  }
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#ffb589';
  for (let j = 0; j < dust.length; j += fine ? 1 : 3) {
    const p = dust[j],
      phase = p.phase + angle * p.speed * 2.4;
    const depth = Math.sin(phase),
      x = p.radius * Math.cos(phase),
      y = -0.112 * p.radius * depth + p.height;
    if (depth > 0 && Math.hypot(x, y) < 154) continue;
    ctx.globalAlpha = (0.43 + 0.16 * Math.cos(angle * 3 + p.phase) + energy * 0.41) * (depth > 0 ? 0.47 : 1);
    ctx.lineWidth = 0.7 + p.speed;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + depth * (5 + energy * 42), y + Math.cos(phase) * (1 + energy * 5));
    ctx.stroke();
  }
  ctx.restore();
}

function animate(canvas: HTMLCanvasElement, trigger: HTMLButtonElement) {
  const view = canvas.closest<HTMLElement>('.drive');
  const rotor = canvas.parentElement;
  const ctx = canvas.getContext('2d');
  if (!ctx || !view || !rotor) return;
  let state: Drive = { angle: 0, energy: 0 },
    impulse = 0,
    frame = 0,
    last = 0,
    painted = 0;
  let inView = false,
    running = false,
    fine = true,
    slow = 0;
  let x = 0,
    y = 0,
    tx = 0,
    ty = 0;
  const events = new AbortController();
  const options = { passive: true, signal: events.signal };
  const resize = new ResizeObserver(() => {
    const size = Math.min(1460, Math.round(canvas.clientWidth * devicePixelRatio));
    if (size > 0 && size !== canvas.width) {
      canvas.width = canvas.height = size;
      ctx.setTransform(size / 1000, 0, 0, size / 1000, 0, 0);
      paint();
    }
  });
  function tick(now: number) {
    const dt = Math.max(0, now - last) / 1000;
    last = Math.max(last, now);
    state = advance(state, dt);
    const fraction = 1 - Math.exp(-6.5 * dt);
    x += (tx - x) * fraction;
    y += (ty - y) * fraction;
  }
  function paint() {
    ctx!.clearRect(0, 0, 1000, 1000);
    tracks(ctx!, state, impulse);
    stream(ctx!, state, fine);
    const offset = x.toFixed(2) + 'px ' + y.toFixed(2) + 'px';
    if (rotor!.style.translate !== offset) rotor!.style.translate = offset;
  }
  function draw(now: number) {
    if (!running) return;
    if (now - painted >= (fine ? 15 : 31)) {
      if (fine && painted) {
        slow = Math.max(0, slow + (now - painted > 39 ? 1 : -1));
        if (slow >= 8) fine = false;
      }
      tick(now);
      painted = now;
      paint();
    }
    frame = requestAnimationFrame(draw);
  }
  function sync() {
    const next = inView && !document.hidden && !trigger.disabled;
    if (next === running) return;
    running = next;
    cancelAnimationFrame(frame);
    if (running) {
      last = performance.now();
      painted = 0;
      frame = requestAnimationFrame(draw);
    }
  }
  const visibility = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    sync();
  });
  const paused = new MutationObserver(sync);
  paused.observe(trigger, { attributes: true, attributeFilter: ['disabled'] });
  visibility.observe(view);
  resize.observe(canvas);
  document.addEventListener('visibilitychange', sync, options);
  trigger.addEventListener(
    'pointermove',
    (e) => {
      if (!running || e.pointerType === 'touch') return;
      const b = view.getBoundingClientRect();
      tx = 18 * ((e.clientX - b.left) / b.width - 0.5);
      ty = 18 * ((e.clientY - b.top) / b.height - 0.5);
    },
    options,
  );
  trigger.addEventListener(
    'pointerleave',
    () => {
      tx = ty = 0;
    },
    options,
  );
  trigger.addEventListener(
    'click',
    (e) => {
      if (!running) return;
      tick(performance.now());
      const b = canvas.getBoundingClientRect();
      const x = e.clientX - b.left - b.width / 2,
        y = e.clientY - b.top - b.height / 2;
      const contact = e.detail && Math.hypot(x, y) > 8 ? bearing(x, y) : Math.PI - tilt;
      impulse = contact - state.angle;
      state = boost(state);
      paint();
    },
    options,
  );
  return () => {
    running = false;
    cancelAnimationFrame(frame);
    resize.disconnect();
    visibility.disconnect();
    paused.disconnect();
    events.abort();
    rotor.style.translate = '';
  };
}

export function OrbitMotion() {
  const canvas = useRef<HTMLCanvasElement>(null);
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
    if (!reduced && canvas.current && trigger.current) return animate(canvas.current, trigger.current);
  }, [reduced]);
  return (
    <>
      <div className="drive">
        <div className="rotor" style={{ animationPlayState: paused ? 'paused' : 'running' }}>
          <img
            className="universe"
            fetchPriority="high"
            alt=""
            width={2050}
            height={2050}
            src={web('/eclipse-drive.webp')}
            srcSet={web('/eclipse-drive-small.webp') + ' 950w, ' + web('/eclipse-drive.webp') + ' 2050w'}
            sizes="(max-width:740px) min(109vw, 552px), min(66vw, 1170px)"
          />
          {!reduced && <canvas ref={canvas} className="particles" aria-hidden />}
        </div>
        {!reduced && (
          <button
            ref={trigger}
            disabled={paused}
            className="orbit-trigger"
            aria-label="加速轨道"
            title="加速轨道"
          />
        )}
      </div>
      {!reduced && (
        <button
          className="motion-control"
          aria-label={paused ? '播放轨道动画' : '暂停轨道动画'}
          onClick={() => pause((p) => !p)}
        >
          <span aria-hidden>{paused ? '继续' : '暂停'}</span>
          {paused ? <Play size={18} /> : <Pause size={18} />}
        </button>
      )}
    </>
  );
}
