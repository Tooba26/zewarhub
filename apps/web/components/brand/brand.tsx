import { cn } from '@/lib/cn';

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

function ring(
  count: number,
  radius: number,
  draw: (angle: number, index: number) => React.ReactNode,
) {
  return Array.from({ length: count }, (_, index) => (
    <g
      key={index}
      transform={`rotate(${String((360 / count) * index)}) translate(0 ${String(-radius)})`}
    >
      {draw((360 / count) * index, index)}
    </g>
  ));
}

/** The hero ornament: a drawn rosette, turning very slowly, with a cut stone at its centre. */
export function Rosette({ className }: { className?: string }) {
  return (
    <svg
      viewBox="-200 -200 400 400"
      aria-hidden
      className={cn('text-gold', className)}
      fill="none"
      stroke="currentColor"
    >
      <g className="rosette-turn" strokeWidth=".75">
        <circle r="192" />
        <circle r="184" strokeWidth=".4" />
        {ring(48, 188, () => (
          <circle r="1.6" fill="currentColor" stroke="none" />
        ))}
        {ring(24, 150, () => (
          <path d="M0-30C13-14 13 14 0 30-13 14-13-14 0-30Z" />
        ))}
      </g>
      <g className="rosette-turn-reverse" strokeWidth=".75">
        <circle r="112" strokeWidth=".4" />
        {ring(16, 88, () => (
          <path d="M0-24 15 0 0 24-15 0Z" />
        ))}
        {ring(16, 112, () => (
          <path d="M0-6 4 0 0 6-4 0Z" fill="currentColor" stroke="none" />
        ))}
      </g>
      <g strokeWidth=".9">
        <circle r="62" strokeWidth=".4" />
        <path d="M0-52 37-37 52 0 37 37 0 52-37 37-52 0-37-37Z" />
        <path
          d="M0-30 21-21 30 0 21 21 0 30-21 21-30 0-21-21Z"
          fill="currentColor"
          fillOpacity=".14"
        />
        <path d="M0-52 0-30M37-37 21-21M52 0 30 0M37 37 21 21M0 52 0 30M-37 37-21 21M-52 0-30 0M-37-37-21-21" />
        <path d="M0-30 21 21M21-21-21 21M30 0-30 0M-21-21 21 21M0 30 0-30" strokeWidth=".4" />
      </g>
    </svg>
  );
}
