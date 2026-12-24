import { useEffect, useLayoutEffect, useRef, type CSSProperties } from 'react';
import { StreetIcon } from '../components/icons/StreetIcon.tsx';
import type { KINDS, KindId } from '../shared/kinds.ts';
import { scrollGlide, scrollOn } from './hand.ts';

/** From the row's left end to its first chip, and from its right end to the island's edge (public.css). */
const START = 28;
const END = 8;
const GAP = 8;
/** How much of its neighbour is shown with a chip that is brought into sight. */
const NEXT = 32;

/** What there is to eat, in a row that runs on under the island's edges. Any number of them can be on. */
export function Kinds({ kinds, on, onToggle }: { kinds: readonly (typeof KINDS)[number][]; on: ReadonlySet<KindId>; onToggle: (kind: KindId) => void }) {
    const row = useRef<HTMLDivElement>(null);

    // The island's edge always cuts through a chip, and that says the row goes on: they stand a little further apart where it wouldn't.
    useLayoutEffect(() => {
        const el = row.current!;
        const space = () => {
            const chip = (el.firstElementChild as HTMLElement | null)?.offsetWidth ?? 0;
            const room = el.clientWidth - START - END;
            const n = room / (chip + GAP);
            const whole = Math.floor(n);
            const seen = kinds.length <= n ? n : n - whole < 0.15 ? whole - 0.25 : Math.min(n, whole + 0.75);
            el.style.gap = `${Math.max(GAP, room / seen - chip).toFixed(2)}px`;
        };
        space();
        const sized = new ResizeObserver(space);
        sized.observe(el);
        return () => sized.disconnect();
    }, [kinds.length]);
    // A mouse's wheel only goes up and down.
    useEffect(() => {
        const el = row.current!;
        const wheel = (e: WheelEvent) => {
            const notch = e.deltaMode === 1 ? e.deltaY * 40 : e.deltaY;
            if (e.ctrlKey || e.deltaX || Math.abs(notch) < 40 || el.scrollWidth <= el.clientWidth) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            scrollOn(el, Math.sign(notch) * Math.min(Math.abs(notch), 160), true);
        };
        el.addEventListener('wheel', wheel, { passive: false });
        return () => el.removeEventListener('wheel', wheel);
    }, []);

    /** One that the edge cuts comes all the way into sight when it's pressed. */
    const show = (chip: HTMLElement) => {
        const el = row.current!;
        const left = chip.offsetLeft - el.offsetLeft;
        const least = left + chip.offsetWidth + END + NEXT - el.clientWidth;
        const most = left - START - NEXT;
        if (el.scrollLeft < least) scrollGlide(el, least, true);
        else if (el.scrollLeft > most) scrollGlide(el, most, true);
    };
    return (
        <div ref={row} className="kinds scrollbar-hide" role="group" aria-label="种类">
            {kinds.map(k => (
                <button
                    key={k.id}
                    type="button"
                    className="kind-chip tap-target"
                    style={{ '--c': k.color } as CSSProperties}
                    aria-pressed={on.has(k.id)}
                    onClick={e => {
                        onToggle(k.id);
                        show(e.currentTarget);
                    }}
                >
                    <StreetIcon name={k.id} size={18} />
                    {k.name}
                </button>
            ))}
        </div>
    );
}
