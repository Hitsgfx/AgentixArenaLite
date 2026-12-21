import { useLayoutEffect, useRef, useState, type CSSProperties, type HTMLAttributes, type ReactNode } from 'react';
import { pillRect, springLinear } from '../lib/morph';

export { pillRect };

const SPRING = springLinear({ stiffness: 380, damping: 32 });
const SPRING_VARS = { '--spring': SPRING.easing, '--spring-ms': `${SPRING.ms}ms` } as CSSProperties;

type Opt = { id: string; label: ReactNode; title?: string; disabled?: boolean };
type Props = { value: string; onChange(v: string): void; options: Opt[]; className?: string; nav?: boolean } & Omit<HTMLAttributes<HTMLDivElement>, 'onChange'>;

/** A tab or segmented group whose highlight is one pill that slides (FLIP, spring) to the picked button.
 *  role="tablist" gives tabs with aria-selected, nav gives aria-current="page", otherwise aria-pressed. */
export function MorphGroup({ value, onChange, options, className = '', nav, style, ...rest }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const tabs = rest.role === 'tablist';

  useLayoutEffect(() => {
    const c = box.current;
    if (!c) return;
    // No selection (or hidden): the pill unmounts, so it reappears in place instead of sliding in.
    const place = () => {
      const t = c.querySelector<HTMLElement>(':scope > button.on');
      if (!t || !c.offsetWidth) { setPill(null); return; }
      const cr = c.getBoundingClientRect(), k = cr.width / c.offsetWidth || 1; // undo an ancestor scale (the dialog's open animation)
      const r = pillRect(cr, t.getBoundingClientRect());
      setPill({ x: r.x / k - c.clientLeft + c.scrollLeft, y: r.y / k - c.clientTop + c.scrollTop, w: r.w / k, h: r.h / k });
    };
    place();
    // Buttons change width when fonts load or a count badge changes, without the container resizing.
    const ro = new ResizeObserver(place);
    ro.observe(c);
    c.querySelectorAll(':scope > button').forEach((b) => ro.observe(b));
    return () => ro.disconnect();
  }, [value, options.map((o) => o.id).join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={box} className={'morph ' + className} style={{ ...SPRING_VARS, ...style }} {...rest}>
      {pill && <span className="morph-pill" aria-hidden="true" style={{ transform: `translate(${pill.x}px, ${pill.y}px)`, width: pill.w, height: pill.h }} />}
      {options.map((o) => {
        const on = o.id === value;
        return (
          <button key={o.id} type="button" className={on ? 'on' : ''} title={o.title} disabled={o.disabled} onClick={() => onChange(o.id)}
            {...(tabs ? { role: 'tab', 'aria-selected': on } : nav ? { 'aria-current': on ? 'page' : undefined } : { 'aria-pressed': on })}>
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** showModal() that grows the dialog from the button that opened it (CSS: .start[open] animation). */
export function openFrom(d: HTMLDialogElement) {
  const a = document.activeElement;
  const o = a instanceof HTMLElement && a !== document.body ? a.getBoundingClientRect() : null;
  d.showModal();
  if (o) d.style.transformOrigin = `${o.left + o.width / 2 - d.offsetLeft}px ${o.top + o.height / 2 - d.offsetTop}px`;
}
