// What is written on the ground, and the marks there. All of it keeps its size
// at any zoom, so from far away there isn't room for everything. The more
// important has its place first; whatever would run into it fades, and comes
// back once there is room again.
import { MARK_NAMES, type Area, type Bounds, type Label, type Mark, type MarkKind, type Pt, type Road } from '../shared/map.ts';
import { clamp } from './camera.ts';
import { lerp, markSize, rise, type Font, type Painter } from './draw.ts';
import { aim, type Thing } from './things.ts';

/** Marks, from the most looked for to the least. */
const RANK: readonly MarkKind[] = ['gate', 'toilet', 'bus', 'bike', 'sink', 'seat', 'power', 'bin'];
/** How much more room, in px, it takes to come back than to stay: without it a word would flicker where it only just fits. */
const MORE = 4;
/** The furthest a word steps aside for an edge, or a mark for a stall, in px. */
const ASIDE = 16;
/** Two characters set one under another, from middle to middle. */
const LINE = 16;

/** Something on the canvas: its middle, half its sides, and which way it is turned. */
interface Box extends Pt {
    w: number;
    h: number;
    c: number;
    s: number;
}
/** Something on the ground that words keep off. They may stand inside an area or on a road, but not across its edge. */
interface Block extends Box {
    of: 'area' | 'road' | 'stall';
}
/** A mark's glyph, or something written, where it was put. */
interface Entry {
    t: Thing;
    part: 'glyph' | 'word';
    box: Box;
    /** How much of it the zoom leaves to see, 0 to 1. */
    want: number;
    draw: (alpha: number) => void;
}

const LEVEL = { c: 1, s: 0 };
/** A point as a box sees it: from its middle, along its own sides. */
const into = (k: Box, p: Pt): [number, number] => [(p.x - k.x) * k.c + (p.y - k.y) * k.s, (p.y - k.y) * k.c - (p.x - k.x) * k.s];
/** Half of what `b` takes up along the sides of `k`. */
const extent = (k: Pick<Box, 'c' | 's'>, b: Box): [number, number] => {
    const [c, s] = [Math.abs(k.c * b.c + k.s * b.s), Math.abs(k.s * b.c - k.c * b.s)];
    return [b.w * c + b.h * s, b.w * s + b.h * c];
};
const holds = (k: Block, p: Pt): boolean => {
    const [x, y] = into(k, p);
    return Math.abs(x) <= k.w && Math.abs(y) <= k.h;
};
/** Whether something runs into a block: into a stall at all, into the rest only across the edge. */
function across(k: Block, b: Box, gap: number): boolean {
    const [x, y] = into(k, b).map(Math.abs) as [number, number];
    const [ex, ey] = extent(k, b).map(e => e + gap) as [number, number];
    if (x >= k.w + ex || y >= k.h + ey) return false;
    if (k.of === 'stall') return true;
    return y + ey > k.h || (k.of === 'road' ? x > k.w : x + ex > k.w);
}
/** Whether two of them stand clear of each other, by a little and `more`. */
function apart(a: Box, b: Box, more: number): boolean {
    const [[aw, ah], [bw, bh]] = [extent(LEVEL, a), extent(LEVEL, b)];
    return Math.abs(a.x - b.x) >= aw + bw + 4 + more || Math.abs(a.y - b.y) >= ah + bh + 2 + more / 2;
}

