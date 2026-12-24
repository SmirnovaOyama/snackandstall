// A frame pulled over the map: what it touches is chosen, along with what was chosen before.
import type { Press } from '../../../map/types.ts';
import type { Pt } from '../../../shared/map.ts';
import { framed } from '../shape.ts';
import type { Bench } from './types.ts';

export interface Framing {
    from: Pt;
    to: Pt;
    before: readonly string[];
}
export const beginFrame = (b: Bench, p: Press): Framing => ({ from: p.from, to: p.at, before: b.draft.chosen });
export function moveFrame(b: Bench, f: Framing, p: Press, counts: (id: string) => boolean = () => true): void {
    f.to = p.at;
    b.draft.choose([...new Set([...f.before, ...framed(b.draft.doc, f.from, f.to).filter(counts)])]);
    b.stage.redraw();
}
export const toggled = (ids: readonly string[], id: string): string[] => (ids.includes(id) ? ids.filter(i => i !== id) : [...ids, id]);
