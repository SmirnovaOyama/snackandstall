// The handles on what's chosen: for size, for turning, for the points of a road.
import type { Ink, View } from '../../map/types.ts';
import { turn, type Box, type Item, type Pt, type Road } from '../../shared/map.ts';
import { isBox } from './shape.ts';

export type Grip = { on: 'size'; sx: number; sy: number } | { on: 'turn' } | { on: 'point'; n: number } | { on: 'between'; n: number };
interface Placed {
    grip: Grip;
    /** On screen. */
    at: Pt;
}

/** The upright or turned box around several things, at the angle they share, or square to the map when they don't. */
export function boxAround(items: readonly Item[]): Box | null {
    if (!items.length) return null;
    const boxes = items.filter(isBox);
    const r = boxes[0]?.r ?? 0;
    const shared = boxes.every(b => Math.abs((((b.r - r) % 90) + 90 + 45) % 90 - 45) < 0.6) ? r : 0;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    const reach = (p: Pt, ex = 0, ey = 0) => {
        const q = turn(p, -shared);
        x0 = Math.min(x0, q.x - ex);
        x1 = Math.max(x1, q.x + ex);
        y0 = Math.min(y0, q.y - ey);
        y1 = Math.max(y1, q.y + ey);
    };
    for (const i of items) {
        if (i.t === 'road') i.pts.forEach(p => reach(p, i.width / 2, i.width / 2));
        else if (!isBox(i)) reach(i);
        else {
            const a = ((i.r - shared) * Math.PI) / 180;
            const c = Math.abs(Math.cos(a));
            const s = Math.abs(Math.sin(a));
            reach(i, (i.w * c + i.h * s) / 2, (i.w * s + i.h * c) / 2);
        }
    }
    const mid = turn({ x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, shared);
    return { ...mid, w: x1 - x0, h: y1 - y0, r: shared };
}

/** Clear of the outline, and never so close together that the hand can't tell them apart. */
const frameOnScreen = (box: Box, v: View, touch: boolean, single: boolean): { hx: number; hy: number } => {
    const out = single ? 0 : 7;
    const least = touch ? 26 : 15;
    return { hx: Math.max((box.w * v.scale) / 2 + out, least), hy: Math.max((box.h * v.scale) / 2 + out, least) };
};
const STEM = { mouse: 26, touch: 42 };

/** The handles for what's chosen, on screen. */
export function gripsOf(items: readonly Item[], v: View, touch: boolean): Placed[] {
    const only = items.length === 1 ? items[0]! : null;
    if (!items.length || only?.t === 'mark' || only?.t === 'text') return [];
    if (only?.t === 'road') return onRoad(only, v, touch);
    const box = boxAround(items)!;
    const c = v.toScreen(box);
    const { hx, hy } = frameOnScreen(box, v, touch, only !== null);
    const at = (x: number, y: number): Pt => {
        const q = turn({ x, y }, box.r);
        return { x: c.x + q.x, y: c.y + q.y };
    };
    // The one for turning stands out in front, where people queue.
    const placed: Placed[] = [{ grip: { on: 'turn' }, at: at(0, hy + (touch ? STEM.touch : STEM.mouse)) }];
    if (!only) return placed;
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) placed.push({ grip: { on: 'size', sx, sy }, at: at(sx * hx, sy * hy) });
    const room = touch ? 62 : 34;
    if (hx > room) for (const sy of [-1, 1]) placed.push({ grip: { on: 'size', sx: 0, sy }, at: at(0, sy * hy) });
    if (hy > room) for (const sx of [-1, 1]) placed.push({ grip: { on: 'size', sx, sy: 0 }, at: at(sx * hx, 0) });
    return placed;
}
function onRoad(road: Road, v: View, touch: boolean): Placed[] {
    const at = road.pts.map(p => v.toScreen(p));
    const between = at.slice(1).flatMap((b, n): Placed[] => {
        const a = at[n]!;
        const room = Math.hypot(b.x - a.x, b.y - a.y) > (touch ? 110 : 56);
        return room ? [{ grip: { on: 'between', n }, at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }] : [];
    });
    return [...at.map((p, n): Placed => ({ grip: { on: 'point', n }, at: p })), ...between];
}

export function gripAt(items: readonly Item[], v: View, p: Pt, touch: boolean): Grip | null {
    const reach = touch ? 24 : 10;
    let best: { grip: Grip; far: number } | null = null;
    for (const { grip, at } of gripsOf(items, v, touch)) {
        const far = Math.hypot(at.x - p.x, at.y - p.y);
        if (far <= reach && (!best || far < best.far)) best = { grip, far };
    }
    return best?.grip ?? null;
}

const ARROWS = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'];
export function cursorFor(grip: Grip, r: number): string {
    if (grip.on !== 'size') return grip.on === 'turn' ? 'grab' : 'move';
    const way = (Math.atan2(grip.sy, grip.sx) * 180) / Math.PI + r;
    return ARROWS[((Math.round(way / 45) % 4) + 4) % 4]!;
}

/** Draws them; `shown` is how far they have come in, 0 to 1, and `by` how far the drawn thing still is from where the map says. */
export function paintGrips(ctx: CanvasRenderingContext2D, v: View, ink: Ink, items: readonly Item[], touch: boolean, shown: number, by: Pt): void {
    const placed = gripsOf(items, v, touch);
    if (!placed.length || shown < 0.01) return;
    ctx.save();
    ctx.translate(by.x, by.y);
    ctx.globalAlpha = Math.min(1, shown * 1.4);
    ctx.strokeStyle = ink.accent;
    ctx.lineWidth = 1;
    const stem = placed.find(p => p.grip.on === 'turn');
    if (stem) {
        const box = boxAround(items)!;
        const c = v.toScreen(box);
        const { hx, hy } = frameOnScreen(box, v, touch, items.length === 1);
        ctx.save();
        ctx.translate(c.x, c.y);
        ctx.rotate((box.r * Math.PI) / 180);
        if (items.length > 1) {
            ctx.beginPath();
            ctx.roundRect(-hx, -hy, hx * 2, hy * 2, 6);
            ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(0, hy);
        ctx.lineTo(0, hy + (touch ? STEM.touch : STEM.mouse) * shown);
        ctx.stroke();
        ctx.restore();
    }
    const size = (touch ? 8 : 5) * (0.6 + 0.4 * shown);
    ctx.lineWidth = 1.5;
    for (const { grip, at } of placed) {
        ctx.beginPath();
        ctx.arc(at.x, at.y, grip.on === 'between' ? size * 0.7 : size, 0, Math.PI * 2);
        ctx.fillStyle = grip.on === 'turn' ? ink.accent : ink.surface;
        ctx.globalAlpha = Math.min(1, shown * 1.4) * (grip.on === 'between' ? 0.6 : 1);
        ctx.fill();
        ctx.stroke();
    }
    ctx.restore();
}