/** What of a convex shape lies inside a box. */
function within(shape: Pt[], b: Bounds): Pt[] {
    const sides: ((p: Pt) => number)[] = [p => p.x - b.x0, p => b.x1 - p.x, p => p.y - b.y0, p => b.y1 - p.y];
    for (const inside of sides) {
        shape = shape.flatMap((p, i) => {
            const q = shape[(i + 1) % shape.length]!;
            const [m, n] = [inside(p), inside(q)];
            const kept = m >= 0 ? [p] : [];
            if (m * n < 0) kept.push({ x: p.x + ((q.x - p.x) * m) / (m - n), y: p.y + ((q.y - p.y) * m) / (m - n) });
            return kept;
        });
    }
    return shape;
}
/** The middle of a convex shape: its centre of gravity. */
function centre(shape: readonly Pt[]): Pt | null {
    const o = shape[0];
    let [area, x, y] = [0, 0, 0];
    for (let i = 1; i < shape.length - 1; i++) {
        const [p, q] = [shape[i]!, shape[i + 1]!];
        const k = (p.x - o!.x) * (q.y - o!.y) - (q.x - o!.x) * (p.y - o!.y);
        area += k;
        x += k * (o!.x + p.x + q.x);
        y += k * (o!.y + p.y + q.y);
    }
    return Math.abs(area) > 1 ? { x: x / (3 * area), y: y / (3 * area) } : null;
}
/** How long something centred on `m` can be, laid along (dx, dy), before it sticks out of a convex shape. */
function span(shape: readonly Pt[], m: Pt, dx: number, dy: number): number {
    let least = Infinity;
    shape.forEach((p, i) => {
        const q = shape[(i + 1) % shape.length]!;
        const turn = (q.x - p.x) * dy - (q.y - p.y) * dx;
        if (Math.abs(turn) > 1e-6) least = Math.min(least, Math.abs(((q.x - p.x) * (m.y - p.y) - (q.y - p.y) * (m.x - p.x)) / turn));
    });
    return 2 * least;
}

export class Labels {
    private readonly p: Painter;
    /** What there is in this view, the most important first. */
    private list: Entry[] = [];

    constructor(p: Painter) {
        this.p = p;
    }

    /**
     * Settles what shows in the view the painter has begun, and moves it on by
     * `dt` seconds. Returns whether anything is still on its way. In the editor
     * marks and words are things to take hold of, so there they always show,
     * where they were put, and names make way for them.
     */
    settle(things: readonly Thing[], edit: boolean, dt: number): boolean {
        const of = (t: Thing['item']['t']) => things.filter(x => x.item.t === t);
        const rank = (t: Thing) => RANK.indexOf((t.item as Mark).kind);
        const marks = of('mark').sort((a, b) => rank(a) - rank(b));
        const gates = marks.filter(t => rank(t) === 0);
        const others = marks.filter(t => rank(t) !== 0);
        const words = of('text').map(t => this.word(t, (t.item as Label).text, 'name', this.at(t), 1, this.p.ink.textMuted));
        const size = (t: Thing) => t.w.x * t.h.x + ((t.item as Area).kind === 'campus' ? 1e9 : 0);
        const ground = this.blocks(things);
        const stalls = ground.filter(k => k.of === 'stall');
        const stays = ({ t, part }: Entry) => t.label.set && t.label[part].to === 1;

        this.list = [];
        const taken: { t: Thing; box: Box }[] = [];
        /** One thing's turn. It shows if nothing before it is in its way and it has the `room` itself, and those after it keep off. */
        const next = (e: Entry | null, room: (b: Box, more: number) => boolean = () => true, always = false) => {
            if (!e) return;
            const { t, part, want } = e;
            const box = { ...e.box, x: e.box.x + t.label.dx.to, y: e.box.y + t.label.dy.to };
            const [w, h] = extent(LEVEL, box);
            const { width, height } = this.p.v;
            if (box.x + w < -60 || box.y + h < -60 || box.x - w > width + 60 || box.y - h > height + 60) return;
            this.list.push(e);
            if (part === 'word') t.label.want = want;
            if (t.gone) return;
            const more = stays(e) ? 0 : MORE;
            const ok = always || (room(box, more) && taken.every(o => o.t === t || apart(o.box, box, more)));
            aim(t.label[part], ok ? 1 : 0, !t.label.set);
            if (ok && want * t.here.x > 0.25) taken.push({ t, box });
        };
        /** Steps aside from what is in its way on the ground, as far as it has to. Returns whether that is enough. */
        const beside = (e: Entry, from: readonly Block[]): boolean => {
            const { label } = e.t;
            const by = edit ? { x: 0, y: 0 } : this.aside(e.box, from, stays(e) ? 3 : 5, stays(e) ? ASIDE : ASIDE - MORE);
            if (!by) return false;
            const at = !label.set || label[e.part].x < 0.02;
            aim(label.dx, by.x, at);
            aim(label.dy, by.y, at);
            return true;
        };

        for (const t of gates) next(this.glyph(t, edit), undefined, true);
        for (const t of gates) next(this.markName(t));
        for (const t of others) {
            const e = this.glyph(t, edit);
            const room = beside(e, stalls);
            next(e, () => room, edit);
        }
        if (edit) {
            for (const e of words) {
                beside(e, ground);
                next(e, undefined, true);
            }
        }
        for (const t of of('road').sort((a, b) => b.w.x - a.w.x)) next(this.roadName(t), (b, more) => !stalls.some(k => across(k, b, 2 + more / 2)));
        for (const t of of('area').sort((a, b) => size(b) - size(a))) next(this.areaName(t));
        if (!edit) {
            for (const e of words) {
                const room = beside(e, ground);
                next(e, () => room);
            }
        }
        for (const t of others) {
            next(this.markName(t), (b, more) => {
                // On a road the edges of what it runs over can't be seen.
                const paved = ground.some(k => k.of === 'road' && holds(k, b));
                return t.label.glyph.to === 1 && !ground.some(k => !(paved && k.of === 'area') && across(k, b, 1.5 + more / 2));
            });
        }

        let on = false;
        for (const { label } of new Set(this.list.map(e => e.t))) {
            label.set = true;
            for (const s of [label.glyph, label.word, label.dx, label.dy]) if (s.step(dt)) on = true;
        }
        return on;
    }
    /** The more important over the less, while one of them is still fading. */
    draw(): void {
        for (let i = this.list.length - 1; i >= 0; i--) {
            const { t, part, want, draw } = this.list[i]!;
            const alpha = t.here.x * want * t.label[part].x;
            if (alpha > 0.008) draw(alpha);
        }
    }

