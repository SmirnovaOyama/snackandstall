// 分配摊位: who stands where. The drawing itself stays as it is.
import { isStall, type Stall } from '../../../shared/map.ts';
import type { Press } from '../../../map/types.ts';
import type { Carry } from '../carry.ts';
import { paintFrame } from '../paint.ts';
import { beginFrame, moveFrame, toggled, type Framing } from './frame.ts';
import { adding, byFinger, type Bench, type Tool } from './types.ts';

export interface AssignBench extends Bench {
    /** Picked in the list: the next stall pressed takes them. */
    readonly holding: number | null;
    station(vendor: number, stall: string): void;
    liftFrom(stall: Stall, p: Press): Carry | null;
    choose(ids: readonly string[]): void;
}
type Doing = { what: 'press'; stall: Stall; add: boolean } | { what: 'carry'; carry: Carry } | { what: 'frame'; frame: Framing };

export function assignTool(b: AssignBench): Tool {
    let doing: Doing | null = null;
    const isOne = (id: string): boolean => b.draft.doc.items.some(i => i.id === id && isStall(i));

    function down(p: Press): boolean {
        const stall = p.hit && isStall(p.hit) ? p.hit : null;
        const add = adding(b, p);
        if (add) {
            doing = stall ? { what: 'press', stall, add } : { what: 'frame', frame: beginFrame(b, p) };
            return true;
        }
        if (b.holding !== null || !stall || stall.vendor === null) return false;
        // A finger moves the map far more often than a person: it lifts only whom it has chosen.
        if (byFinger(p) && !b.draft.chosen.includes(stall.id)) return false;
        doing = { what: 'press', stall, add };
        return true;
    }
    function move(p: Press): void {
        if (!doing || !p.moved) return;
        if (doing.what === 'press') {
            const { stall, add } = doing;
            const carry = add ? null : b.liftFrom(stall, p);
            doing = carry ? { what: 'carry', carry } : { what: 'frame', frame: beginFrame(b, p) };
        }
        if (doing.what === 'carry') doing.carry.move(p.event.clientX, p.event.clientY);
        else if (doing.what === 'frame') moveFrame(b, doing.frame, p, isOne);
    }
    function up(p: Press): void {
        const was = doing;
        doing = null;
        if (was?.what === 'carry') was.carry.drop();
        else if (was?.what === 'press') b.choose(was.add ? toggled(b.draft.chosen, was.stall.id) : [was.stall.id]);
        else if (was?.what === 'frame' && !p.moved) b.choose(was.frame.before);
        b.stage.redraw();
    }

    return {
        press(p) {
            if (p.phase === 'down') return down(p);
            if (p.phase === 'move') move(p);
            else if (p.phase === 'up') up(p);
            else this.drop();
            return true;
        },
        tap(item, p) {
            const stall = item && isStall(item) ? item : null;
            if (stall && b.holding !== null) b.station(b.holding, stall.id);
            else if (stall) b.choose(adding(b, p) ? toggled(b.draft.chosen, stall.id) : [stall.id]);
            else if (!adding(b, p)) b.choose([]);
        },
        hover(p) {
            if (!p) return;
            if (p.hit && isStall(p.hit)) return b.holding === null && p.hit.vendor !== null && !adding(b, p) ? 'grab' : 'pointer';
            return adding(b, p) ? 'crosshair' : 'grab';
        },
        paint(ctx, v, ink) {
            if (doing?.what === 'frame') paintFrame(ctx, v, ink, doing.frame.from, doing.frame.to);
        },
        drop() {
            const was = doing;
            doing = null;
            if (was?.what === 'carry') was.carry.cancel();
            else if (was?.what === 'frame') b.choose(was.frame.before);
            b.stage.redraw();
            return was !== null;
        },
    };
}
