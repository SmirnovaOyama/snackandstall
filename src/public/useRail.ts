// A scale under a finger: what the hour's rail and the score's share.
//
// The mark is where the finger is, but every place it can rest pulls at it a
// little, so it goes from one to the next as over fine teeth. Pressed far off,
// it runs to the finger on the spring; let go, it settles on its place with
// the speed the hand gave it. Drawn by writing to the DOM each frame.
import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent as Press } from 'react';
import { animate, reducedMotion } from '../lib/spring.ts';
import { clamp, Follow, give, Speed } from './hand.ts';

export interface RailSpec {
    min: number;
    max: number;
    /** What is chosen, where the mark rests; null for nothing yet, and then it stands at `idle`. */
    value: number | null;
    idle?: number;
    /** The place nearest to a value. */
    nearest: (v: number) => number;
    /** Half the way from one place to the next. */
    reach: number;
    /** How hard the places pull: 0 not at all, 1 a good deal. */
    pull: number;
    /** What an arrow key moves by, and Page Up. */
    step: number;
    leap: number;
    /** Lets a throw run on for this long, in seconds. */
    throws?: number;
    /** Draws the mark at a value, which may lie between two places or a touch past an end. */
    paint: (v: number, width: number) => void;
    onPick: (v: number) => void;
    /** A finger has it, or has let go. */
    onHold?: (held: boolean) => void;
}

/** A tick's own width: the scale runs from the middle of its first to the middle of its last. */
export const TICK = 1.5;
/** How far a mark can be pulled past an end, in px. */
const ROOM = 9;
/** A finger this far along, or this long still, means the rail and not the page under it. */
const SLOP = 5;
const REST_MS = 130;
const STIFF = 17;
/** Let go slower than this, in px a second, it stays where the finger left it; only what's faster is a throw. */
const THROWN = 300;

interface Hold {
    id: number;
    x: number;
    y: number;
    timer: number;
    /** Whether the rail has taken the press, or is still finding out what it is. */
    on: boolean;
    speed: Speed;
}

