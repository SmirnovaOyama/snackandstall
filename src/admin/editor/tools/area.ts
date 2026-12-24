// 区域: a rectangle, from one corner to the other.
import type { Press } from '../../../map/types.ts';
import { uid, type Area, type Box, type MapDoc, type Pt } from '../../../shared/map.ts';
import { paintGuides } from '../paint.ts';
import { add, cm, ptCm, SMALLEST } from '../shape.ts';
import { around, catchPoint, type Guide } from '../snap.ts';
import { metres } from '../words.ts';
import type { Bench, Tool } from './types.ts';

export function areaTool(b: Bench): Tool {
    let made: { base: MapDoc; id: string; from: Pt; others: Box[] } | null = null;
    let guides: Guide[] = [];

    function aim(p: Press, others: readonly Box[]): Pt {
        if (p.event.altKey) {
            guides = [];
            return ptCm(p.at);
        }
        const c = catchPoint(p.at, others, { scale: b.stage.view.scale });
        guides = c.guides;
        return ptCm(c.at);
    }
    function rest(): void {
        made = null;
        guides = [];
        b.stage.setGrabbed([]);
        b.say(null);
        b.stage.redraw();
    }
    function draw(p: Press): Area | null {
        const { base, id, from, others } = made!;
        const to = aim(p, others);
        const w = cm(Math.abs(to.x - from.x));
        const h = cm(Math.abs(to.y - from.y));
        const area: Area = { id, t: 'area', kind: b.options.area, name: '', x: cm((from.x + to.x) / 2), y: cm((from.y + to.y) / 2), w: Math.max(w, SMALLEST), h: Math.max(h, SMALLEST), r: 0 };
        b.draft.live(add(base, [area]), [id]);
        b.say(`${metres(area.w)} × ${metres(area.h)} 米`, p.screen);
        b.stage.redraw();
        return w >= SMALLEST && h >= SMALLEST ? area : null;
    }

    return {
        press(p) {
            if (p.phase === 'cancel') {
                this.drop();
            } else if (p.phase === 'down') {
                const others = around(b.draft.doc);
                made = { base: b.draft.doc, id: uid(), from: aim(p, others), others };
                b.draft.begin();
                b.stage.setGrabbed([made.id]);
                b.stage.redraw();
            } else if (made && p.moved) {
                const area = draw(p);
                if (p.phase === 'up') {
                    if (area) b.draft.commit();
                    else b.draft.cancel();
                    rest();
                    if (area) b.use('select');
                }
            } else if (p.phase === 'up') this.drop();
            return true;
        },
        hover(p) {
            if (p) aim(p, around(b.draft.doc));
            else guides = [];
            b.stage.redraw();
            return 'crosshair';
        },
        paint: (ctx, v, ink) => paintGuides(ctx, v, ink, guides),
        drop() {
            const had = made !== null;
            if (had) b.draft.cancel();
            rest();
            return had;
        },
    };
}
