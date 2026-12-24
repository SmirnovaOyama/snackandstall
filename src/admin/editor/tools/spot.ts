// Things that go down at a point: 设施 and 文字. They appear under the hand as
// it presses, follow it, and stay where it lets go.
import type { Press } from '../../../map/types.ts';
import { uid, type Item, type MapDoc, type Pt } from '../../../shared/map.ts';
import { paintGuides } from '../paint.ts';
import { add, ptCm } from '../shape.ts';
import { around, catchPoint, type Guide } from '../snap.ts';
import type { Bench, Tool } from './types.ts';

export function spotTool(b: Bench, make: (id: string, at: Pt) => Item, done: () => void): Tool {
    let made: { base: MapDoc; id: string } | null = null;
    let guides: Guide[] = [];

    function aim(p: Press): Pt {
        guides = [];
        if (p.event.altKey) return ptCm(p.at);
        const c = catchPoint(p.at, around(made?.base ?? b.draft.doc), { scale: b.stage.view.scale });
        guides = c.guides;
        return ptCm(c.at);
    }
    function rest(): void {
        made = null;
        guides = [];
        b.stage.setGrabbed([]);
        b.stage.redraw();
    }

    return {
        press(p) {
            if (p.phase === 'cancel') {
                this.drop();
                return true;
            }
            if (p.phase === 'down') {
                made = { base: b.draft.doc, id: uid() };
                b.draft.begin();
                b.stage.setGrabbed([made.id]);
            }
            if (!made) return true;
            const { base, id } = made;
            b.draft.live(add(base, [make(id, aim(p))]), [id]);
            b.stage.redraw();
            if (p.phase === 'up') {
                b.draft.commit();
                rest();
                done();
            }
            return true;
        },
        hover(p) {
            if (p) aim(p);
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
