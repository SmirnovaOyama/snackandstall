// 选择: choosing things, moving them, and the handles on what's chosen.
import type { Press } from '../../../map/types.ts';
import { fromLocal, isStall, type Box, type Item, type MapDoc, type Pt, type Road } from '../../../shared/map.ts';
import { currentInputMode } from '../../../lib/inputMode.ts';
import { boxAround, cursorFor, gripAt, paintGrips, type Grip } from '../grips.ts';
import { Fade, paintFrame, paintGuides } from '../paint.ts';
import { cm, degrees, isBox, isGround, lengthOf, pick, pulledTo, put, resized, shift, spin, standsOn } from '../shape.ts';
import { around, away, catchBox, catchLength, catchPoint, catchTurn, type Guide } from '../snap.ts';
import { metres } from '../words.ts';
import { beginFrame, moveFrame, toggled, type Framing } from './frame.ts';
import { adding, byFinger, type Bench, type Tool } from './types.ts';

type Doing =
    | { what: 'press'; item: Item; was: boolean; add: boolean }
    | { what: 'move'; base: MapDoc; items: Item[]; lead: Box; others: Box[] }
    | { what: 'size'; base: MapDoc; box: Extract<Item, Box>; sx: number; sy: number; off: Pt; others: Box[] }
    | { what: 'turn'; base: MapDoc; items: Item[]; about: Pt; r: number; from: number; held: number | null }
    | { what: 'point'; base: MapDoc; road: Road; n: number; off: Pt; others: Box[] }
    | { what: 'frame'; frame: Framing; item: Item | null };

const angleTo = (c: Pt, p: Pt): number => (Math.atan2(p.y - c.y, p.x - c.x) * 180) / Math.PI;
const point = (p: Pt): Box => ({ x: p.x, y: p.y, w: 0, h: 0, r: 0 });
/** Two presses on one thing closer together than this are a double click. */
const TWICE_MS = 350;

