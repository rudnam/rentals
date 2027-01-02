// Movement that shows what changed: a number counting to its new value, and a
// list closing the gap something left. None with reduced motion.
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { peso } from './book';

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** An amount that counts to a new value. */
export function Counted({ value }: { value: number }) {
  const at = useRef<HTMLSpanElement>(null);
  const was = useRef(value);
  useEffect(() => {
    const from = was.current;
    was.current = value;
    if (from === value || calm()) return;
    const start = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const p = Math.min(1, Math.max(0, (now - start) / 300));
      at.current!.textContent = p === 1 ? peso(value) : peso(Math.round(from + (value - from) * (1 - (1 - p) ** 3)));
      if (p < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(frame);
      if (at.current) at.current.textContent = peso(value);
    };
  }, [value]);
  return <span ref={at}>{peso(value)}</span>;
}

/** Slides what has data-k to its new place when the list around it changes. */
export function useSlide(root: RefObject<HTMLElement | null>, changed: unknown) {
  const places = useRef(new Map<string, number>());
  useLayoutEffect(() => {
    const all = [...(root.current?.querySelectorAll<HTMLElement>('[data-k]') ?? [])];
    const top = root.current?.getBoundingClientRect().top ?? 0;
    const now = new Map(all.map((el) => [el.dataset.k!, el.getBoundingClientRect().top - top]));
    if (places.current.size && !calm()) {
      for (const el of all) {
        const from = places.current.get(el.dataset.k!);
        const by = from === undefined ? 0 : from - now.get(el.dataset.k!)!;
        if (Math.abs(by) > 1) el.animate({ transform: [`translateY(${by}px)`, 'none'] }, { duration: 300, easing: 'cubic-bezier(.22,.8,.24,1)' });
        else if (from === undefined) el.animate({ opacity: [0, 1] }, 200);
      }
    }
    places.current = now;
  }, [changed]);
}
