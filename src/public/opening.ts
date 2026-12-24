// Where a phone's map opens: near enough to tell what each stall sells, instead
// of the whole street a thumb's breadth high.
import { boundsOf, stallsOf, type Bounds, type MapDoc, type Stall } from '../shared/map.ts';
import { clamp } from './hand.ts';

/** How wide a stall is drawn then, in px: no less, so that its glyph is read, and no more, so that it has neighbours. */
const LEAST = 36;
const MOST = 72;

/** The middle of a stretch of `room` that shows as much of `lo` to `hi` as it can: all of it, or the part about `mid`. */
const along = (lo: number, hi: number, room: number, mid: number): number => (hi - lo <= room ? (lo + hi) / 2 : clamp(mid, lo + room / 2, hi - room / 2));

/**
 * The stalls from the first row to the last over the height of the clear part,
 * `width` by `height` px; what lies to either side is a pan away. The ground
 * around them is left out, and only the height is given: the map is fitted to that.
 */
export function opening(map: MapDoc, width: number, height: number): Bounds | undefined {
    const stalls = stallsOf(map);
    const all = boundsOf(stalls);
    if (!all) return undefined;
    const middle = (of: (s: Stall) => number) => stalls.map(of).sort((a, b) => a - b)[stalls.length >> 1]!;
    const metre = clamp(height / (all.y1 - all.y0), LEAST / middle(s => Math.min(s.w, s.h)), MOST / middle(s => Math.min(s.w, s.h)));
    const x = along(all.x0, all.x1, width / metre, middle(s => s.x));
    const y = along(all.y0, all.y1, height / metre, middle(s => s.y));
    return { x0: x, x1: x, y0: y - height / metre / 2, y1: y + height / metre / 2 };
}
