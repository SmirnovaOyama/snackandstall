// 摊位: a drag lays a row, a click lays one.
import type { Press } from '../../../map/types.ts';
import { codeOf, layRow, nextNumber, nextPrefix, uid, type Box, type MapDoc, type Stall } from '../../../shared/map.ts';
import { paintGhost, paintGuides } from '../paint.ts';
import { add, degrees, prefixOf, ptCm, stallAt } from '../shape.ts';
import { around, catchBox, catchDirection, type Guide } from '../snap.ts';
import { codeSpan } from '../words.ts';
import type { Bench, Tool } from './types.ts';

interface Row {
    base: MapDoc;
    /** Where the first one stands. */
    from: Box;
    /** Begun on a stall that's there already: the row goes on from it. */
    onto: Stall | null;
    prefix: string;
    first: number;
    /** A stall keeps its id as the drag goes back and forth, so it comes and goes as itself. */
    ids: string[];
    direction: number | null;
    laid: Stall[];
}
/** The hand has to go this far before its direction means anything. */
const AIM_PX = 10;

export function stallTool(b: Bench): Tool {
    let row: Row | null = null;
    let ghost: Box | null = null;
    let guides: Guide[] = [];

    /** One stall with its middle at the hand, drawn to what's near. */
    function place(p: Press): { box: Box; guides: Guide[] } {
        const { w, h, gap } = b.options.stall;
        const box: Box = { ...p.at, w, h, r: 0 };
        if (p.event.altKey) return { box: { ...box, ...ptCm(p.at) }, guides: [] };
        const c = catchBox(box, around(b.draft.doc), { scale: b.stage.view.scale, gap });
        return { box: { ...box, ...ptCm({ x: box.x + c.dx, y: box.y + c.dy }) }, guides: c.guides };
    }

    function begin(p: Press): void {
        const base = b.draft.doc;
        const onto = stallAt(base, p.at);
        const prefix = onto ? prefixOf(onto.code) : (b.options.prefix ?? nextPrefix(base));
        const at = place(p);
        ghost = null;
        guides = onto ? [] : at.guides;
        row = { base, from: onto ?? at.box, onto, prefix, first: nextNumber(base, prefix), ids: [], direction: null, laid: [] };
        b.draft.begin();
        lay(p);
    }
    function lay(p: Press): void {
        if (!row) return;
        const { from, onto } = row;
        const { gap } = b.options.stall;
        const free = p.event.altKey;
        const dx = p.at.x - p.from.x;
        const dy = p.at.y - p.from.y;
        const far = Math.hypot(dx, dy);
        if (p.moved && far * b.stage.view.scale >= AIM_PX) {
            const raw = (Math.atan2(dy, dx) * 180) / Math.PI;
            row.direction = free ? degrees(raw) : catchDirection(raw, row.direction);
            if (row.laid.length > 1) guides = [];
        }
        const r = row.direction ?? from.r;
        const along = far ? Math.max(0, far * Math.cos(Math.atan2(dy, dx) - (r * Math.PI) / 180)) : 0;
        const end = { x: from.x + along * Math.cos((r * Math.PI) / 180), y: from.y + along * Math.sin((r * Math.PI) / 180) };
        const boxes = layRow(from, end, { w: from.w, h: from.h, gap }).slice(onto ? 1 : 0);
        const { prefix, first, ids, base } = row;
        const laid = boxes.map((box, i): Stall => ({ ...box, ...ptCm(box), r, id: (ids[i] ??= uid()), t: 'stall', code: codeOf(prefix, first + i), vendor: null }));
        const same = laid.length === row.laid.length && laid.every((s, i) => s.x === row!.laid[i]!.x && s.y === row!.laid[i]!.y && s.r === row!.laid[i]!.r);
        row.laid = laid;
        if (!same || !laid.length) {
            // Held to a direction, a row swings round to the next on the spring; freed, it stays with the hand.
            b.stage.setGrabbed(free ? laid.map(s => s.id) : []);
            b.draft.live(add(base, laid), laid.map(s => s.id));
        }
        b.say(laid.length ? `${laid.length} 个，${codeSpan(laid.map(s => s.code))}` : null, p.screen);
        b.stage.redraw();
    }
    function end(): void {
        const was = row;
        row = null;
        rest();
        if (!was) return;
        if (!was.laid.length) {
            // Nothing was laid from it: a click on a stall chooses it.
            b.draft.cancel();
            if (was.onto) b.draft.choose([was.onto.id]);
            return;
        }
        b.draft.commit();
        // After a row, the next free letter; one at a time, the numbers go on.
        if (!was.onto) b.setOptions({ prefix: was.laid.length > 1 ? null : was.prefix });
    }
    function rest(): void {
        guides = [];
        b.stage.setGrabbed([]);
        b.say(null);
        b.stage.redraw();
    }

    return {
        press(p) {
            if (p.phase === 'down') begin(p);
            else if (p.phase === 'move') lay(p);
            else if (p.phase === 'up') end();
            else this.drop();
            return true;
        },
        hover(p) {
            const over = p && stallAt(b.draft.doc, p.at);
            const at = p && !over ? place(p) : null;
            ghost = at?.box ?? null;
            guides = at?.guides ?? [];
            b.stage.redraw();
            return over ? 'copy' : 'crosshair';
        },
        paint(ctx, v, ink) {
            paintGuides(ctx, v, ink, guides);
            if (ghost && !row) paintGhost(ctx, v, ink, ghost);
        },
        drop() {
            ghost = null;
            if (!row) {
                rest();
                return false;
            }
            row = null;
            b.draft.cancel();
            rest();
            return true;
        },
    };
}
