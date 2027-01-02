// The pie on Money: a slice for each source, named beside it.
import { t } from '../../i18n';
import { peso } from './book';
import type { Source } from './money';

const most = 6; // slices with a name; the rest are one
const colors = 8;
/** What the smallest sources share once there are too many to tell apart. */
const rest = (list: Source[]) => (list.length > most ? list.slice(most - 1) : []);
export const pieColor = (s: Source, list: Source[]) => (rest(list).includes(s) || s.color < 0 || s.color >= colors ? 'var(--c-rest)' : `var(--c${s.color})`);

const R = 74; // the pie's radius
const [X, Y] = [179, 106]; // its middle
const lineHeight = 15;

/** A name on one line, or two when it's long. */
function lines(name: string): string[] {
  const cut = (s: string) => (s.length > 13 ? `${s.slice(0, 12).trimEnd()}…` : s);
  if (name.length <= 12 || !name.includes(' ')) return [cut(name)];
  const words = name.split(' ');
  let first = words.shift()!;
  while (words.length > 1 && first.length + words[0].length < 12) first += ` ${words.shift()}`;
  return [cut(first), cut(words.join(' '))];
}

export function Pie({ list, onPick }: { list: Source[]; onPick: (s: Source) => void }) {
  const folded = rest(list);
  const slices = [
    ...list.filter((s) => !folded.includes(s)).map((s) => ({ name: s.name, amount: s.amount, color: pieColor(s, list), pick: s as Source | undefined })),
    ...(folded.length ? [{ name: t('Other'), amount: folded.reduce((n, s) => n + s.amount, 0), color: 'var(--c-rest)', pick: undefined }] : []),
  ];
  const whole = slices.reduce((n, s) => n + s.amount, 0) || 1;
  let from = 0;
  const drawn = slices.map((s) => {
    const to = from + Math.min(0.9999, s.amount / whole) * 2 * Math.PI;
    const at = (a: number) => `${(X + R * Math.sin(a)).toFixed(2)} ${(Y - R * Math.cos(a)).toFixed(2)}`;
    const path = `M${X} ${Y}L${at(from)}A${R} ${R} 0 ${to - from > Math.PI ? 1 : 0} 1 ${at(to)}Z`;
    const middle = (from + to) / 2;
    from = to;
    const text = lines(s.name);
    return { ...s, path, middle, text, right: Math.sin(middle) >= 0, y: Y - (R + 18) * Math.cos(middle), tall: (text.length + 1) * lineHeight + 6, percent: `${((100 * s.amount) / whole).toFixed(1)}%` };
  });
  // Names on a side stay clear of each other, and above the bottom.
  const bottom = 2 * Y;
  for (const side of [true, false]) {
    const names = drawn.filter((d) => d.right === side).sort((a, b) => a.y - b.y);
    const wanted = names.map((d) => d.y);
    names.forEach((d, i) => (d.y = Math.max(d.y, i ? names[i - 1].y + names[i - 1].tall : 14)));
    // A stack of them is centred on its slices, so their lines stay off the pie.
    const low = names.reduce((n, d, i) => n + d.y - wanted[i], 0) / (names.length || 1);
    for (const d of names) d.y -= low;
    let limit = bottom;
    for (const d of [...names].reverse()) {
      d.y = Math.min(d.y, limit - d.tall + lineHeight);
      limit = d.y - lineHeight;
    }
  }
  const top = Math.min(0, ...drawn.map((d) => d.y - lineHeight));
  return (
    <svg className="pie" viewBox={`0 ${top} 358 ${bottom + 4 - top}`} role="img" aria-label={drawn.map((d) => `${d.name} ${d.percent}`).join(', ')}>
      {drawn.map((d) => (
        <path key={`${d.name} slice`} d={d.path} fill={d.color} onClick={() => d.pick && onPick(d.pick)}>
          <title>{`${d.name} ${peso(Math.round(d.amount * 100) / 100)}`}</title>
        </path>
      ))}
      {drawn.map((d) => {
        const x = d.right ? X + R + 18 : X - R - 18;
        const start = `${(X + (R + 2) * Math.sin(d.middle)).toFixed(1)} ${(Y - (R + 2) * Math.cos(d.middle)).toFixed(1)}`;
        const bend = `${(X + (R + 9) * Math.sin(d.middle)).toFixed(1)} ${(Y - (R + 9) * Math.cos(d.middle)).toFixed(1)}`;
        return (
          <g key={d.name}>
            <path d={`M${start}L${bend}L${X + (d.right ? 1 : -1) * (R + 14)} ${(d.y - 4).toFixed(1)}`} fill="none" stroke={d.color} strokeWidth="1.5" />
            <text textAnchor={d.right ? 'start' : 'end'} y={d.y}>
              {d.text.map((line, i) => (
                <tspan key={i} x={x} dy={i ? lineHeight : 0}>
                  {line}
                </tspan>
              ))}
              <tspan className="percent" x={x} dy={lineHeight}>
                {d.percent}
              </tspan>
            </text>
          </g>
        );
      })}
    </svg>
  );
}
