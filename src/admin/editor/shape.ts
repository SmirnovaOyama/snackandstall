// What the tools do to the map, as plain functions from one map to the next.
import {
    codeOf,
    corners,
    hits,
    isStall,
    nextNumber,
    nextPrefix,
    stallsOf,
    toLocal,
    turn,
    uid,
    type Area,
    type Bounds,
    type Box,
    type Item,
    type MapDoc,
    type Pt,
    type Stall,
} from '../../shared/map.ts';

/** To the centimetre: finer than anyone paints a pitch, and no float dust in the saved map. */
export const cm = (v: number): number => Math.round(v * 100) / 100 || 0;
export const ptCm = (p: Pt): Pt => ({ x: cm(p.x), y: cm(p.y) });
/** An angle as 0 to 360, to a tenth. */
export const degrees = (r: number): number => (Math.round((((r % 360) + 360) % 360) * 10) / 10) % 360;

export const isBox = (i: Item): i is Stall | Area => i.t === 'stall' || i.t === 'area';
/** What lies under everything and is mostly bare ground: a press on it is a press on the ground until it's chosen. */
export const isGround = (i: Item): boolean => i.t === 'area' || i.t === 'road';

/** Whether one of these stands on that ground. */
export const standsOn = (ground: Item, items: readonly Item[]): boolean => items.some(i => !isGround(i) && hits(ground, i as Exclude<Item, { t: 'road' }>));

export function pick(doc: MapDoc, ids: readonly string[]): Item[] {
    const set = new Set(ids);
    return doc.items.filter(i => set.has(i.id));
}
/** The same map with these items in place of the ones they came from. */
export function put(doc: MapDoc, items: readonly Item[]): MapDoc {
    if (!items.length) return doc;
    const by = new Map(items.map(i => [i.id, i]));
    return { ...doc, items: doc.items.map(i => by.get(i.id) ?? i) };
}
export function drop(doc: MapDoc, ids: readonly string[]): MapDoc {
    const set = new Set(ids);
    const items = doc.items.filter(i => !set.has(i.id));
    return items.length === doc.items.length ? doc : { ...doc, items };
}
/** Adds things on top of their kind. A campus or a lot goes under the areas already there: it's what they stand on. */
export function add(doc: MapDoc, items: readonly Item[]): MapDoc {
    const under = items.filter(i => i.t === 'area' && LARGE.has(i.kind));
    const over = items.filter(i => !under.includes(i));
    if (!under.length) return { ...doc, items: [...doc.items, ...over] };
    const first = doc.items.findIndex(i => i.t === 'area' && !LARGE.has(i.kind));
    const n = first < 0 ? doc.items.length : first;
    return { ...doc, items: [...doc.items.slice(0, n), ...under, ...doc.items.slice(n), ...over] };
}
const LARGE = new Set<Area['kind']>(['campus', 'ground']);

/** An area over all the others, or under them. */
export function restack(doc: MapDoc, id: string, to: 'over' | 'under'): MapDoc {
    const item = doc.items.find(i => i.id === id);
    if (!item) return doc;
    const rest = doc.items.filter(i => i.id !== id);
    return { ...doc, items: to === 'over' ? [...rest, item] : [item, ...rest] };
}

export function shift<T extends Item>(i: T, dx: number, dy: number): T {
    const to = (p: Pt): Pt => ({ x: cm(p.x + dx), y: cm(p.y + dy) });
    return i.t === 'road' ? { ...i, pts: i.pts.map(to) } : { ...i, ...to(i as Pt) };
}
/** Turned about a point on the ground, `deg` clockwise. */
export function spin<T extends Item>(i: T, about: Pt, deg: number): T {
    const to = (p: Pt): Pt => {
        const q = turn({ x: p.x - about.x, y: p.y - about.y }, deg);
        return ptCm({ x: q.x + about.x, y: q.y + about.y });
    };
    if (i.t === 'road') return { ...i, pts: i.pts.map(to) };
    return isBox(i) ? { ...i, ...to(i), r: degrees(i.r + deg) } : { ...i, ...to(i as Pt) };
}

