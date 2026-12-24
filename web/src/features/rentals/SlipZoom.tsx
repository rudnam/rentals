import { useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../../i18n';
import { useDesk } from './desk';
import { Icon } from './ui';

const most = 4;
const middle = (a: number, b: number) => (a + b) / 2;

/**
 * A page of slips filling the phone's screen, to pinch, drag and double-tap.
 * It grows out of the small page, `from`, and shrinks back into it.
 */
export function SlipZoom({ title, size, from, children }: { title: string; size: string; from: HTMLElement; children: ReactNode }) {
  const { ask, stepBack } = useDesk();
  const box = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const zoom = useRef(1); // 1 fits the page's width
  const [shown, setShown] = useState(1);
  const closing = useRef(false);
  const tapped = useRef(0);

  const rect = () => page.current!.getBoundingClientRect();
  const timing = (): KeyframeAnimationOptions => ({
    duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 280,
    easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
  });
  /** Moves the page between where it is now and another place, `r`. */
  function glide(r: DOMRect, out = false) {
    const now = rect();
    const there = { transformOrigin: '0 0', transform: `translate(${r.left - now.left}px, ${r.top - now.top}px) scale(${r.width / now.width})` };
    const here = { transformOrigin: '0 0', transform: 'none' };
    return page.current!.animate(out ? [here, there] : [there, here], { ...timing(), fill: out ? 'forwards' : 'none' });
  }
  /** Fades what's around the page, while the small one is out of sight. */
  function around(out: boolean) {
    const o: KeyframeAnimationOptions = { ...timing(), fill: out ? 'forwards' : 'none' };
    const fade = (e: Element, gone: Keyframe) => e.animate(out ? [{}, gone] : [gone, {}], o);
    fade(box.current!.parentElement!, { backgroundColor: 'transparent' });
    fade(box.current!.querySelector('header')!, { opacity: 0 });
    from.style.visibility = 'hidden';
  }
  function close() {
    if (closing.current) return;
    closing.current = true;
    around(true);
    glide(from.getBoundingClientRect(), true).onfinish = () => ask(null);
  }
  /** Zooms, keeping what's at x, y of the screen where it is. */
  function zoomTo(to: number, x: number, y: number) {
    const s = scroller.current!;
    const r = s.getBoundingClientRect();
    const by = Math.min(most, Math.max(1, to)) / zoom.current;
    const left = (s.scrollLeft + x - r.left) * by - (x - r.left);
    const top = (s.scrollTop + y - r.top) * by - (y - r.top);
    zoom.current *= by;
    page.current!.style.width = `${100 * zoom.current}%`;
    s.scrollTo(left, top);
    setShown(zoom.current);
  }
  function step(by: number) {
    const r = scroller.current!.getBoundingClientRect();
    const was = rect();
    zoomTo(zoom.current * by, middle(r.left, r.right), middle(r.top, r.bottom));
    glide(was);
  }
  /** Fits the slip tapped twice to the screen, or the whole page again. */
  function tap(e: React.MouseEvent) {
    const again = e.timeStamp - tapped.current < 350;
    tapped.current = again ? 0 : e.timeStamp;
    if (!again) return;
    const s = scroller.current!;
    const slip = (e.target as Element).closest('.slip');
    const was = rect();
    if (zoom.current > 1.2 || !slip) zoomTo(1, e.clientX, e.clientY);
    else {
      zoomTo(Math.max(1.6, (s.clientWidth * 0.96) / slip.clientWidth), e.clientX, e.clientY);
      const r = s.getBoundingClientRect();
      const c = slip.getBoundingClientRect();
      s.scrollBy(middle(c.left, c.right) - middle(r.left, r.right), c.top - r.top - 12);
    }
    glide(was);
  }

  useEffect(() => {
    // Once the dialog around it is open, and before it's first drawn.
    const opening = requestAnimationFrame(() => {
      around(false);
      glide(from.getBoundingClientRect()).onfinish = () => {
        if (!closing.current) from.style.visibility = '';
      };
    });
    return () => {
      cancelAnimationFrame(opening);
      from.style.visibility = '';
    };
  }, []);
  useEffect(() => {
    stepBack.current = close;
    return () => void (stepBack.current = null);
  });
  useEffect(() => {
    const s = scroller.current!;
    let apart = 0;
    let was = 1;
    const span = ([a, b]: TouchList) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
    const start = (e: TouchEvent) => {
      apart = e.touches.length === 2 ? span(e.touches) : 0;
      was = zoom.current;
    };
    const move = (e: TouchEvent) => {
      if (!apart || e.touches.length !== 2 || closing.current) return;
      e.preventDefault();
      const [a, b] = e.touches;
      zoomTo((was * span(e.touches)) / apart, middle(a.clientX, b.clientX), middle(a.clientY, b.clientY));
    };
    s.addEventListener('touchstart', start, { passive: true });
    s.addEventListener('touchend', start, { passive: true });
    s.addEventListener('touchmove', move, { passive: false });
    return () => {
      s.removeEventListener('touchstart', start);
      s.removeEventListener('touchend', start);
      s.removeEventListener('touchmove', move);
    };
  }, []);

  return (
    <div className="zoom" ref={box}>
      <header>
        <h2 id="dialog-title">{title}</h2>
        <button type="button" className="round" aria-label={t('Zoom out')} disabled={shown <= 1} onClick={() => step(1 / 1.6)}>
          <Icon name="minus" />
        </button>
        <button type="button" className="round" aria-label={t('Zoom in')} disabled={shown >= most} onClick={() => step(1.6)}>
          <Icon name="plus" />
        </button>
        <button type="button" className="round" aria-label={t('Close')} onClick={close}>
          <Icon name="close" />
        </button>
      </header>
      <div className="zoom-area" ref={scroller} onClick={tap}>
        <div className={`sheet ${size}`} ref={page}>
          {children}
        </div>
      </div>
    </div>
  );
}
