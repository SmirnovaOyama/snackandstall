// The phone's sheet under a finger, apart from React.
//
// It has three stops. A finger anywhere on it moves it 1:1 from wherever it is,
// still moving or not; let go, it runs on with its speed to the stop it would
// reach, and past the first and last of them it gives less and less. What's in
// it scrolls only at full, and the two hand over in the middle of a pull: up
// past full the list goes on, and down past the list's top the sheet comes.
import { animate, reducedMotion, Spring, W } from '../lib/spring.ts';
import { clamp, give, scrollGlide, scrollStop, Speed } from './hand.ts';

export type Stop = 'low' | 'half' | 'full';
/** From the window's foot to the sheet's upper edge at each stop, in px. */
export type Stops = Record<Stop, number>;
const ORDER: readonly Stop[] = ['low', 'half', 'full'];

/** A throw runs on for its speed times this, in seconds. */
const GLIDE = 0.26;
/** What a list thrown from here slows down by, the way the phone's own lists do. */
const LIST_GLIDE = 0.5;
/** A touch has no direction until it has gone this far. */
const SLOP = 6;
/** How far it gives above its highest stop, and below its lowest. */
const ABOVE = 14;
const BELOW = 90;
/** The stiffest a throw makes its spring. */
const FAST = 30;

interface Grip {
    id: number;
    /** `browser`: the list is scrolling by itself. `none`: this one is about something else. */
    mode: 'waiting' | 'sheet' | 'browser' | 'none';
    /** Where the pull is counted from, and where the finger last was. */
    x: number;
    y: number;
    last: number;
    /** How high the sheet was there, with what was scrolled of its list. */
    base: number;
    /** Whether the finger is on the part that scrolls. */
    list: boolean;
    target: Element;
}
const MOUSE = -1;

export class SheetHand {
    stop: Stop = 'low';
    private stops: Stops = { low: 0, half: 0, full: 0 };
    /** Where the hand or the spring has it, before the ends give. */
    private readonly at = new Spring(0);
    private readonly speed = new Speed();
    private readonly box: HTMLElement;
    private readonly draw: (height: number, stops: Stops) => void;
    private body: HTMLElement | null = null;
    private grip: Grip | null = null;
    private halt: (() => void) | null = null;
    private haltList: (() => void) | null = null;
    private wheel = { at: 0, sum: 0, ours: false, done: false };
    /** Whether the last thing pressed was a key. */
    private keyed = false;
    /** Whether it has been put at a stop yet. */
    placed = false;

    constructor(box: HTMLElement, draw: (height: number, stops: Stops) => void) {
        this.box = box;
        this.draw = draw;
    }

    /** New heights for the stops. A sheet at rest goes along with its own; one in a hand stays in the hand. */
    setStops(stops: Stops, still: boolean): void {
        this.stops = stops;
        if (this.grip?.mode === 'sheet') this.paint();
        else if (still || !this.placed) {
            this.end();
            this.at.jump(stops[this.stop]);
            this.placed = true;
            this.paint();
        } else if (this.at.to !== stops[this.stop]) this.go(this.stop);
        else this.paint();
    }
    setBody(body: HTMLElement | null): void {
        this.haltList?.();
        this.haltList = null;
        this.body = body;
    }
    /** To a stop, from wherever it is and at the speed it has. */
    go(stop: Stop): void {
        if (this.grip?.mode === 'sheet') this.drop();
        this.send(stop, this.at.v, W);
    }

    /** What is seen of it: 1:1 between the ends, giving past them. */
    private height(): number {
        const { low, full } = this.stops;
        const x = this.at.x;
        return x > full ? full + give(x - full, ABOVE) : x < low ? low - give(low - x, BELOW) : x;
    }
    private get isFull(): boolean {
        return this.at.x >= this.stops.full - 0.5;
    }
    private paint(): void {
        this.box.toggleAttribute('data-full', this.isFull);
        this.draw(this.height(), this.stops);
    }
    private end(): void {
        this.halt?.();
        this.halt = null;
    }
    private send(stop: Stop, v: number, w: number): void {
        this.stop = stop;
        this.at.go(this.stops[stop]);
        this.at.v = v;
        this.at.w = w;
        if (stop !== 'full' && this.body && this.body.scrollTop > 0) scrollGlide(this.body, 0);
        this.end();
        if (reducedMotion()) {
            this.at.jump(this.stops[stop]);
            this.paint();
            return;
        }
        this.halt = animate(dt => {
            const moving = this.at.step(dt) && Math.abs(this.at.x - this.at.to) + Math.abs(this.at.v) / 40 > 0.3;
            if (!moving) {
                this.at.jump(this.at.to);
                this.halt = null;
            }
            this.paint();
            return moving;
        });
    }
    /** Lets go of it at a speed: to the stop nearest to where that would take it. */
    private throwIt(v: number): void {
        const lands = this.at.x + v * GLIDE;
        const stop = ORDER.reduce((a, b) => (Math.abs(this.stops[b] - lands) < Math.abs(this.stops[a] - lands) ? b : a));
        const far = this.stops[stop] - this.at.x;
        // A spring as stiff as the throw is fast, so that it comes to rest on the stop from the hand's own speed, not past it.
        this.send(stop, v, far * v > 0 ? clamp(v / far, W, FAST) : W);
    }

