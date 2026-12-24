import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Roll } from '../components/RollText.tsx';
import { useElementSize } from '../hooks/useElementSize.ts';
import { clock, openAt, type Hours } from '../shared/time.ts';
import { clamp } from './hand.ts';
import { TICK, useRail } from './useRail.ts';

const QUARTER = 15;
/** Ticks nearer to each other than this run together. */
const PITCH = 3.8;
const TALL = 32;
const STUB = 3;

// The ticks rise once a visit, not each time the list is come back to.
let risen = false;

/**
 * The street's day as a scale: a tick to each quarter of an hour, as tall as
 * the number of stalls open then, inked up to the hour shown. It is dragged
 * anywhere along it. “现在” is written under the present, and goes back there.
 */
export function TimeRail({
    span: [from, to],
    hours,
    day,
    at,
    now,
    open,
    onAt,
    onHold,
}: {
    span: [number, number];
    /** The hours of the stalls it counts. */
    hours: readonly Hours[];
    day: number;
    /** The minute shown; null follows the clock. */
    at: number | null;
    now: number;
    /** How many are open at the minute shown. */
    open: number;
    onAt: (at: number | null) => void;
    onHold: (held: boolean) => void;
}) {
    const [row, setRow] = useState<HTMLDivElement | null>(null);
    const { width } = useElementSize(row);
    const quarters = (to - from) / QUARTER;
    // A narrow screen has room for a tick to each half hour.
    const each = width && width / quarters < PITCH ? 2 * QUARTER : QUARTER;
    const count = Math.floor((to - from) / each) + 1;
    const heights = useMemo(() => {
        const open = Array.from({ length: count }, (_, i) => hours.filter(h => openAt(h, { minute: from + i * each, day })).length);
        const most = Math.max(1, ...open);
        return open.map(n => (n ? STUB + 2 + (TALL - STUB - 2) * (n / most) : STUB));
    }, [hours, day, from, each, count]);
    const [still] = useState(risen);
    useEffect(() => void (risen = true), []);

    // Before the first opening and after the last closing the clock is off the scale, and its mark waits at the end.
    const present = clamp(now, from, to);
    const runs = present === now;
    const ticks = useRef<HTMLDivElement>(null);
    const mark = useRef<HTMLSpanElement>(null);
    const flag = useRef<HTMLSpanElement>(null);
    const inked = useRef(-1);
    // Other ticks have no ink yet.
    useLayoutEffect(() => void (inked.current = -1), [each, count]);
    const { box, hand } = useRail({
        min: from,
        max: to,
        value: at ?? (runs ? now : null),
        idle: present,
        // The present is a place to rest too, wherever it falls between two quarters.
        nearest: v => (runs && Math.abs(v - now) < 5 ? now : clamp(Math.round(v / QUARTER) * QUARTER, from, to)),
        reach: QUARTER / 2,
        pull: 0.7,
        step: QUARTER,
        leap: 60,
        throws: 0.07,
        onPick: v => onAt(runs && v === now ? null : v),
        onHold,
        paint(v, width) {
            const share = (v - from) / (to - from);
            const x = TICK / 2 + share * (width - TICK);
            if (mark.current) mark.current.style.transform = `translate3d(${x.toFixed(2)}px, 0, 0) translateX(-50%)`;
            if (flag.current) {
                // The time is centred on the mark, and stops at the ends of the scale; it grows out of the mark's own place.
                const wide = flag.current.offsetWidth;
                const left = clamp(x - wide / 2, 0, Math.max(0, width - wide));
                flag.current.style.transform = `translate3d(${left.toFixed(2)}px, 0, 0)`;
                flag.current.style.setProperty('--from', `${clamp(x - left, 0, wide).toFixed(1)}px`);
            }
            const upTo = Math.floor((v - from) / each + 1e-6);
            const all = ticks.current?.children;
            if (!all || upTo === inked.current) return;
            for (let i = 0; i < all.length; i++) (all[i] as HTMLElement).toggleAttribute('data-on', i <= upTo);
            inked.current = upTo;
        },
    });

    const x = (minute: number) => ((minute - from) / (to - from)) * width;
    const marks = [];
    // An hour every so often, as many as there's room for, making way for “现在”.
    const every = [60, 120, 180, 240, 360].find(m => (m / (to - from)) * width >= 52) ?? 720;
    for (let m = Math.ceil(from / every) * every; m <= to; m += every) marks.push(m);

    return (
        <div>
            <div
                ref={box}
                className="rail pt-7"
                data-rail=""
                role="slider"
                tabIndex={0}
                aria-label="看几点的摊位"
                aria-valuemin={from}
                aria-valuemax={to}
                aria-valuenow={at ?? present}
                aria-valuetext={`${at === null ? '现在 ' : ''}${clock(at ?? now)}，开着 ${open} 个`}
                {...hand}
            >
                <span ref={flag} className="rail-time tabular" aria-hidden="true">
                    <span>
                        <Roll text={clock(at ?? now)} follow />
                    </span>
                </span>
                <div ref={setRow} aria-hidden="true">
                    <div ref={ticks} className={`rail-row ${still ? 'is-still' : ''}`} style={{ height: TALL }}>
                        {heights.map((h, i) => (
                            <span key={`${each}-${i}`} className="rail-tick" style={{ height: h, animationDelay: `${i * 6}ms` }} />
                        ))}
                    </div>
                </div>
                <span ref={mark} className="rail-mark" style={{ height: TALL + 6 }} aria-hidden="true" />
            </div>
            <div className="rail-axis tabular">
                {marks.map(m => (
                    <span key={m} className="rail-hour" data-hidden={Math.abs(x(m) - x(present)) < 38 || undefined} style={{ left: x(m) }} aria-hidden="true">
                        {clock(m)}
                    </span>
                ))}
                <button
                    type="button"
                    className="rail-now"
                    style={{ '--p': (present - from) / (to - from) } as CSSProperties}
                    onClick={() => onAt(null)}
                >
                    现在
                </button>
            </div>
        </div>
    );
}
