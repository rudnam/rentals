import { useState, type KeyboardEvent, type PointerEvent } from 'react';

const [min, max] = [190, 380];
const key = 'rentals.sidebar';
const clamp = (n: number) => Math.round(Math.min(max, Math.max(min, n)));

/** The sidebar's width as this browser last left it; null is the standard one. */
export function useSidebar() {
  const [width, set] = useState<number | null>(() => {
    const saved = Number(localStorage.getItem(key));
    return saved ? clamp(saved) : null;
  });
  function setWidth(n: number | null) {
    set(n === null ? null : clamp(n));
    if (n === null) localStorage.removeItem(key);
    else localStorage.setItem(key, String(clamp(n)));
  }
  return [width, setWidth] as const;
}

/** The sidebar's right edge: drag it, or use the arrow keys; double-click puts the standard width back. */
export function SidebarEdge({ width, onResize }: { width: number | null; onResize: (n: number | null) => void }) {
  const [dragging, setDragging] = useState(false);
  const now = (el: Element) => el.previousElementSibling!.getBoundingClientRect().width;
  function move(e: PointerEvent<HTMLDivElement>) {
    if (dragging) onResize(e.clientX);
  }
  function press(e: KeyboardEvent<HTMLDivElement>) {
    const by = { ArrowLeft: -16, ArrowRight: 16 }[e.key];
    if (!by) return;
    e.preventDefault();
    onResize(now(e.currentTarget) + by);
  }
  return (
    <div
      className={dragging ? 'edge dragging no-print' : 'edge no-print'}
      role="separator"
      aria-orientation="vertical"
      aria-label={t('Sidebar width')}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={width ?? 244}
      tabIndex={0}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
      }}
      onPointerMove={move}
      onLostPointerCapture={() => setDragging(false)}
      onDoubleClick={() => onResize(null)}
      onKeyDown={press}
    />
  );
}import { t } from '../../i18n';

