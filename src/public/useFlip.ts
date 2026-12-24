// Rows that move to their new places when their order changes, each on a spring
// of its own, so one sent elsewhere halfway carries on from where it is.
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';
import { animate, reducedMotion, Spring } from '../lib/spring.ts';
import { clamp } from './hand.ts';

interface Mover {
    el: HTMLElement;
    top: number;
    y: Spring;
}
/** Further than the eye follows, in px: one that has that far to go comes up in its new place instead, from a little to the side it came from. */
const FAR = 330;
const NEAR = 72;

/** Give each row `data-row` with its own key, directly inside `list`; `order` changes whenever they do. */
export function useFlip(list: RefObject<HTMLElement | null>, order: string): void {
    const movers = useRef(new Map<string, Mover>());
    const halt = useRef<(() => void) | null>(null);

    useLayoutEffect(() => {
        const was = movers.current;
        const first = was.size === 0;
        const next = new Map<string, Mover>();
        for (const el of list.current?.querySelectorAll<HTMLElement>(':scope > [data-row]') ?? []) {
            const key = el.dataset.row!;
            const top = el.offsetTop;
            const m = was.get(key);
            const y = m?.y ?? new Spring(0);
            y.x += (m?.top ?? top) - top;
            const far = Math.abs(y.x) > FAR;
            if (far) y.x = clamp(y.x, -NEAR, NEAR);
            // One that wasn't there comes up in its place too: what's in it does, as others may be passing under it.
            if ((far || !m) && !first && !reducedMotion())
                for (const part of el.children) part.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240, easing: 'ease-out' });
            next.set(key, { el, top, y });
        }
        movers.current = next;
        const place = (m: Mover) => {
            const y = m.y.x;
            m.el.style.transform = y ? `translate3d(0, ${y.toFixed(2)}px, 0)` : '';
            // One on a long way passes under the others, which are only making room.
            m.el.style.zIndex = Math.abs(y) > 90 ? '0' : '';
        };
        halt.current?.();
        halt.current = null;
        if (reducedMotion()) for (const m of next.values()) m.y.jump(0);
        for (const m of next.values()) place(m);
        if (![...next.values()].some(m => m.y.x || m.y.v)) return;
        halt.current = animate(dt => {
            let on = false;
            for (const m of next.values()) {
                if (!m.y.x && !m.y.v) continue;
                if (!m.y.step(dt) || Math.abs(m.y.x) + Math.abs(m.y.v) / 40 < 0.1) m.y.jump(0);
                else on = true;
                place(m);
            }
            if (!on) halt.current = null;
            return on;
        });
    }, [list, order]);
    useEffect(
        () => () => {
            halt.current?.();
            halt.current = null;
        },
        [],
    );
}
