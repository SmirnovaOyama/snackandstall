// Catching: whatever is being moved, sized or drawn settles on the edges and
// centres of what's near it, or on the half-metre grid, once it's a few pixels
// away. Alt frees it (the tools simply don't ask).
import { turn, type Box, type Item, type MapDoc, type Pt } from '../../shared/map.ts';
import { degrees } from './shape.ts';

/** A line that says what lines up with what, on the ground. */
export interface Guide {
    a: Pt;
    b: Pt;
}
export interface Caught {
    dx: number;
    dy: number;
    /** Whether something near it was caught along x or y (its own x and y, for a turned one). */
    u: boolean;
    v: boolean;
    guides: Guide[];
}

export const GRID = 0.5;
const CATCH_PX = 6;
/** Farther than this on screen, lining up with something means nothing to the eye. */
const NEAR_PX = 340;
/** How far a guide runs past the things it joins. */
const PAST_PX = 10;

/** What there is to line up with: everything but what's being moved. A road counts by its points, and only where `roads` asks. */
export function around(doc: MapDoc, except: readonly string[] = [], roads = false): Box[] {
    const own = new Set(except);
    return doc.items.flatMap((i: Item): Box[] => {
        if (own.has(i.id) || i.t === 'text') return [];
        if (i.t === 'road') return roads ? i.pts.map(p => ({ ...p, w: 0, h: 0, r: 0 })) : [];
        return i.t === 'mark' ? [{ x: i.x, y: i.y, w: 0, h: 0, r: 0 }] : [i];
    });
}

/** A box as seen along the axes of the one being moved: its middle, and how far it reaches each way. */
interface Seen {
    u: number;
    v: number;
    eu: number;
    ev: number;
}
function see(b: Box, axis: number): Seen {
    const p = turn(b, -axis);
    const off = (((b.r - axis) % 180) + 180) % 180;
    const flat = off < 0.6 || off > 179.4;
    const upright = Math.abs(off - 90) < 0.6;
    // One that stands at some other angle has no side to line up with, only its middle.
    return { u: p.x, v: p.y, eu: flat ? b.w / 2 : upright ? b.h / 2 : 0, ev: flat ? b.h / 2 : upright ? b.w / 2 : 0 };
}

interface Hold {
    d: number;
    /** The line it was caught by; for a gap, the two edges the gap is between. */
    at: number;
    gap?: [number, number];
    by: Seen;
    far: number;
}
/** The nearest line of theirs to a line of mine: middles with middles, sides with sides, a point with any. */
function hold(me: Seen, others: readonly Seen[], dir: 'u' | 'v', reach: number, gap: number | undefined): Hold | null {
    const [c, e, across] = dir === 'u' ? (['u', 'eu', 'v'] as const) : (['v', 'ev', 'u'] as const);
    const ea = dir === 'u' ? 'ev' : 'eu';
    let best: Hold | null = null;
    const offer = (h: Hold) => {
        if (Math.abs(h.d) > reach) return;
        // As good as each other to within a hair: the nearer thing wins.
        const better = !best || Math.abs(h.d) < Math.abs(best.d) - 1e-3 || (Math.abs(h.d) < Math.abs(best.d) + 1e-3 && h.far < best.far);
        if (better) best = h;
    };
    for (const o of others) {
        const far = Math.hypot(Math.max(0, Math.abs(o.u - me.u) - o.eu - me.eu), Math.max(0, Math.abs(o.v - me.v) - o.ev - me.ev));
        const theirs = o[e] ? [o[c] - o[e], o[c], o[c] + o[e]] : [o[c]];
        const mine = me[e] ? [me[c] - me[e], me[c], me[c] + me[e]] : [me[c]];
        theirs.forEach((t, i) =>
            mine.forEach((m, j) => {
                const middles = i === 1 && j === 1;
                const sides = i !== 1 && j !== 1;
                if (middles || sides || theirs.length === 1 || mine.length === 1) offer({ d: t - m, at: t, by: o, far });
            }),
        );
        if (gap !== undefined && o[e] && me[e] && Math.abs(o[across] - me[across]) < o[ea] + me[ea] - 1e-3) {
            const right = o[c] + o[e];
            const left = o[c] - o[e];
            offer({ d: right + gap - (me[c] - me[e]), at: right, gap: [right, right + gap], by: o, far });
            offer({ d: left - gap - (me[c] + me[e]), at: left, gap: [left - gap, left], by: o, far });
        }
    }
    return best;
}