    /** Everything on the ground with an edge, as it stands on the canvas. */
    private blocks(things: readonly Thing[]): Block[] {
        const { ox, oy, scale: k, width, height } = this.p.v;
        const list: Block[] = [];
        const add = (of: Block['of'], x: number, y: number, w: number, h: number, c: number, s: number) => {
            const b: Block = { of, x: ox + x * k, y: oy + y * k, w: (w * k) / 2, h: (h * k) / 2, c, s };
            const reach = Math.hypot(b.w, b.h) + 90;
            if (b.x + reach > 0 && b.y + reach > 0 && b.x - reach < width && b.y - reach < height) list.push(b);
        };
        for (const t of things) {
            if (t.gone) continue;
            if (t.item.t === 'road') {
                for (let i = 2; i < t.pts.length; i += 2) {
                    const [px, py, qx, qy] = [t.pts[i - 2]!.x, t.pts[i - 1]!.x, t.pts[i]!.x, t.pts[i + 1]!.x];
                    const len = Math.hypot(qx - px, qy - py) || 1e-6;
                    add('road', (px + qx) / 2, (py + qy) / 2, len + t.w.x, t.w.x, (qx - px) / len, (qy - py) / len);
                }
            } else if (t.item.t === 'stall' || t.item.t === 'area') {
                const a = (t.r.x * Math.PI) / 180;
                const [c, s] = [Math.cos(a), Math.sin(a)];
                // An awning's scallops hang over the front.
                const over = t.item.t === 'stall' ? 0.065 * t.w.x * t.awning.x : 0;
                add(t.item.t, t.x.x - (s * over) / 2, t.y.x + (c * over) / 2, t.w.x, t.h.x + over, c, s);
            }
        }
        return list;
    }
    /** How far something has to step aside to keep clear of the edges around it, on the side where it belongs, and of stalls. Null if that is further than `most`, or there's no such place. */
    private aside(b: Box, ground: readonly Block[], gap: number, most: number): Pt | null {
        const paved = ground.some(k => k.of === 'road' && holds(k, b));
        let [dx, dy] = [0, 0];
        for (let turn = 0; turn < 4; turn++) {
            let stands = true;
            for (const k of ground) {
                if (paved && k.of === 'area') continue;
                const [x, y] = into(k, { x: b.x + dx, y: b.y + dy });
                const [ex, ey] = extent(k, b).map(e => e + gap) as [number, number];
                let [px, py] = [0, 0];
                if (k.of !== 'stall' && holds(k, b)) {
                    const [mx, my] = [k.of === 'road' ? Infinity : k.w - ex, k.h - ey];
                    if (mx < 0 || my < 0) return null;
                    [px, py] = [clamp(x, -mx, mx) - x, clamp(y, -my, my) - y];
                } else {
                    const [ox, oy] = [k.w + ex - Math.abs(x), k.h + ey - Math.abs(y)];
                    if (ox <= 0 || oy <= 0) continue;
                    if (ox < oy) px = x < 0 ? -ox : ox;
                    else py = y < 0 ? -oy : oy;
                }
                if (Math.abs(px) + Math.abs(py) < 0.05) continue;
                dx += px * k.c - py * k.s;
                dy += px * k.s + py * k.c;
                stands = false;
            }
            if (stands) return Math.hypot(dx, dy) <= most ? { x: dx, y: dy } : null;
        }
        return null;
    }