    // ── a pull ───────────────────────────────────────────────────────────

    private begin(id: number, x: number, y: number, t: number, target: Element): void {
        const on = this.halt && (Math.abs(this.at.x - this.at.to) > 10 || Math.abs(this.at.v) > 80);
        this.haltList?.();
        this.haltList = null;
        if (this.body) scrollStop(this.body);
        const g: Grip = { id, mode: 'waiting', x, y, last: y, base: 0, list: Boolean(this.body?.contains(target)), target };
        this.grip = g;
        this.speed.start(t, -y);
        // Caught on its way: held at once, where it is.
        if (on) this.hold(g, y);
    }
    /** Whether a finger going up or down here moves the sheet, and not the list. */
    private ours(g: Grip, dy: number): boolean {
        const body = this.body;
        if (!g.list || !body || !this.isFull || body.scrollHeight <= body.clientHeight) return true;
        return dy > 0 && body.scrollTop <= 0;
    }
    /** Takes hold of the sheet: from here on it goes with the finger, counted from where the finger was at `y`. */
    private hold(g: Grip, y: number): void {
        // The browser is scrolling the list under this very finger: that ends here.
        if (g.mode === 'browser' && this.body) this.body.style.overflowY = 'hidden';
        this.end();
        g.mode = 'sheet';
        g.y = y;
        g.base = this.at.x + (g.list && this.isFull ? (this.body?.scrollTop ?? 0) : 0);
        this.at.jump(this.at.x);
        this.box.dataset.pulled = '';
    }
    private pull(g: Grip, y: number): void {
        const { full } = this.stops;
        const body = this.body;
        const room = g.list && body ? body.scrollHeight - body.clientHeight : 0;
        const x = g.base + g.y - y;
        if (body && room > 0 && x > full) {
            body.scrollTop = Math.min(x - full, room);
            this.at.jump(full + Math.max(0, x - full - room));
        } else {
            if (body && room > 0 && this.isFull) body.scrollTop = 0;
            this.at.jump(x);
        }
        this.paint();
    }
    private drop(): void {
        this.grip = null;
        delete this.box.dataset.pulled;
        if (this.body) this.body.style.overflowY = '';
    }
    private release(g: Grip, t: number | null): void {
        const v = t === null ? 0 : clamp(this.speed.at(t), -6000, 6000);
        this.drop();
        if (g.list && this.isFull && this.body && this.body.scrollTop > 0) this.throwList(this.body, v);
        else this.throwIt(v);
    }
    /** The list runs on when a pull that went over into it is let go. */
    private throwList(body: HTMLElement, v: number): void {
        this.at.jump(this.stops.full);
        this.stop = 'full';
        this.paint();
        const end = body.scrollHeight - body.clientHeight;
        let at = body.scrollTop;
        if (reducedMotion() || Math.abs(v) < 40) return;
        this.haltList = animate(dt => {
            const slows = Math.exp(-dt / LIST_GLIDE);
            at += v * LIST_GLIDE * (1 - slows);
            v *= slows;
            body.scrollTop = at;
            return Math.abs(v) > 12 && at > 0 && at < end;
        });
    }

    /** Where a waiting pull went: up or down it moves something, sideways it is no pull at all. */
    private moved(g: Grip, x: number, y: number, t: number, e: Event): void {
        this.speed.add(t, -y);
        const dy = y - g.y;
        if (g.mode === 'waiting') {
            // A rail under the finger has taken it.
            if (g.target.closest('[data-held]')) g.mode = 'none';
            else if (Math.hypot(x - g.x, dy) < SLOP) {
                // Safari goes by a touch's first moves: once it has begun to scroll it can't be asked not to.
                if (e.cancelable && Math.abs(dy) > Math.abs(x - g.x) && this.ours(g, dy)) e.preventDefault();
            } else if (Math.abs(x - g.x) > Math.abs(dy)) g.mode = 'none';
            else if (this.ours(g, dy)) this.hold(g, g.y + Math.sign(dy) * SLOP);
            else g.mode = 'browser';
        } else if (g.mode === 'browser' && y > g.last && this.body && this.body.scrollTop <= 0) this.hold(g, y);
        g.last = y;
        if (g.mode !== 'sheet') return;
        if (e.cancelable) e.preventDefault();
        this.pull(g, y);
    }