export interface CatchOptions {
    /** Pixels to a metre: catching is about what the hand sees. */
    scale: number;
    /** Off for sizes, which have steps of their own. */
    grid?: boolean;
    /** The usual space between two stalls: beside another, this much apart catches too. */
    gap?: number;
    /** Only along its own x, or its own y. */
    only?: 'u' | 'v';
}
/** How far to nudge a box so that it lines up with what's around it. */
export function catchBox(box: Box, others: readonly Box[], { scale, grid = true, gap, only }: CatchOptions): Caught {
    const reach = CATCH_PX / scale;
    const near = NEAR_PX / scale;
    const axis = ((box.r % 90) + 90) % 90;
    const me = see(box, axis);
    const seen = others
        .map(o => see(o, axis))
        .filter(o => Math.abs(o.u - me.u) - o.eu - me.eu < near && Math.abs(o.v - me.v) - o.ev - me.ev < near);
    const u = only === 'v' ? null : hold(me, seen, 'u', reach, gap);
    const v = only === 'u' ? null : hold(me, seen, 'v', reach, gap);
    let by = turn({ x: u?.d ?? 0, y: v?.d ?? 0 }, axis);
    if (grid) {
        const toGrid = (n: number) => {
            const d = Math.round(n / GRID) * GRID - n;
            return Math.abs(d) <= reach ? d : 0;
        };
        if (axis === 0) by = { x: u ? by.x : toGrid(box.x), y: v ? by.y : toGrid(box.y) };
        else if (!u && !v) by = { x: toGrid(box.x), y: toGrid(box.y) };
    }

    const placed: Seen = { ...me, u: me.u + (u?.d ?? 0), v: me.v + (v?.d ?? 0) };
    const past = PAST_PX / scale;
    const guides: Guide[] = [];
    const draw = (a: Pt, b: Pt) => guides.push({ a: turn(a, axis), b: turn(b, axis) });
    if (u) {
        if (u.gap) {
            const mid = middleOf(placed.v, placed.ev, u.by.v, u.by.ev);
            draw({ x: u.gap[0], y: mid }, { x: u.gap[1], y: mid });
        } else {
            const all = [placed, ...seen.filter(o => onLine(o.u, o.eu, u.at))];
            draw({ x: u.at, y: Math.min(...all.map(o => o.v - o.ev)) - past }, { x: u.at, y: Math.max(...all.map(o => o.v + o.ev)) + past });
        }
    }
    if (v) {
        if (v.gap) {
            const mid = middleOf(placed.u, placed.eu, v.by.u, v.by.eu);
            draw({ x: mid, y: v.gap[0] }, { x: mid, y: v.gap[1] });
        } else {
            const all = [placed, ...seen.filter(o => onLine(o.v, o.ev, v.at))];
            draw({ x: Math.min(...all.map(o => o.u - o.eu)) - past, y: v.at }, { x: Math.max(...all.map(o => o.u + o.eu)) + past, y: v.at });
        }
    }
    return { dx: by.x, dy: by.y, u: u !== null, v: v !== null, guides };
}
const onLine = (c: number, e: number, at: number): boolean => [c - e, c, c + e].some(n => Math.abs(n - at) < 0.011);
/** The middle of where two spans lie side by side. */
const middleOf = (a: number, ea: number, b: number, eb: number): number => (Math.max(a - ea, b - eb) + Math.min(a + ea, b + eb)) / 2;

/** The same for a single point. `r`: the angle of the box whose corner it is. */
export function catchPoint(p: Pt, others: readonly Box[], options: CatchOptions & { r?: number }): Caught & { at: Pt } {
    const c = catchBox({ x: p.x, y: p.y, w: 0, h: 0, r: options.r ?? 0 }, others, options);
    return { ...c, at: { x: p.x + c.dx, y: p.y + c.dy } };
}
/** A length that settles on every half metre. */
export function catchLength(n: number, scale: number): number {
    const to = Math.round(n / GRID) * GRID;
    return to > 0 && Math.abs(to - n) <= CATCH_PX / scale ? to : n;
}

// ── directions ───────────────────────────────────────────────────────────

const STEP = 15;
/** How far one angle is from another, -180 to 180. */
export const away = (a: number, b: number): number => ((((a - b) % 360) + 540) % 360) - 180;
/** The nearest of the directions 15° apart, staying with the one it has until the hand is well past halfway to the next. */
export function catchDirection(raw: number, held: number | null): number {
    if (held !== null && Math.abs(away(raw, held)) < STEP * 0.68) return held;
    return degrees(Math.round(raw / STEP) * STEP);
}
/** Turning by hand: whole degrees, settling on every 15° and holding on a little longer than it took to catch. */
export function catchTurn(raw: number, held: number | null): { r: number; held: number | null } {
    if (held !== null && Math.abs(away(raw, held)) < 4.5) return { r: held, held };
    const near = degrees(Math.round(raw / STEP) * STEP);
    return Math.abs(away(raw, near)) < 2.5 ? { r: near, held: near } : { r: degrees(Math.round(raw)), held: null };
}
