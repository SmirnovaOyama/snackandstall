// 道路: point after point, or one drag for a straight one.
import type { Press } from '../../../map/types.ts';
import { uid, type Box, type Pt, type Road } from '../../../shared/map.ts';
import { paintGuides } from '../paint.ts';
import { add, lengthOf, ptCm } from '../shape.ts';
import { around, catchPoint, type Guide } from '../snap.ts';
import { metres } from '../words.ts';
import type { Bench, Tool } from './types.ts';

/** A press this near the last point is a press on it: that ends the road, and so does the second half of a double click. */
const SAME_PX = 9;

export function roadTool(b: Bench): Tool {
    let pts: Pt[] = [];
    let next: Pt | null = null;
    let guides: Guide[] = [];

    const near = (p: Pt, q: Pt): boolean => Math.hypot(p.x - q.x, p.y - q.y) * b.stage.view.scale <= SAME_PX;
    function aim(p: Press): Pt {
        guides = [];
        if (p.event.altKey) return ptCm(p.at);
        const own = pts.map((q): Box => ({ ...q, w: 0, h: 0, r: 0 }));
        const c = catchPoint(p.at, [...own, ...around(b.draft.doc, [], true)], { scale: b.stage.view.scale });
        guides = c.guides;
        return ptCm(c.at);
    }
    function show(p: Press): void {
        next = aim(p);
        const all = [...pts, next];
        b.say(all.length > 1 ? `${metres(Math.round(lengthOf(all)))} 米` : null, p.screen);
        b.stage.redraw();
    }
    function rest(): void {
        pts = [];
        next = null;
        guides = [];
        b.say(null);
        b.stage.redraw();
    }
    function finish(): boolean {
        const made = pts;
        if (!made.length) return false;
        rest();
        if (made.length > 1) {
            const road: Road = { id: uid(), t: 'road', pts: made, width: b.options.road, name: '' };
            b.draft.change(add(b.draft.doc, [road]), { chosen: [road.id] });
            b.use('select');
        }
        return true;
    }

    return {
        press(p) {
            if (p.phase === 'cancel') {
                next = null;
                b.say(null);
                b.stage.redraw();
                return true;
            }
            if (p.phase === 'down') {
                show(p);
                return true;
            }
            if (p.phase === 'move') {
                // The first point goes down where the drag began.
                if (p.moved && !pts.length) pts = [aim({ ...p, at: p.from })];
                show(p);
                return true;
            }
            const at = aim(p);
            const last = pts.at(-1);
            if (p.moved) {
                const drawn = pts.length === 1 && near(last!, p.from);
                if (!last || !near(last, at)) pts = [...pts, at];
                if (drawn) finish();
            } else if (last && near(last, p.at)) finish();
            else pts = [...pts, at];
            if (pts.length) show(p);
            return true;
        },
        hover(p) {
            if (p) show(p);
            else {
                next = null;
                b.say(null);
                b.stage.redraw();
            }
            return 'crosshair';
        },
        paint(ctx, v, ink) {
            const all = next ? [...pts, next] : pts;
            if (all.length > 1) {
                const path = () => {
                    ctx.beginPath();
                    all.forEach((q, i) => {
                        const s = v.toScreen(q);
                        if (i) ctx.lineTo(s.x, s.y);
                        else ctx.moveTo(s.x, s.y);
                    });
                };
                ctx.save();
                ctx.lineCap = ctx.lineJoin = 'round';
                ctx.strokeStyle = ink.pressed;
                ctx.globalAlpha = 0.75;
                ctx.lineWidth = b.options.road * v.scale;
                path();
                ctx.stroke();
                ctx.globalAlpha = 1;
                ctx.strokeStyle = ink.accent;
                ctx.lineWidth = 1;
                path();
                ctx.stroke();
                ctx.restore();
            }
            paintGuides(ctx, v, ink, guides);
            ctx.save();
            ctx.strokeStyle = ink.accent;
            ctx.fillStyle = ink.surface;
            ctx.lineWidth = 1.5;
            for (const [i, q] of all.entries()) {
                const s = v.toScreen(q);
                ctx.beginPath();
                ctx.arc(s.x, s.y, i === pts.length ? 3.5 : 4.5, 0, Math.PI * 2);
                ctx.fill();
                ctx.stroke();
            }
            ctx.restore();
        },
        finish,
        drop() {
            const had = pts.length > 0;
            rest();
            return had;
        },
    };
}
