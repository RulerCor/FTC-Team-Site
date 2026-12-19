import { useEffect, useRef, useState } from 'react';
import { Play } from 'lucide-react';

const examples = {
  intake: {
    origin: [50, 103],
    path: 'M0 0 C55 0 103 -24 164 -24 H305',
    end: [355, 79],
    text: '收集轮把道具从较宽的入口导向机内。',
  },
  transfer: {
    origin: [58, 77],
    path: 'M0 0 H300',
    end: [358, 77],
    text: '传送带沿通道运送道具，把它交给下一组机构。',
  },
  shooter: {
    origin: [54, 110],
    path: 'M0 0 H87 Q121 0 147 -20 Q256 -102 331 -31',
    end: [385, 79],
    text: '发射轮为道具加速，离开导轨后道具沿抛物线飞行。',
  },
};

function Wheel({ x, y, r = 20 }: { x: number; y: number; r?: number }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <circle r={r} fill="#171c24" stroke="#f6f6f6" strokeWidth="2.4" />
      <circle r={r * 0.78} stroke="#b6bec8" strokeWidth="2" strokeDasharray="2 4" fill="none" />
      <circle r={r * 0.31} stroke="#f6f6f6" fill="none" />
    </g>
  );
}

// The diagrams explain the path, not the geometry or measured results of any team's machine.
export function MechanismSketch({ stage }: { stage: string }) {
  const animation = useRef<SVGAnimateMotionElement>(null);
  const [reduced, reduce] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => reduce(media.matches);
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);
  if (!Object.hasOwn(examples, stage)) return null;
  const {
    origin: [x, y],
    path,
    end: [ex, ey],
    text,
  } = examples[stage as keyof typeof examples];
  return (
    <figure className="mechanism">
      <svg viewBox="0 0 440 160" aria-hidden fill="none" strokeLinejoin="round">
        <g stroke="#dbe1ea" strokeWidth={4}>
          {stage === 'intake' ? (
            <>
              <path d="M56 38 181 58 H400 M62 149 183 100 H400" />
              <Wheel x={179} y={32} r={23} />
              <Wheel x={202} y={125} r={23} />
              <path d="M255 65H394M255 93H394" strokeWidth={1.2} />
            </>
          ) : stage === 'transfer' ? (
            <>
              {[36, 118].map((cy) => (
                <g key={cy}>
                  <rect x={87} y={cy - 21} rx={21} width={263} height={42} fill="#29313e" />
                  {[108, 219, 329].map((cx) => (
                    <Wheel key={cx} x={cx} y={cy} r={17} />
                  ))}
                </g>
              ))}
            </>
          ) : (
            <>
              <path d="M22 131H141Q183 131 219 102 M22 89H98" />
              <path d="M68 142H150Q192 142 225 113" strokeWidth={1.4} />
              <Wheel x={146} y={53} r={39} />
              <path d="M363 102H408L399 140H372Z" strokeWidth={2} />
            </>
          )}
        </g>
        <g transform={`translate(${x} ${y})`}>
          <path stroke="var(--lit)" d={path} strokeDasharray="6 5" strokeWidth={2.5} />
          <circle r={15} fill="var(--fire)" stroke="#ff8c75" strokeWidth={2}>
            {!reduced && (
              <animateMotion ref={animation} begin="indefinite" dur="1.45s" fill="freeze" path={path} />
            )}
          </circle>
        </g>
        <path d={`M${ex - 7} ${ey - 6}l8 6-8 6`} stroke="white" strokeWidth={2.5} />
      </svg>
      <figcaption>
        <strong>原理示意</strong>
        {!reduced && (
          <button type="button" onClick={() => animation.current?.beginElement()}>
            <Play size={17} aria-hidden />
            演示轨迹
          </button>
        )}
        <p>{text}</p>
      </figcaption>
    </figure>
  );
}
