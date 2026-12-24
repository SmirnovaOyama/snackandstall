// Moving the picture that's being traced: a drag anywhere takes it along.
import type { Pt } from '../../../shared/map.ts';
import { ptCm } from '../shape.ts';
import type { Trace } from '../trace.ts';
import type { Bench, Tool } from './types.ts';

export function traceTool(b: Bench, trace: Trace): Tool {
    let from: Pt | null = null;
    return {
        press(p) {
            if (p.phase === 'down') from = trace.kept && { x: trace.kept.x, y: trace.kept.y };
            else if (from) {
                const to = p.phase === 'cancel' ? from : { x: from.x + p.at.x - p.from.x, y: from.y + p.at.y - p.from.y };
                trace.set(ptCm(to));
                b.stage.redraw();
                if (p.phase !== 'move') from = null;
            }
            return true;
        },
        hover: () => 'move',
        drop() {
            const was = from;
            from = null;
            if (was) trace.set(was);
            return was !== null;
        },
    };
}