    // ── one of each ──────────────────────────────────────────────────────

    private at(t: Thing): Pt {
        const { ox, oy, scale } = this.p.v;
        return { x: ox + t.x.x * scale, y: oy + t.y.x * scale };
    }
    private glyph(t: Thing, edit: boolean): Entry {
        const { p } = this;
        const { kind } = t.item as Mark;
        const { x, y } = this.at(t);
        const size = markSize(kind, p.v.scale);
        // Far out only what people look for from afar.
        const small = kind === 'bin' || kind === 'sink' || kind === 'power' || kind === 'seat';
        const colour = kind === 'gate' ? p.ink.text : p.ink.textMuted;
        return {
            t,
            part: 'glyph',
            box: { x, y, w: size * 0.4, h: size * 0.4, ...LEVEL },
            want: small && !edit ? p.seen(p.v.scale, 6.5, 8.5) : 1,
            draw: alpha => p.glyph(kind, p.snap(x + t.label.dx.x), p.snap(y + t.label.dy.x), size * (0.7 + 0.3 * t.here.x), colour, alpha),
        };
    }
    /** A mark's name stands under it. */
    private markName(t: Thing): Entry {
        const { p } = this;
        const m = t.item as Mark;
        const gate = m.kind === 'gate';
        const { x, y } = this.at(t);
        const down = markSize(m.kind, p.v.scale) * 0.42 + (gate ? 11 : 9);
        return this.word(t, m.name || MARK_NAMES[m.kind], gate ? 'title' : 'name', { x: p.snap(x), y: p.snap(y) + down }, gate ? 1 : p.seen(p.v.scale, 14, 18), gate ? p.ink.text : p.ink.textMuted);
    }
    /** An area's stands where the stage has found it clear ground. */
    private areaName(t: Thing): Entry | null {
        const { p } = this;
        const a = t.item as Area;
        t.label.want = 0;
        if (!a.name) return null;
        const { x, y } = this.at(t);
        const { scale } = p.v;
        const angle = (t.r.x * Math.PI) / 180;
        const [c, s] = [Math.cos(angle) * scale, Math.sin(angle) * scale];
        const big = a.kind === 'campus' ? 1 : 0;
        return this.word(t, a.name, big ? 'title' : 'name', { x: x + t.nx.x * c - t.ny.x * s, y: y + t.nx.x * s + t.ny.x * c }, p.seen(t.room * scale, 9 + big, 12 + big), p.ink.textMuted);
    }
    /** One line, its middle at `at`. */
    private word(t: Thing, text: string, font: Font, at: Pt, want: number, colour: string): Entry {
        const { p } = this;
        const w = p.measure(font, text) / 2;
        return {
            t,
            part: 'word',
            box: { ...at, w, h: font === 'title' ? 7.5 : 6.5, ...LEVEL },
            want,
            draw: alpha => {
                p.ctx.globalAlpha = alpha;
                p.text(text, at.x + t.label.dx.x - w, at.y + t.label.dy.x, font, colour);
            },
        };
    }
    /**
     * A road's name, along its longest stretch and in the middle of what shows
     * of that between the islands. As the map moves it keeps to the view, and
     * it goes when too little of the road is left to hold it.
     */
    private roadName(t: Thing): Entry | null {
        const { p } = this;
        const { name } = t.item as Road;
        if (!name) return null;
        const { ox, oy, scale: s, clear } = p.v;
        let [ax, ay, bx, by, len] = [0, 0, 0, 0, 0];
        for (let i = 2; i < t.pts.length; i += 2) {
            const [px, py, qx, qy] = [t.pts[i - 2]!.x, t.pts[i - 1]!.x, t.pts[i]!.x, t.pts[i + 1]!.x];
            const d = Math.hypot(qx - px, qy - py);
            if (d > len + 0.01) [ax, ay, bx, by, len] = [px, py, qx, qy, d];
        }
        if (len < 0.1) return null;
        let [c, d] = [(bx - ax) / len, (by - ay) / len];
        const half = (t.w.x / 2) * s;
        const corner = (x: number, y: number, side: number): Pt => ({ x: ox + x * s - d * half * side, y: oy + y * s + c * half * side });
        const shape = within([corner(ax, ay, 1), corner(bx, by, 1), corner(bx, by, -1), corner(ax, ay, -1)], {
            x0: clear.x0 + 6,
            y0: clear.y0 + 6,
            x1: clear.x1 - 6,
            y1: clear.y1 - 6,
        });
        const m = shape.length > 2 ? centre(shape) : null;
        if (!m) return null;
        // Read from left to right, or down. On a steep road Chinese stands upright, one character under another.
        if (c < -0.01 || (c < 0.01 && d < 0)) [c, d] = [-c, -d];
        const steep = Math.abs(d) > 0.75 && /\p{Script=Han}/u.test(name);
        if (steep && d < 0) [c, d] = [-c, -d];
        const letters = steep ? [...name] : [name];
        const w = steep ? letters.length * LINE : p.measure('name', name);
        const { ctx, dpr, ink } = p;
        return {
            t,
            part: 'word',
            box: { ...m, w: w / 2, h: steep ? 7.5 : 6.5, c, s: d },
            want: rise(span(shape, m, -d, c), 15, 20) * rise(span(shape, m, c, d) - w, 10, 34),
            draw: alpha => {
                ctx.globalAlpha = alpha;
                if (!steep && Math.abs(d) > 0.002) {
                    ctx.setTransform(dpr * c, dpr * d, -dpr * d, dpr * c, dpr * m.x, dpr * m.y);
                    ctx.font = p.fontOf('name');
                    ctx.fillStyle = ink.textMuted;
                    ctx.fillText(name, -w / 2, 13 * 0.36);
                    return;
                }
                letters.forEach((l, i) => {
                    const at = steep ? (i - (letters.length - 1) / 2) * LINE : 0;
                    p.text(l, m.x + c * at - p.measure('name', l) / 2, m.y + d * at, 'name', ink.textMuted);
                });
            },
        };
    }

    /** In the editor: a plain line around a chosen word, or a mark and its name. */
    outline(t: Thing): void {
        const { p } = this;
        const { ctx, dpr } = p;
        const out = (1 - p.hair) / 2;
        const { x, y } = this.at(t);
        let [w, up, down] = [0, 12, 12];
        if (t.item.t === 'mark') {
            const { box } = this.markName(t);
            const named = t.label.want * t.label.word.x;
            w = up = down = markSize(t.item.kind, p.v.scale) / 2 + 3;
            w = lerp(w, Math.max(w, box.w + 6), named);
            down = lerp(down, box.y - y + box.h + 3, named);
        } else w = p.measure('name', (t.item as Label).text) / 2 + 7;
        const [l, r, u, d] = [p.snap(x - w), p.snap(x + w), p.snap(y - up), p.snap(y + down)];
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.beginPath();
        ctx.roundRect(l - out, u - out, r - l + 2 * out, d - u + 2 * out, 6);
        p.strokeChosen(t);
    }
}