    private readonly touchStart = (e: TouchEvent) => {
        const t = e.changedTouches[0]!;
        if (!this.grip) this.begin(t.identifier, t.clientX, t.clientY, e.timeStamp, e.target as Element);
    };
    private readonly touchMove = (e: TouchEvent) => {
        const g = this.grip;
        const t = g && Array.from(e.changedTouches).find(t => t.identifier === g.id);
        if (g && t) this.moved(g, t.clientX, t.clientY, e.timeStamp, e);
    };
    private readonly touchEnd = (e: TouchEvent) => {
        const g = this.grip;
        if (!g || !Array.from(e.changedTouches).some(t => t.identifier === g.id)) return;
        if (g.mode === 'sheet') {
            // A pull isn't a tap on whatever it ended on.
            if (e.cancelable) e.preventDefault();
            this.release(g, e.type === 'touchend' ? e.timeStamp : null);
            return;
        }
        this.drop();
        if (g.mode !== 'waiting' || e.type !== 'touchend') return;
        // A field is brought up before it gets the keyboard, or Safari shoves the whole page about to make room.
        const field = g.target.closest<HTMLElement>('input, textarea');
        if (!field || field === document.activeElement || this.stop === 'full') return;
        if (e.cancelable) e.preventDefault();
        this.go('full');
        field.focus({ preventScroll: true });
    };

    // A mouse in a narrow window pulls it too, by anything that isn't a field or a rail.
    private readonly mouseDown = (e: PointerEvent) => {
        const target = e.target as Element;
        if (e.pointerType !== 'mouse' || e.button !== 0 || this.grip || target.closest('input, textarea, [data-rail]')) return;
        if (this.isFull && this.body?.contains(target)) return;
        this.begin(MOUSE, e.clientX, e.clientY, e.timeStamp, target);
        window.addEventListener('pointermove', this.mouseMove);
        window.addEventListener('pointerup', this.mouseUp);
        window.addEventListener('pointercancel', this.mouseUp);
    };
    private readonly mouseMove = (e: PointerEvent) => {
        if (this.grip?.id === MOUSE) this.moved(this.grip, e.clientX, e.clientY, e.timeStamp, e);
    };
    private readonly mouseUp = (e: PointerEvent) => {
        this.letMouse();
        const g = this.grip;
        if (g?.id !== MOUSE) return;
        if (g.mode !== 'sheet') {
            this.drop();
            return;
        }
        this.release(g, e.type === 'pointerup' ? e.timeStamp : null);
        const swallow = (c: MouseEvent) => {
            c.preventDefault();
            c.stopPropagation();
        };
        window.addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', swallow, { capture: true }));
    };
    private letMouse(): void {
        window.removeEventListener('pointermove', this.mouseMove);
        window.removeEventListener('pointerup', this.mouseUp);
        window.removeEventListener('pointercancel', this.mouseUp);
    }

    /** The wheel takes it a stop at a time, one to each push of it, until the list has something to scroll. */
    private readonly wheeled = (e: WheelEvent) => {
        if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
        const w = this.wheel;
        if (e.timeStamp - w.at > 180) {
            const list = this.body?.contains(e.target as Node);
            w.ours = !this.isFull || !list || (e.deltaY < 0 && this.body!.scrollTop <= 0);
            w.sum = 0;
            w.done = false;
        }
        w.at = e.timeStamp;
        if (!w.ours) return;
        e.preventDefault();
        w.sum += e.deltaMode ? e.deltaY * 16 : e.deltaY;
        if (w.done || Math.abs(w.sum) < 20) return;
        w.done = true;
        const next = ORDER[ORDER.indexOf(this.stop) + Math.sign(w.sum)];
        if (next) this.go(next);
    };
    /** Reached by the keyboard, or typed in: what has the focus is brought into sight. */
    private readonly focused = (e: FocusEvent) => {
        const el = e.target as Element;
        if (this.stop !== 'full' && (el.matches('input, textarea') || (this.keyed && this.body?.contains(el)))) this.go('full');
    };
    private readonly pressed = (e: Event) => void (this.keyed = e.type === 'keydown');

    /** Listens to the hands on it. Returns what stops that. */
    listen(): () => void {
        const { box } = this;
        box.addEventListener('touchstart', this.touchStart, { passive: true });
        box.addEventListener('touchmove', this.touchMove, { passive: false });
        box.addEventListener('touchend', this.touchEnd, { passive: false });
        box.addEventListener('touchcancel', this.touchEnd);
        box.addEventListener('pointerdown', this.mouseDown);
        box.addEventListener('wheel', this.wheeled, { passive: false });
        box.addEventListener('focusin', this.focused);
        window.addEventListener('keydown', this.pressed, true);
        window.addEventListener('pointerdown', this.pressed, true);
        return () => {
            box.removeEventListener('touchstart', this.touchStart);
            box.removeEventListener('touchmove', this.touchMove);
            box.removeEventListener('touchend', this.touchEnd);
            box.removeEventListener('touchcancel', this.touchEnd);
            box.removeEventListener('pointerdown', this.mouseDown);
            box.removeEventListener('wheel', this.wheeled);
            box.removeEventListener('focusin', this.focused);
            window.removeEventListener('keydown', this.pressed, true);
            window.removeEventListener('pointerdown', this.pressed, true);
            this.letMouse();
            this.drop();
            this.end();
            this.haltList?.();
        };
    }
}
