import { useId, type ReactNode } from 'react';
import { cn } from '@/lib/cn';
import type { ArtKind } from '@/lib/sample-data';

/** A lozenge, in the spirit of an assay hallmark stamped into metal. */
export function Hallmark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden className={cn('text-gold size-7 shrink-0', className)}>
      <path d="M16 2 30 16 16 30 2 16Z" fill="none" stroke="currentColor" strokeWidth="1.25" />
      <path
        d="M16 6.5 25.5 16 16 25.5 6.5 16Z"
        fill="none"
        stroke="currentColor"
        strokeWidth=".5"
      />
      <path d="M16 11 21 16 16 21 11 16Z" fill="currentColor" />
    </svg>
  );
}

function ring(count: number, radius: number, draw: () => ReactNode) {
  return Array.from({ length: count }, (_, index) => (
    <g
      key={index}
      transform={`rotate(${String((360 / count) * index)}) translate(0 ${String(-radius)})`}
    >
      {draw()}
    </g>
  ));
}

function FoilGradient({ id }: { id: string }) {
  return (
    <defs>
      <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#f3e0a6" />
        <stop offset=".45" stopColor="#cfa64f" />
        <stop offset=".7" stopColor="#f0d58f" />
        <stop offset="1" stopColor="#a67e2e" />
      </linearGradient>
    </defs>
  );
}

/** The hero ornament: a drawn rosette in gold foil, turning very slowly around a cut stone. */
export function Rosette({ className }: { className?: string }) {
  const id = useId();
  return (
    <svg viewBox="-200 -200 400 400" aria-hidden className={className} fill="none">
      <FoilGradient id={id} />
      <g stroke="#dcbd72">
        <g className="rosette-turn" strokeWidth="1">
          <circle r="192" />
          <circle r="184" strokeWidth=".5" />
          {ring(48, 188, () => (
            <circle r="2" fill="#e6cb85" stroke="none" />
          ))}
          {ring(24, 150, () => (
            <path d="M0-30C13-14 13 14 0 30-13 14-13-14 0-30Z" fill="#e6cb85" fillOpacity=".08" />
          ))}
        </g>
        <g className="rosette-turn-reverse" strokeWidth="1">
          <circle r="112" strokeWidth=".5" />
          {ring(16, 88, () => (
            <path d="M0-24 15 0 0 24-15 0Z" fill="#e6cb85" fillOpacity=".1" />
          ))}
          {ring(16, 112, () => (
            <path d="M0-6 4 0 0 6-4 0Z" fill="#e6cb85" stroke="none" />
          ))}
        </g>
        <g strokeWidth="1.2">
          <circle r="62" strokeWidth=".5" />
          <path d="M0-52 37-37 52 0 37 37 0 52-37 37-52 0-37-37Z" fill="#e6cb85" fillOpacity=".1" />
          <path
            d="M0-30 21-21 30 0 21 21 0 30-21 21-30 0-21-21Z"
            fill={`url(#${id})`}
            fillOpacity=".6"
          />
          <path d="M0-52 0-30M37-37 21-21M52 0 30 0M37 37 21 21M0 52 0 30M-37 37-21 21M-52 0-30 0M-37-37-21-21" />
        </g>
      </g>
    </svg>
  );
}

/** Points along a quadratic curve, for strings of beads. */
function along(
  from: [number, number],
  control: [number, number],
  to: [number, number],
  count: number,
) {
  return Array.from({ length: count }, (_, index) => {
    const t = index / (count - 1);
    const u = 1 - t;
    return [
      Number((u * u * from[0] + 2 * u * t * control[0] + t * t * to[0]).toFixed(2)),
      Number((u * u * from[1] + 2 * u * t * control[1] + t * t * to[1]).toFixed(2)),
    ] as const;
  });
}

function Gem({ x, y, size, color }: { x: number; y: number; size: number; color: string }) {
  const s = String(size);
  return (
    <g transform={`translate(${String(x)} ${String(y)})`}>
      <path d={`M0 -${s} ${s} 0 0 ${s} -${s} 0Z`} fill={color} stroke="#f3e0a6" strokeWidth="1" />
      <path d={`M-${s} 0H${s}M0 -${s}V${s}`} stroke="#fff" strokeOpacity=".45" strokeWidth=".6" />
    </g>
  );
}

