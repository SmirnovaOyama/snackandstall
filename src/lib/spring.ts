import { useEffect, useRef, useState } from 'react';

/** How stiff the design system's spring is: at 11 a move is still in about 0.8 s. */
export const W = 11;

export const reducedMotion = (): boolean => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * A critically damped spring that can be sent somewhere else at any moment and
 * carries its speed over: off quickly, settling slowly, never past its mark
 * from rest. Stepped by its exact solution, so it moves the same at 60 and at
 * 120 frames a second.
 */
export class Spring {
    x: number;
    v = 0;
    to: number;
    w: number;
    private wait = 0;
    private next: number | null = null;

    constructor(x: number, w = W) {
        this.x = x;
        this.to = x;
        this.w = w;
    }
    /** Heads for a new value, now or after `delay` seconds. */
    go(to: number, delay = 0): void {
        if (delay > 0) {
            if (this.next === null ? this.to === to : this.next === to) return;
            this.next = to;
            this.wait = delay;
        } else {
            this.next = null;
            this.to = to;
        }
    }
    /** There at once. */
    jump(x: number): void {
        this.x = this.to = x;
        this.v = 0;
        this.next = null;
    }
    /** On by `dt` seconds. Returns whether it is still moving. */
    step(dt: number): boolean {
        if (this.next !== null) {
            this.wait -= dt;
            if (this.wait <= 0) {
                this.to = this.next;
                this.next = null;
            }
        }
        const d = this.x - this.to;
        if (Math.abs(d) < 1e-4 && Math.abs(this.v) < 1e-3) {
            this.x = this.to;
            this.v = 0;
            return this.next !== null;
        }
        const c = this.v + this.w * d;
        const e = Math.exp(-this.w * dt);
        this.x = this.to + (d + c * dt) * e;
        this.v = (this.v - this.w * c * dt) * e;
        return true;
    }
}

/** Runs `frame(dt)` each frame while it returns true. Returns a function that stops it. */
export function animate(frame: (dt: number) => boolean): () => void {
    let last = performance.now();
    let raf = requestAnimationFrame(function tick(t) {
        const dt = Math.min(0.05, Math.max(0.001, (t - last) / 1000));
        last = t;
        raf = frame(dt) ? requestAnimationFrame(tick) : 0;
    });
    return () => cancelAnimationFrame(raf);
}

/** 0 to 1 on the spring: `frame` gets the eased share each frame. Returns a function that stops it. */
export function springTo(frame: (e: number) => void, w = W): () => void {
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
        const s = (t - start) / 1000;
        const rest = (1 + w * s) * Math.exp(-w * s);
        if (rest < 0.002) {
            frame(1);
            return;
        }
        frame(1 - rest);
        raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
}

/** A number that springs to each new value, carrying on from wherever it is. */
export function useSpring(target: number, w = W): number {
    const [shown, setShown] = useState(target);
    const spring = useRef<Spring | null>(null);
    spring.current ??= new Spring(target, w);
    useEffect(() => {
        const s = spring.current!;
        s.w = w;
        if (reducedMotion()) {
            s.jump(target);
            setShown(target);
            return;
        }
        s.go(target);
        return animate(dt => {
            const moving = s.step(dt);
            setShown(s.x);
            return moving;
        });
    }, [target, w]);
    return shown;
}

/** For a `.disclosure` whose content is mounted only while open: true while
 *  open and for the fold's length after, so there is something to fold shut. */
export function useKept(open: boolean): boolean {
    const [kept, setKept] = useState(open);
    useEffect(() => {
        if (open) {
            setKept(true);
            return;
        }
        if (reducedMotion()) {
            setKept(false);
            return;
        }
        const t = setTimeout(() => setKept(false), 560);
        return () => clearTimeout(t);
    }, [open]);
    return open || kept;
}
