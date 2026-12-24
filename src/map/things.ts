// What is on the map, as it is drawn at this moment. Every number an item is
// drawn by is a spring, so any change of the map, undo included, moves things
// from wherever they are to where they now belong.
import { Spring, W } from '../lib/spring.ts';
import type { Item, Pt } from '../shared/map.ts';
import type { Face } from './types.ts';

/** How stiff a thing is while the hand has it: with it to within a frame or two. */
const HELD = 90;

/** A mark's glyph and whatever is written at a thing: what labels.ts lets show. */
export interface Standing {
    /** 1 while it has the room, 0 while something more important stands there. */
    glyph: Spring;
    word: Spring;
    /** How much of the word the zoom leaves to see, 0 to 1. */
    want: number;
    /** How far a word has stepped aside, in px. */
    dx: Spring;
    dy: Spring;
    /** Whether that has been settled before: the first time it is so at once. */
    set: boolean;
}

export interface Thing {
    item: Item;
    /** Where it is, its size and its turn. A road uses `w` for its width. */
    x: Spring;
    y: Spring;
    w: Spring;
    h: Spring;
    r: Spring;
    /** A road's points: x, y, x, y. */
    pts: Spring[];
    /** 0 before it has come and once it has gone, 1 while it stands. */
    here: Spring;
    /** A stall's awning: 0 rolled in, 1 out. */
    awning: Spring;
    /** 1 while it matches the filter, 0 stepped back. */
    match: Spring;
    /** How much larger it is drawn, pointed at or invited: 0.05 is 105%. */
    lift: Spring;
    /** Opened to take a vendor. */
    invite: Spring;
    /** Chosen in the editor. */
    chosen: Spring;
    /** 0 an empty pitch, 1 a stall somebody stands at. */
    taken: Spring;
    /** 0 still showing `was`, 1 showing `face`. */
    swap: Spring;
    /** Where an area's name sits, from its middle. */
    nx: Spring;
    ny: Spring;
    /** How much clear ground there is around an area's name, in metres: half its height. */
    room: number;
    label: Standing;
    face: Face | null;
    was: Face | null;
    /** Taken off the map, and on its way out. */
    gone: boolean;
    /** Has yet to be told who stands at it and whether it's open. */
    fresh: boolean;
    all: Spring[];
    busy: boolean;
}

export function make(item: Item): Thing {
    const box = item.t === 'stall' || item.t === 'area' ? item : null;
    const first = item.t === 'road' ? item.pts[0]! : item;
    const t: Thing = {
        item,
        x: new Spring(first.x),
        y: new Spring(first.y),
        w: new Spring(item.t === 'road' ? item.width : (box?.w ?? 0)),
        h: new Spring(box?.h ?? 0),
        r: new Spring(box?.r ?? 0),
        pts: [],
        here: new Spring(0, 12),
        awning: new Spring(0, 8.5),
        match: new Spring(1, 12),
        lift: new Spring(0, 20),
        invite: new Spring(0, 18),
        chosen: new Spring(0, 20),
        taken: new Spring(0, 12),
        swap: new Spring(1, 12),
        nx: new Spring(0),
        ny: new Spring(0),
        room: 0,
        label: { glyph: new Spring(1, 16), word: new Spring(1, 16), want: 0, dx: new Spring(0, 18), dy: new Spring(0, 18), set: false },
        face: null,
        was: null,
        gone: false,
        fresh: true,
        all: [],
        busy: true,
    };
    t.all = [t.x, t.y, t.w, t.h, t.r, t.here, t.awning, t.match, t.lift, t.invite, t.chosen, t.taken, t.swap, t.nx, t.ny];
    place(t, item, true);
    return t;
}

/** Sends a spring somewhere, or puts it there. */
export const aim = (s: Spring, to: number, still: boolean, delay = 0): void => (still ? s.jump(to) : s.go(to, delay));

/** Heads for where the item now is. */
export function place(t: Thing, item: Item, still: boolean): void {
    t.item = item;
    t.busy = true;
    if (item.t === 'road') {
        aim(t.w, item.width, still);
        const before = t.pts.length;
        // A new point comes out of the one before it, so a road grows from its end.
        for (let i = before; i < item.pts.length * 2; i++) {
            const s = new Spring(i > 1 ? t.pts[i - 2]!.x : i ? item.pts[0]!.y : item.pts[0]!.x, t.x.w);
            t.pts.push(s);
            t.all.push(s);
        }
        if (t.pts.length > item.pts.length * 2) {
            const cut = new Set(t.pts.splice(item.pts.length * 2));
            t.all = t.all.filter(s => !cut.has(s));
        }
        item.pts.forEach((p, i) => {
            aim(t.pts[2 * i]!, p.x, still);
            aim(t.pts[2 * i + 1]!, p.y, still);
        });
        return;
    }
    aim(t.x, item.x, still);
    aim(t.y, item.y, still);
    if (item.t !== 'stall' && item.t !== 'area') return;
    aim(t.w, item.w, still);
    aim(t.h, item.h, still);
    // The short way round.
    aim(t.r, still ? item.r : t.r.x + ((((item.r - t.r.x + 180) % 360) + 360) % 360) - 180, still);
}

/** While the hand has it, it keeps up; let go, it settles as everything does. */
export function grab(t: Thing, held: boolean): void {
    for (const s of [t.x, t.y, t.w, t.h, t.r, ...t.pts]) s.w = held ? HELD : W;
}

export function stepThing(t: Thing, dt: number): boolean {
    if (!t.busy) return false;
    let on = false;
    for (const s of t.all) if (s.step(dt)) on = true;
    t.busy = on;
    return on;
}

/** The middle of a thing, where it is drawn now. */
export function middle(t: Thing): Pt {
    if (t.item.t !== 'road') return { x: t.x.x, y: t.y.x };
    let len = 0;
    const steps: number[] = [];
    for (let i = 2; i < t.pts.length; i += 2) {
        const d = Math.hypot(t.pts[i]!.x - t.pts[i - 2]!.x, t.pts[i + 1]!.x - t.pts[i - 1]!.x);
        steps.push(d);
        len += d;
    }
    let left = len / 2;
    for (const [n, d] of steps.entries()) {
        if (left > d) {
            left -= d;
            continue;
        }
        const k = d ? left / d : 0;
        const [ax, ay, bx, by] = [0, 1, 2, 3].map(i => t.pts[2 * n + i]!.x) as [number, number, number, number];
        return { x: ax + (bx - ax) * k, y: ay + (by - ay) * k };
    }
    return { x: t.pts[0]!.x, y: t.pts[1]!.x };
}
