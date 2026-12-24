// How things here answer a hand: what gives past its end, how fast a finger was
// going when it let go, and a place that follows something exactly but glides
// when it is sent elsewhere.
import { animate, reducedMotion, Spring, W } from '../lib/spring.ts';

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** How far a thing gives when it is pulled `over` px past its end: less and less, and never `room`. */
export const give = (over: number, room: number): number => room * (1 - 1 / ((over * 0.55) / room + 1));

/** How fast a finger is going, over its last 80 ms: one that stopped before it let go throws nothing. */
export class Speed {
    private seen: { t: number; x: number }[] = [];

    start(t: number, x: number): void {
        this.seen = [{ t, x }];
    }
    add(t: number, x: number): void {
        this.seen.push({ t, x });
        while (this.seen.length > 2 && t - this.seen[1]!.t > 80) this.seen.shift();
    }
    /** In px a second, at the moment `t`. */
    at(t: number): number {
        const to = this.seen[this.seen.length - 1];
        const from = this.seen.find((p, i) => to!.t - p.t <= 80 || i === this.seen.length - 2);
        if (!to || !from || to.t - from.t < 6 || t - to.t > 100) return 0;
        // Its moves come at an even pace: what it has waited beyond that since the last, it stood still.
        const pace = (to.t - from.t) / Math.max(1, this.seen.length - 1 - this.seen.indexOf(from));
        return ((to.x - from.x) / (to.t - from.t + Math.max(0, t - to.t - 1.5 * pace))) * 1000;
    }
}

/**
 * A place, as an anchor and an offset from it that the spring takes back to
 * nothing. What moves the anchor by hand is followed in the same frame; sent
 * to another anchor it sets out from where it is, at the speed it has.
 */
export class Follow {
    at: number;
    private readonly off: Spring;

    constructor(at: number, w = W) {
        this.at = at;
        this.off = new Spring(0, w);
    }
    get x(): number {
        return this.at + this.off.x;
    }
    /** The anchor itself moved: along with it, at once. */
    carry(at: number): void {
        this.at = at;
    }
    /** It belongs somewhere else now: it glides there. `v` is its speed as it sets out, if a hand gave it one. */
    send(at: number, v?: number): void {
        this.off.x += this.at - at;
        if (v !== undefined) this.off.v = v;
        this.at = at;
    }
    jump(at: number): void {
        this.at = at;
        this.off.jump(0);
    }
    step(dt: number): boolean {
        return this.off.step(dt);
    }
}

const glides = new WeakMap<HTMLElement, { spring: Spring; stop: () => void }>();
/**
 * Scrolls a box to `to` on the spring, down or `across`. A hand on it, or the
 * wheel, stops it there. Where there isn't that much to scroll yet it goes as
 * far as there is: what is in it may still be unfolding.
 */
export function scrollGlide(box: HTMLElement, to: number, across = false): void {
    const side = across ? 'scrollLeft' : 'scrollTop';
    const end = Math.max(0, to);
    const going = glides.get(box);
    if (reducedMotion()) {
        going?.stop();
        box[side] = end;
        return;
    }
    if (going) {
        going.spring.go(end);
        return;
    }
    if (Math.abs(box[side] - end) < 1) return;
    const spring = new Spring(box[side]);
    spring.go(end);
    const halt = animate(dt => {
        const moving = spring.step(dt) && Math.abs(spring.x - spring.to) + Math.abs(spring.v) / 60 > 0.2;
        box[side] = moving ? spring.x : spring.to;
        if (!moving) stop();
        return moving;
    });
    const stop = () => {
        halt();
        glides.delete(box);
        for (const type of HANDS) box.removeEventListener(type, stop);
    };
    for (const type of HANDS) box.addEventListener(type, stop, { passive: true });
    glides.set(box, { spring, stop });
}
const HANDS = ['wheel', 'touchstart', 'pointerdown'] as const;
export const scrollStop = (box: HTMLElement): void => glides.get(box)?.stop();
/** On by `by` from where it is going, and no further than its ends. */
export function scrollOn(box: HTMLElement, by: number, across = false): void {
    const most = across ? box.scrollWidth - box.clientWidth : box.scrollHeight - box.clientHeight;
    scrollGlide(box, clamp((glides.get(box)?.spring.to ?? (across ? box.scrollLeft : box.scrollTop)) + by, 0, Math.max(0, most)), across);
}