export function selectTool(b: Bench): Tool {
    let doing: Doing | null = null;
    let guides: Guide[] = [];
    let last: { id: string; at: number } | null = null;
    const grips = new Fade();
    let gripsFor = '';

    const touch = () => currentInputMode() === 'touch';
    const chosen = () => pick(b.draft.doc, b.draft.chosen);

    /** So close up that it fills the view: dragging it would only lose the place, so the map moves instead. */
    function fillsView(i: Item): boolean {
        const r = b.stage.rectOf(i.id);
        const o = b.origin();
        const { width, height } = b.stage.view;
        if (!r) return false;
        const w = Math.min(r.right - o.x, width) - Math.max(r.left - o.x, 0);
        const h = Math.min(r.bottom - o.y, height) - Math.max(r.top - o.y, 0);
        return w > 0 && h > 0 && w * h > width * height * 0.6;
    }

    function take(grip: Grip, p: Press): void {
        const items = chosen();
        const base = b.draft.doc;
        const others = around(base, b.draft.chosen, grip.on === 'point' || grip.on === 'between');
        if (grip.on === 'turn') {
            const box = boxAround(items)!;
            doing = { what: 'turn', base, items, about: { x: box.x, y: box.y }, r: box.r, from: angleTo(box, p.at), held: null };
        } else if (grip.on === 'size') {
            const box = items[0] as Extract<Item, Box>;
            const corner = fromLocal(box, { x: (grip.sx * box.w) / 2, y: (grip.sy * box.h) / 2 });
            doing = { what: 'size', base, box, sx: grip.sx, sy: grip.sy, off: { x: corner.x - p.at.x, y: corner.y - p.at.y }, others };
        } else {
            let road = items[0] as Road;
            let n = grip.n;
            if (grip.on === 'between') {
                const [a, c] = [road.pts[n]!, road.pts[n + 1]!];
                n++;
                road = { ...road, pts: [...road.pts.slice(0, n), { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 }, ...road.pts.slice(n)] };
            }
            const at = road.pts[n]!;
            const own = road.pts.filter((_, i) => i !== n).map(point);
            doing = { what: 'point', base, road, n, off: { x: at.x - p.at.x, y: at.y - p.at.y }, others: [...own, ...others] };
        }
        b.stage.setGrabbed(b.draft.chosen);
    }

    function down(p: Press): boolean {
        const finger = byFinger(p);
        const grip = gripAt(chosen(), b.stage.view, p.screen, finger);
        if (grip) {
            take(grip, p);
            return true;
        }
        const add = adding(b, p);
        const item = p.hit;
        const was = item !== null && b.draft.chosen.includes(item.id);
        if (item && !isGround(item)) {
            // A finger drags the map far more often than a stall, so it moves only what it has chosen before.
            if (finger && !was) return false;
            doing = { what: 'press', item, was, add };
            if (!was && !add) b.draft.choose([item.id]);
            return true;
        }
        if (add) {
            doing = { what: 'frame', frame: beginFrame(b, p), item };
            return true;
        }
        if (item && was && !fillsView(item)) {
            doing = { what: 'press', item, was, add };
            return true;
        }
        return false;
    }

    function move(p: Press): void {
        if (doing?.what === 'press') {
            if (!p.moved) return;
            const { item } = doing;
            if (!b.draft.chosen.includes(item.id)) b.draft.choose([...b.draft.chosen, item.id]);
            const base = b.draft.doc;
            const lead: Box = isBox(item) ? item : point(item.t === 'road' ? item.pts[0]! : item);
            // Where it stood counts too: a stall pulled straight down stays in its column.
            doing = { what: 'move', base, items: chosen(), lead, others: [lead, ...around(base, b.draft.chosen, item.t === 'road')] };
            b.stage.setGrabbed(b.draft.chosen);
        }
        if (!doing) return;
        if (doing.what === 'frame') {
            if (p.moved) moveFrame(b, doing.frame, p);
            return;
        }
        if (!p.moved) return;
        const { scale } = b.stage.view;
        const free = p.event.altKey;
        guides = [];
        if (doing.what === 'move') {
            let dx = p.at.x - p.from.x;
            let dy = p.at.y - p.from.y;
            // Shift keeps it level or upright.
            const level = p.event.shiftKey && Math.abs(dx) >= Math.abs(dy);
            const upright = p.event.shiftKey && !level;
            if (level) dy = 0;
            if (upright) dx = 0;
            if (!free) {
                const at = { ...doing.lead, x: doing.lead.x + dx, y: doing.lead.y + dy };
                const c = catchBox(at, doing.others, { scale, gap: b.options.stall.gap, only: level ? 'u' : upright ? 'v' : undefined });
                if (!upright) dx += c.dx;
                if (!level) dy += c.dy;
                guides = c.guides;
            }
            dx = cm(dx);
            dy = cm(dy);
            b.draft.live(put(doing.base, doing.items.map(i => shift(i, dx, dy))));
        } else if (doing.what === 'size') {
            const { box, sx, sy, off } = doing;
            const to = { x: p.at.x + off.x, y: p.at.y + off.y };
            // Turned a quarter, its own x runs along the other axis.
            const swapped = Math.floor(degrees(box.r) / 90) % 2 === 1;
            const only = sx && sy ? undefined : (sx !== 0) !== swapped ? 'u' : 'v';
            const c = free ? null : catchPoint(to, doing.others, { scale, grid: false, r: box.r, only });
            const size = pulledTo(box, sx, sy, c?.at ?? to);
            if (c) {
                const step = (n: number) => catchLength(Math.round(n * 10) / 10, scale);
                if (sx && !(swapped ? c.v : c.u)) size.w = step(size.w);
                if (sy && !(swapped ? c.u : c.v)) size.h = step(size.h);
                guides = c.guides;
            }
            const next = resized(box, sx, sy, size);
            b.draft.live(put(doing.base, [next]));
            b.say(`${metres(next.w)} × ${metres(next.h)} 米`, p.screen);
        } else if (doing.what === 'turn') {
            const { about, items, base } = doing;
            const raw = doing.r + angleTo(about, p.at) - doing.from;
            const to = free ? { r: degrees(raw), held: null } : catchTurn(raw, doing.held);
            doing.held = to.held;
            const by = away(to.r, doing.r);
            b.draft.live(put(base, items.map(i => spin(i, about, by))));
            b.say(`${to.r}°`, p.screen);
        } else {
            const { road, n, off, base } = doing;
            let at = { x: p.at.x + off.x, y: p.at.y + off.y };
            if (!free) {
                const c = catchPoint(at, doing.others, { scale });
                at = c.at;
                guides = c.guides;
            }
            const pts = road.pts.map((q, i) => (i === n ? { x: cm(at.x), y: cm(at.y) } : q));
            b.draft.live(put(base, [{ ...road, pts }]));
            b.say(`${metres(Math.round(lengthOf(pts)))} 米`, p.screen);
        }
        b.stage.redraw();
    }

    function up(p: Press): void {
        const was = doing;
        doing = null;
        if (!was) return;
        if (was.what === 'press') {
            const { item, add } = was;
            if (add) b.draft.choose(was.was ? b.draft.chosen.filter(id => id !== item.id) : [...b.draft.chosen, item.id]);
            else {
                b.draft.choose([item.id]);
                twice(item);
            }
            return;
        }
        if (was.what === 'frame') {
            if (!p.moved && was.item) b.draft.choose(toggled(was.frame.before, was.item.id));
            b.stage.redraw();
            return;
        }
        if (was.what === 'point') mergePoint(was.road.id, was.n);
        b.draft.commit();
        rest();
    }
    /** A point of a road let go on the one beside it: the two become one. */
    function mergePoint(id: string, n: number): void {
        const road = b.draft.doc.items.find(i => i.id === id) as Road | undefined;
        if (!road || road.pts.length < 3) return;
        const { scale } = b.stage.view;
        const at = road.pts[n]!;
        const onto = [road.pts[n - 1], road.pts[n + 1]].some(q => q && Math.hypot(q.x - at.x, q.y - at.y) * scale < 9);
        if (onto) b.draft.live(put(b.draft.doc, [{ ...road, pts: road.pts.filter((_, i) => i !== n) }]));
    }
    function twice(item: Item): void {
        const now = performance.now();
        if (last?.id === item.id && now - last.at < TWICE_MS) b.edit();
        last = { id: item.id, at: now };
    }
    function rest(): void {
        guides = [];
        b.stage.setGrabbed([]);
        b.say(null);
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
            const now = b.draft.chosen;
            if (!item) {
                if (!adding(b, p)) b.draft.choose([]);
            } else if (adding(b, p)) b.draft.choose(toggled(now, item.id));
            // Beside the stalls that were chosen, on the lot they stand on: that lets go of them, rather than taking hold of the lot.
            else if (isGround(item) && !now.includes(item.id) && standsOn(item, chosen())) b.draft.choose([]);
            else {
                b.draft.choose([item.id]);
                twice(item);
            }
        },
        hover(p) {
            if (!p) return;
            const items = chosen();
            const grip = gripAt(items, b.stage.view, p.screen, false);
            if (grip) return cursorFor(grip, items.length === 1 && isBox(items[0]!) ? items[0].r : 0);
            const item = p.hit;
            if (item && (!isGround(item) || (items.some(i => i.id === item.id) && !fillsView(item)))) return 'move';
            return adding(b, p) ? 'crosshair' : 'grab';
        },
        paint(ctx, v, ink) {
            if (doing?.what === 'frame') paintFrame(ctx, v, ink, doing.frame.from, doing.frame.to);
            paintGuides(ctx, v, ink, guides);
            const items = chosen();
            const ids = b.draft.chosen.join();
            if (ids !== gripsFor) {
                gripsFor = ids;
                grips.from(0);
            }
            grips.to(!items.length || doing?.what === 'move' || doing?.what === 'frame' ? 0 : 1);
            const shown = grips.step(() => b.stage.redraw());
            if (items.length) paintGrips(ctx, v, ink, items, touch(), shown, lag(items));
        },
        drop() {
            if (!doing) return false;
            const was = doing;
            doing = null;
            if (was.what === 'frame') b.draft.choose(was.frame.before);
            else b.draft.cancel();
            rest();
            return true;
        },
    };

    /** How far the drawn thing still is from its place in the map: after an undo it glides there, and its handles with it. */
    function lag(items: readonly Item[]): Pt {
        const lead = items.find(isStall) ?? items.find(isBox);
        const r = lead && b.stage.rectOf(lead.id);
        if (!lead || !r) return { x: 0, y: 0 };
        const o = b.origin();
        const at = b.stage.view.toScreen(lead);
        const by = { x: r.left + r.width / 2 - o.x - at.x, y: r.top + r.height / 2 - o.y - at.y };
        return Math.hypot(by.x, by.y) < 0.75 ? { x: 0, y: 0 } : by;
    }
}