const RUBY = '#b02a4a';
const EMERALD = '#1f8a68';

/**
 * Drawn illustrations that stand in for product photographs until real photos arrive in M7.
 * They are decorative, so the text beside them always carries the meaning.
 */
export function JewelArt({ kind, className }: { kind: ArtKind; className?: string }) {
  const id = useId();
  const foil = `url(#${id})`;
  return (
    <svg viewBox="0 0 200 200" aria-hidden className={cn('w-full', className)} fill="none">
      <FoilGradient id={id} />
      {kind === 'ring' ? (
        <>
          <ellipse cx="100" cy="124" rx="50" ry="52" stroke={foil} strokeWidth="9" />
          <ellipse cx="100" cy="124" rx="41" ry="43" stroke="#f3e0a6" strokeOpacity=".4" />
          <path d="M78 74 90 58h20l12 16-22 12Z" fill={foil} />
          <Gem x={100} y={56} size={21} color={RUBY} />
        </>
      ) : null}
      {kind === 'bangle' ? (
        <>
          <ellipse cx="100" cy="100" rx="72" ry="60" stroke={foil} strokeWidth="7" />
          <ellipse cx="100" cy="100" rx="58" ry="47" stroke={foil} strokeWidth="3" />
          {Array.from({ length: 24 }, (_, index) => {
            const angle = (index / 24) * Math.PI * 2;
            return (
              <circle
                key={index}
                cx={Number((100 + 65 * Math.cos(angle)).toFixed(2))}
                cy={Number((100 + 53.5 * Math.sin(angle)).toFixed(2))}
                r="2.6"
                fill="#f3e0a6"
              />
            );
          })}
        </>
      ) : null}
      {kind === 'jhumka' ? (
        <>
          <path d="M100 18c-12 0-14 15-4 17" stroke={foil} strokeWidth="3" strokeLinecap="round" />
          <circle cx="100" cy="46" r="12" fill={foil} />
          <Gem x={100} y={46} size={7} color={EMERALD} />
          <path d="M100 60C70 62 50 92 46 124h108c-4-32-24-62-54-64Z" fill={foil} />
          <path d="M60 104h80M52 118h96" stroke="#7a5a12" strokeOpacity=".5" />
          {along([48, 128], [100, 138], [152, 128], 9).map(([x, y]) => (
            <g key={x}>
              <path d={`M${String(x)} ${String(y)}v16`} stroke={foil} strokeWidth="1.5" />
              <circle cx={x} cy={y + 21} r="5" fill={foil} />
            </g>
          ))}
        </>
      ) : null}
      {kind === 'choker' ? (
        <>
          <path d="M26 54C46 118 154 118 174 54" stroke={foil} strokeWidth="3" />
          {along([34, 72], [100, 142], [166, 72], 11).map(([x, y], index) => (
            <Gem
              key={x}
              x={x}
              y={y}
              size={index === 5 ? 15 : 9}
              color={index % 2 === 0 ? RUBY : EMERALD}
            />
          ))}
          {along([52, 94], [100, 130], [148, 94], 7).map(([x, y]) => (
            <g key={x}>
              <path d={`M${String(x)} ${String(y + 8)}v14`} stroke={foil} strokeWidth="1.4" />
              <circle cx={x} cy={y + 26} r="4" fill={foil} />
            </g>
          ))}
        </>
      ) : null}
      {kind === 'necklace' ? (
        <>
          {along([24, 24], [100, 170], [176, 24], 33).map(([x, y]) => (
            <circle key={x} cx={x} cy={y} r="2.7" fill={foil} />
          ))}
          <path d="M100 100c-20 8-24 34-14 50l14 22 14-22c10-16 6-42-14-50Z" fill={foil} />
          <Gem x={100} y={132} size={15} color={RUBY} />
          <circle cx="100" cy="182" r="4.5" fill={foil} />
        </>
      ) : null}
    </svg>
  );
}
