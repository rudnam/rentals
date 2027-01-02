import type { TouchEvent } from 'react';

/** On a phone, a swipe across the page goes to the next or previous month. */
export function swipe(hop: (by: number) => void, on: boolean) {
  if (!on) return {};
  return {
    onTouchStart(e: TouchEvent<HTMLElement>) {
      const el = e.target as HTMLElement;
      const start = e.touches.length === 1 && !el.closest('input, select, .history');
      e.currentTarget.dataset.from = start ? `${e.touches[0].clientX},${e.touches[0].clientY}` : '';
    },
    onTouchEnd(e: TouchEvent<HTMLElement>) {
      const from = e.currentTarget.dataset.from;
      if (!from) return;
      const [x, y] = from.split(',').map(Number);
      const [dx, dy] = [e.changedTouches[0].clientX - x, e.changedTouches[0].clientY - y];
      if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(dy)) hop(dx < 0 ? 1 : -1);
    },
  };
}