/** The smallest a pitch or an area gets, in metres. */
export const SMALLEST = 0.5;
/** How big a box gets when one of its sides or corners is pulled to a point on the ground. `sx` and `sy` say which (-1, 0, 1). */
export function pulledTo(box: Box, sx: number, sy: number, to: Pt): { w: number; h: number } {
    const q = toLocal(box, to);
    return { w: sx ? q.x * sx + box.w / 2 : box.w, h: sy ? q.y * sy + box.h / 2 : box.h };
}
/** That size, with the side across from the hand staying where it is. */
export function resized<T extends Box>(box: T, sx: number, sy: number, size: { w: number; h: number }): T {
    const w = Math.max(SMALLEST, cm(size.w));
    const h = Math.max(SMALLEST, cm(size.h));
    const by = turn({ x: (sx * (w - box.w)) / 2, y: (sy * (h - box.h)) / 2 }, box.r);
    return { ...box, w, h, x: cm(box.x + by.x), y: cm(box.y + by.y) };
}

/** Copies, a step down and to the right. A row gets the next free letter, one stall the next number; nobody stands at a copy yet. */
export function copies(doc: MapDoc, ids: readonly string[], by = 1): Item[] {
    const from = pick(doc, ids);
    const rows = new Map<string, number>();
    for (const s of from.filter(isStall)) rows.set(prefixOf(s.code), (rows.get(prefixOf(s.code)) ?? 0) + 1);
    let seen = doc;
    const renamed = new Map<string, string>();
    for (const [prefix, count] of rows) {
        if (count < 2) continue;
        const next = nextPrefix(seen);
        renamed.set(prefix, next);
        // Taken now, so the next row of the same copy gets the letter after.
        seen = { ...seen, items: [...seen.items, { id: next, t: 'stall', x: 0, y: 0, w: 1, h: 1, r: 0, code: codeOf(next, 1), vendor: null }] };
    }
    const single = new Map<string, number>();
    return from.map((i): Item => {
        const c = { ...shift(i, by, by), id: uid() };
        if (c.t !== 'stall') return c;
        const prefix = prefixOf(c.code);
        const next = renamed.get(prefix);
        if (next !== undefined) return { ...c, code: next + c.code.slice(prefix.length), vendor: null };
        const n = single.get(prefix) ?? nextNumber(doc, prefix);
        single.set(prefix, n + 1);
        return { ...c, code: codeOf(prefix, n), vendor: null };
    });
}
export const prefixOf = (code: string): string => /^(.*?)\d*$/.exec(code)![1]!;
export const numberOf = (code: string): number => Number(/(\d*)$/.exec(code)![1] || 0);

/** The numbers more than one stall has. */
export function sameCodes(doc: MapDoc): Set<string> {
    const seen = new Set<string>();
    const twice = new Set<string>();
    for (const { code } of stallsOf(doc)) (seen.has(code) ? twice : seen).add(code);
    return twice;
}

/** What a frame pulled over the map takes hold of: stalls and marks it touches, roads and areas it has all of. */
export function framed(doc: MapDoc, a: Pt, b: Pt): string[] {
    const f: Bounds = { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) };
    const inside = (p: Pt) => p.x >= f.x0 && p.x <= f.x1 && p.y >= f.y0 && p.y <= f.y1;
    return doc.items.filter(i => (i.t === 'road' ? i.pts.every(inside) : i.t === 'area' ? corners(i).every(inside) : i.t === 'stall' ? touches(i, f) : inside(i))).map(i => i.id);
}
function touches(s: Box, f: Bounds): boolean {
    const frame: Box = { x: (f.x0 + f.x1) / 2, y: (f.y0 + f.y1) / 2, w: f.x1 - f.x0, h: f.y1 - f.y0, r: 0 };
    // Two boxes are apart when, along one of their sides, all of one is past all of the other.
    const apart = (one: Box, other: Box): boolean => {
        const cs = corners(other).map(c => toLocal(one, c));
        return cs.every(c => c.x > one.w / 2) || cs.every(c => c.x < -one.w / 2) || cs.every(c => c.y > one.h / 2) || cs.every(c => c.y < -one.h / 2);
    };
    return !apart(frame, s) && !apart(s, frame);
}
/** The stall right under a point, with no allowance for a finger. */
export const stallAt = (doc: MapDoc, p: Pt): Stall | null => stallsOf(doc).findLast(s => hits(s, p)) ?? null;
export const lengthOf = (pts: readonly Pt[]): number => pts.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - pts[i]!.x, p.y - pts[i]!.y), 0);