export function useRail(spec: RailSpec) {
    const box = useRef<HTMLDivElement>(null);
    const now = useRef(spec);
    now.current = spec;
    const mark = useRef<Follow | null>(null);
    mark.current ??= new Follow(spec.value ?? spec.idle ?? spec.min, STIFF);
    const hold = useRef<Hold | null>(null);
    const halt = useRef<(() => void) | null>(null);
    const picked = useRef(spec.value);

    const paint = () => {
        if (box.current) now.current.paint(mark.current!.x, box.current.clientWidth);
    };
    const run = () => {
        if (reducedMotion()) mark.current!.jump(mark.current!.at);
        paint();
        halt.current ??= animate(dt => {
            const moving = mark.current!.step(dt);
            paint();
            if (!moving) halt.current = null;
            return moving;
        });
    };

    // Sent somewhere from outside: “现在”, a key, or the minute going by.
    useLayoutEffect(() => {
        picked.current = spec.value;
        const rests = spec.value ?? spec.idle ?? spec.min;
        if (hold.current?.on || mark.current!.at === rests) return;
        mark.current!.send(rests);
        run();
    });
    // Another width or another scale is drawn again as it stands.
    useLayoutEffect(paint);
    useEffect(() => {
        const el = box.current!;
        const again = new ResizeObserver(paint);
        again.observe(el);
        // While the rail has the finger the page under it stays still.
        const keep = (e: TouchEvent) => {
            if (hold.current?.on && e.cancelable) e.preventDefault();
        };
        el.addEventListener('touchmove', keep, { passive: false });
        return () => {
            again.disconnect();
            el.removeEventListener('touchmove', keep);
            clearTimeout(hold.current?.timer);
            halt.current?.();
            halt.current = null;
        };
    }, []);

    /** Values to a px, and the value under a point of the window, past the ends too. */
    const scale = () => {
        const { min, max } = now.current;
        const r = box.current!.getBoundingClientRect();
        const per = (max - min) / Math.max(1, r.width - TICK);
        return { per, at: (x: number) => min + (x - r.left - TICK / 2) * per };
    };
    /** Where the mark stands for a finger at `v`: drawn to the nearest place, giving a little past the ends. */
    const under = (v: number, per: number): number => {
        const { min, max, nearest, reach, pull } = now.current;
        if (v < min) return min - give((min - v) / per, ROOM) * per;
        if (v > max) return max + give((v - max) / per, ROOM) * per;
        const n = nearest(v);
        const off = clamp(Math.abs(v - n) / reach, 0, 1);
        return n + (v - n) * (1 - pull + pull * off * off);
    };
    const pick = (v: number) => {
        const { min, max, nearest, onPick } = now.current;
        const n = nearest(clamp(v, min, max));
        if (n === picked.current) return n;
        picked.current = n;
        onPick(n);
        return n;
    };

    const take = (h: Hold, x: number) => {
        clearTimeout(h.timer);
        // The finger came down to stop the sheet, which has it already.
        if (box.current!.closest('[data-pulled]')) {
            hold.current = null;
            return;
        }
        h.on = true;
        now.current.onHold?.(true);
        box.current!.dataset.held = '';
        try {
            box.current!.setPointerCapture(h.id);
        } catch {
            // Already let go.
        }
        const { per, at } = scale();
        mark.current!.send(under(at(x), per));
        pick(at(x));
        run();
    };
    const drop = (h: Hold, t: number | null) => {
        clearTimeout(h.timer);
        hold.current = null;
        if (!h.on) return;
        delete box.current!.dataset.held;
        const { per, at } = scale();
        const v = t === null ? 0 : clamp(h.speed.at(t), -2400, 2400);
        const on = Math.sign(v) * Math.max(0, Math.abs(v) - THROWN) * (now.current.throws ?? 0);
        mark.current!.send(pick(at(h.x + on)), v * per);
        now.current.onHold?.(false);
        run();
    };

    const hand = {
        onPointerDown(e: Press<HTMLDivElement>) {
            if (e.button !== 0 || hold.current) return;
            const h: Hold = { id: e.pointerId, x: e.clientX, y: e.clientY, timer: 0, on: false, speed: new Speed() };
            h.speed.start(e.timeStamp, e.clientX);
            hold.current = h;
            // A mouse means it. A finger may be on its way to pull the sheet: the rail waits to see which way it goes.
            if (e.pointerType === 'mouse') take(h, e.clientX);
            else h.timer = window.setTimeout(() => take(h, h.x), REST_MS);
        },
        onPointerMove(e: Press<HTMLDivElement>) {
            const h = hold.current;
            if (!h || h.id !== e.pointerId) return;
            h.speed.add(e.timeStamp, e.clientX);
            if (!h.on) {
                const dx = Math.abs(e.clientX - h.x);
                const dy = Math.abs(e.clientY - h.y);
                if (Math.max(dx, dy) < SLOP) return;
                if (dy > dx) {
                    clearTimeout(h.timer);
                    hold.current = null;
                    return;
                }
                take(h, e.clientX);
                if (!h.on) return;
            }
            h.x = e.clientX;
            const { per, at } = scale();
            mark.current!.carry(under(at(h.x), per));
            pick(at(h.x));
            paint();
        },
        onPointerUp(e: Press<HTMLDivElement>) {
            const h = hold.current;
            if (!h || h.id !== e.pointerId) return;
            // A tap is a press that was over before the rail took it.
            if (!h.on) take(h, h.x);
            drop(h, e.timeStamp);
        },
        onPointerCancel(e: Press<HTMLDivElement>) {
            const h = hold.current;
            if (h && h.id === e.pointerId) drop(h, null);
        },
        onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
            const { min, max, step, leap, nearest } = now.current;
            const from = nearest(picked.current ?? min);
            const to = {
                ArrowRight: from + step,
                ArrowUp: from + step,
                ArrowLeft: from - step,
                ArrowDown: from - step,
                PageUp: from + leap,
                PageDown: from - leap,
                Home: min,
                End: max,
            }[e.key];
            if (to === undefined) return;
            e.preventDefault();
            pick(to);
        },
    };
    return { box, hand };
}
