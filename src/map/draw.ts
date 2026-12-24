// Draws the map on a 2D canvas, one thing at a time, from what things.ts says
// they look like at this moment. Sizes are CSS pixels. How much of a stall
// there is to see (its glyph, its name, its score) is always a smooth function
// of how large the tile is on screen: nothing pops in at a threshold.
import type { Stroke } from '../components/icons/glyphs.ts';
import { STREET_GLYPHS } from '../components/icons/street.ts';
import { KINDS, type KindId } from '../shared/kinds.ts';
import type { Area, MarkKind, Pt, Stall } from '../shared/map.ts';
import { clamp, type Sight } from './camera.ts';
import { css, mix, read, type Rgb } from './colour.ts';
import type { Thing } from './things.ts';
import type { Face, Ink } from './types.ts';

/** 0 below `a`, 1 above `b`, and smooth between. */
const ramp = (v: number, a: number, b: number): number => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * t * (3 - 2 * t);
};
/** The same, but off at once and slowing down: how words come in, so that they are never long a shadow of themselves. */
export const rise = (v: number, a: number, b: number): number => {
    const t = clamp((v - a) / (b - a), 0, 1);
    return t * (2 - t);
};
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** 1 at both ends of the way from 0 to 1, and 0 in the middle of it. */
const settled = (k: number): number => ramp(Math.abs(2 * k - 1), 0.7, 1);

// ── glyphs ───────────────────────────────────────────────────────────────

interface Drawn {
    path: Path2D;
    pen: number;
    /** 0: a line. 1: filled with the ink. Between: washed with it. */
    wash: number;
}
const drawn = new Map<string, Drawn[]>();
function strokesOf(name: string): Drawn[] {
    let g = drawn.get(name);
    if (!g) {
        const strokes = (STREET_GLYPHS as Record<string, readonly Stroke[] | undefined>)[name] ?? [];
        g = strokes.map(s =>
            typeof s === 'string'
                ? { path: new Path2D(s), pen: 1, wash: 0 }
                : { path: new Path2D(s.d), pen: s.dot ? 1.5 : s.thin ? 0.6 : 1, wash: s.fill ? 1 : s.tint ? 0.28 : 0 },
        );
        drawn.set(name, g);
    }
    return g;
}
/** A glyph's drawing fills this much of its 24px box. */
const FILLS = 0.78;

// ── colours ──────────────────────────────────────────────────────────────

const TOKENS: Record<Exclude<keyof Ink, 'dark'>, string> = {
    bg: '--bg',
    bgSubtle: '--bg-subtle',
    surface: '--surface',
    muted: '--surface-muted',
    hover: '--surface-hover',
    pressed: '--surface-pressed',
    text: '--text',
    textMuted: '--text-muted',
    textDisabled: '--text-disabled',
    border: '--border',
    borderStrong: '--border-strong',
    accent: '--accent',
    accentInk: '--accent-ink',
    accentSubtle: '--accent-subtle',
};
/** A kind of stall in the colours it is drawn with. */
interface Tone {
    base: Rgb;
    awning: string;
    stripe: string;
    /** Its glyph, from shut to open. */
    glyphs: string[];
    /** The whole tile when it is too small for anything else, open and shut. */
    bodies: Map<number, string>;
}
type Raw = Record<Exclude<keyof Ink, 'dark'>, Rgb>;

/** How deep an awning is, of its stall; and the least it is in the editor, where the number needs room beside it. */
const AWNING = 0.28;
const SLIM = 0.1;
/** One stripe of an awning, in metres. */
const STRIPE = 0.43;

export const markSize = (kind: MarkKind, scale: number): number => (kind === 'gate' ? 24 + 8 * ramp(scale, 4, 24) : 15 + 7 * ramp(scale, 4, 24));

/** How large each kind of writing is, in px. */
const SIZES = { name: 13, title: 15, code: 12 };
export type Font = keyof typeof SIZES;
interface Name {
    lines: { text: string; w: number }[];
    w: number;
    h: number;
    size: number;
}
/** The space between two lines of a name, at its full size. */
const LINE = 16;
/** Between which two amounts of room to spare, in px, a name comes in. */
const ROOM = [-0.9, 1.8] as const;

export class Painter {
    ink!: Ink;
    readonly ctx: CanvasRenderingContext2D;
    private readonly canvas: HTMLCanvasElement;
    private raw!: Raw;
    private tones = new Map<KindId, Tone>();
    private blends = new Map<string, string>();
    private fonts: Record<Font, string> = { name: '', title: '', code: '' };
    private widths = new Map<string, number>();
    private names = new Map<string, Name>();
    v!: Sight;
    dpr = 1;
    private crisp = 1;
    /** The same for what is being drawn: 1 while neither the zoom nor its own size changes. */
    private still = 1;
    /** One hairline: half a pixel on a sharp screen, and always whole dots of it. */
    hair = 1;
    // The box being drawn: its middle, its sides, and which way it is turned.
    private bx = 0;
    private by = 0;
    private bw = 0;
    private bh = 0;
    /** The same sides before they were put on whole pixels: what fits inside goes by these, or neighbours would differ. */
    private ew = 0;
    private eh = 0;
    private cos = 1;
    private sin = 0;
    /** How deep the awning of the stall being drawn is, of its tile. */
    private deep = AWNING;

    constructor(canvas: HTMLCanvasElement) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d', { alpha: false })!;
        this.readInk();
    }

    /** The colours and the typeface, as the page has them now. */
    readInk(): void {
        const root = getComputedStyle(document.documentElement);
        this.raw = Object.fromEntries(Object.entries(TOKENS).map(([k, token]) => [k, read(root.getPropertyValue(token) || '#888')])) as Raw;
        const strings = Object.fromEntries(Object.entries(this.raw).map(([k, c]) => [k, css(c)])) as unknown as Omit<Ink, 'dark'>;
        this.ink = { ...strings, dark: document.documentElement.classList.contains('dark') };
        this.tones.clear();
        this.blends.clear();
        const sans = getComputedStyle(this.canvas).fontFamily || 'system-ui, sans-serif';
        this.fonts = { name: `500 ${SIZES.name}px ${sans}`, title: `600 ${SIZES.title}px ${sans}`, code: `500 ${SIZES.code}px ${sans}` };
        this.widths.clear();
        this.names.clear();
    }
    private tone(kind: KindId): Tone {
        let t = this.tones.get(kind);
        if (!t) {
            t = this.toneOf(read((KINDS.find(k => k.id === kind) ?? KINDS[KINDS.length - 1]!).color));
            this.tones.set(kind, t);
        }
        return t;
    }
    private toneOf(base: Rgb): Tone {
        const { surface } = this.raw;
        return {
            base,
            awning: css(base),
            stripe: css(mix(base, this.ink.dark ? this.raw.text : surface, this.ink.dark ? 0.42 : 0.6)),
            glyphs: [],
            bodies: new Map(),
        };
    }
    /** What a stall is drawn with; halfway between two while one vendor gives way to another. */
    private toneFor(t: Thing): Tone {
        const now = this.tone(t.face?.kind ?? 'other');
        if (t.swap.x > 0.995 || !t.was) return now;
        return this.toneOf(mix(this.tone(t.was.kind).base, now.base, t.swap.x));
    }
    /** The glyph's colour: paler the further the awning is rolled in. */
    private glyphOf(tone: Tone, open: number): string {
        const o = Math.round(open * 20);
        return (tone.glyphs[o] ??= css(mix(tone.base, this.raw.surface, 0.32 * (1 - o / 20))));
    }
    /** The tile itself: paper, turning into its kind's colour as it gets too small to hold anything. */
    private body(tone: Tone, solid: number, open: number): string {
        if (solid < 0.01) return this.ink.surface;
        const [s, o] = [Math.round(solid * 40), Math.round(open * 20)];
        const key = s * 100 + o;
        let c = tone.bodies.get(key);
        if (!c) {
            const { surface } = this.raw;
            c = css(mix(surface, mix(mix(surface, tone.base, 0.36), tone.base, o / 20), s / 40));
            tone.bodies.set(key, c);
        }
        return c;
    }
    /** Two of the tokens mixed. */
    private blend(a: keyof Raw, b: keyof Raw, share: number): string {
        const k = Math.round(share * 50);
        const key = `${a} ${b} ${k}`;
        let c = this.blends.get(key);
        if (!c) this.blends.set(key, (c = css(mix(this.raw[a], this.raw[b], k / 50))));
        return c;
    }

    // ── text ─────────────────────────────────────────────────────────────

    fontOf(font: Font, size = SIZES[font]): string {
        return size === SIZES[font] ? this.fonts[font] : this.fonts[font].replace(`${SIZES[font]}px`, `${size}px`);
    }
    measure(font: Font, text: string, size = SIZES[font]): number {
        const key = `${font} ${size} ${text}`;
        let w = this.widths.get(key);
        if (w === undefined) {
            this.ctx.font = this.fontOf(font, size);
            this.widths.set(key, (w = this.ctx.measureText(text).width));
        }
        return w;
    }
    /** A vendor's name as it stands in a tile: one line, or two about as long as each other, broken between words. */
    private nameOf(name: string, size = SIZES.name): Name {
        const key = `${size} ${name}`;
        let n = this.names.get(key);
        if (!n) {
            const lines = size === SIZES.name ? this.broken(name) : this.nameOf(name).lines.map(l => l.text);
            const set = lines.map(text => ({ text, w: this.measure('name', text, size) }));
            n = { lines: set, w: Math.max(...set.map(l => l.w)), h: ((LINE * size) / SIZES.name) * set.length - 2, size };
            this.names.set(key, n);
        }
        return n;
    }
    /** The same as large as the tile holds it with `over` px of something above: a little smaller than usual if only that lets it stand there at all. */
    private sized(name: string, over: number): Name {
        const whole = this.nameOf(name);
        const [c, s] = [Math.abs(this.cos), Math.abs(this.sin)];
        const [p, q] = this.inner();
        const [high, rest] = [LINE * whole.lines.length, over - 2];
        const spare = 2 * ROOM[1];
        const k = Math.min((2 * p - spare - rest * s) / (whole.w * c + high * s), (2 * q - spare - rest * c) / (whole.w * s + high * c));
        // On a coarse screen Chinese smaller than 12 px fills in.
        const size = clamp(Math.floor(4 * k * SIZES.name) / 4, this.dpr < 1.5 ? 12 : 11, SIZES.name);
        return size === SIZES.name ? whole : this.nameOf(name, size);
    }
    private broken(name: string): string[] {
        const width = (s: string) => this.measure('name', s);
        let lines = [name];
        if (width(name) > 67) {
            const ends = new Set<number>();
            const Words = (Intl as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
            if (Words) for (const w of new Words('zh', { granularity: 'word' }).segment(name)) ends.add(w.index);
            const chars = [...name];
            let best = Infinity;
            let at = 0;
            for (let i = 1, p = 0; i < chars.length; i++) {
                p += chars[i - 1]!.length;
                const [a, b] = [name.slice(0, p).trimEnd(), name.slice(p).trimStart()];
                // Not inside a word of Latin letters, nor before a mark that closes something.
                if (/[\w’']$/.test(name.slice(0, p)) && /^[\w’']/.test(name.slice(p))) continue;
                if (/^[)）」』”’、，。！？：；·]/.test(b)) continue;
                const cost = Math.max(width(a), width(b)) + (ends.has(p) ? 0 : 9) + (width(b) > width(a) ? 1 : 0);
                if (cost < best) [best, at] = [cost, p];
            }
            if (at) lines = [name.slice(0, at).trimEnd(), name.slice(at).trimStart()];
        }
        const most = 80;
        return lines.map(l => {
            if (width(l) <= most) return l;
            const chars = [...l];
            while (chars.length > 1 && width(`${chars.join('')}…`) > most) chars.pop();
            return `${chars.join('').trimEnd()}…`;
        });
    }
    /** One line from its left edge, its characters centred on `y`. */
    text(str: string, x: number, y: number, font: Font, colour: string, size = SIZES[font]): void {
        const { ctx, dpr } = this;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.font = this.fontOf(font, size);
        ctx.fillStyle = colour;
        ctx.fillText(str, this.snap(x), this.snap(y + size * 0.36));
    }

    // ── what there is room for ───────────────────────────────────────────

    /**
     * How much there is to see of something, from where it begins to have the
     * room it needs to where it has it all. While the zoom changes that goes
     * with it; once it rests the thing is there or it isn't, and nothing is
     * left a shadow of itself.
     */
    seen(v: number, a: number, b: number): number {
        const k = rise(v, a, b);
        return lerp(k, k > 0.4 ? 1 : 0, this.still);
    }
    /** How far what was there before has made way for it: always a little ahead. */
    private way(v: number, a: number, b: number): number {
        return lerp(ramp(v, a - 1.3, lerp(a, b, 0.45)), rise(v, a, b) > 0.4 ? 1 : 0, this.still);
    }

    // ── the frame ────────────────────────────────────────────────────────

    /** Clears the canvas for a view. `crisp`, 0 to 1, is how far edges are drawn onto the screen's own pixels: not while the zoom is changing. */
    begin(v: Sight, dpr: number, crisp: number): void {
        const { ctx } = this;
        this.v = v;
        this.dpr = dpr;
        this.crisp = this.still = crisp;
        this.hair = Math.max(1, Math.round(dpr / 2)) / dpr;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.setLineDash([]);
        ctx.lineCap = ctx.lineJoin = 'round';
        ctx.textBaseline = 'alphabetic';
        ctx.textAlign = 'left';
        ctx.fillStyle = this.ink.bgSubtle;
        ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }
    snap(v: number): number {
        return v + (Math.round(v * this.dpr) / this.dpr - v) * this.crisp;
    }
    /** Takes up a thing's box, `grow` times its size. Pointed at it is larger still by its lift, which changes nothing about what there's room for. */
    private frame(t: Thing, grow = 1): void {
        const { ox, oy, scale: s } = this.v;
        const x = ox + t.x.x * s;
        const y = oy + t.y.x * s;
        [this.ew, this.eh] = [t.w.x * s * grow, t.h.x * s * grow];
        const w = this.ew * (1 + t.lift.x);
        const h = this.eh * (1 + t.lift.x);
        const quarter = t.r.x / 90;
        const n = Math.round(quarter);
        if (Math.abs(quarter - n) > 1e-4) {
            const a = (t.r.x * Math.PI) / 180;
            [this.bx, this.by, this.bw, this.bh, this.cos, this.sin] = [x, y, w, h, Math.cos(a), Math.sin(a)];
            return;
        }
        // Standing square: all four edges go on whole pixels, so its hairline is one everywhere.
        const flat = n % 2 === 0;
        const [a, b] = flat ? [w, h] : [h, w];
        const [l, r, u, d] = [this.snap(x - a / 2), this.snap(x + a / 2), this.snap(y - b / 2), this.snap(y + b / 2)];
        this.bx = (l + r) / 2;
        this.by = (u + d) / 2;
        this.bw = flat ? r - l : d - u;
        this.bh = flat ? d - u : r - l;
        const m = ((n % 4) + 4) % 4;
        this.cos = m === 0 ? 1 : m === 2 ? -1 : 0;
        this.sin = m === 1 ? 1 : m === 3 ? -1 : 0;
    }
    /** Draws in the box's own frame from here on: its middle at 0, its front down. */
    private intoBox(): void {
        const d = this.dpr;
        this.ctx.setTransform(d * this.cos, d * this.sin, -d * this.sin, d * this.cos, d * this.bx, d * this.by);
    }
    private get offScreen(): boolean {
        const reach = Math.hypot(this.bw, this.bh) / 2 + 12;
        return this.bx + reach < 0 || this.by + reach < 0 || this.bx - reach > this.v.width || this.by - reach > this.v.height;
    }
    /** How round the corners of the stall being drawn are, and of an area. */
    private get radius(): number {
        return clamp(Math.min(this.ew, this.eh) * 0.085, 1.5, 9);
    }
    private groundRadius(a: Area): number {
        return Math.min(a.kind === 'building' ? 3 : 8, Math.min(this.bw, this.bh) * 0.1);
    }
    private rect(out: number, radius: number): void {
        this.ctx.beginPath();
        this.ctx.roundRect(-this.bw / 2 - out, -this.bh / 2 - out, this.bw + 2 * out, this.bh + 2 * out, Math.max(0, radius));
    }
    glyph(name: string, x: number, y: number, size: number, colour: string, alpha: number): void {
        if (alpha < 0.01 || size < 2) return;
        const { ctx, dpr } = this;
        const k = size / 24;
        ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (x - size / 2), dpr * (y - size / 2));
        ctx.strokeStyle = ctx.fillStyle = colour;
        // Smaller than it was drawn, the pen thins more slowly than the drawing, or it would go grey.
        const pen = (1.75 * k ** 0.65) / k;
        for (const g of strokesOf(name)) {
            if (g.wash) {
                ctx.globalAlpha = alpha * g.wash;
                ctx.fill(g.path);
                if (g.wash < 1) continue;
            }
            ctx.globalAlpha = alpha;
            ctx.lineWidth = pen * g.pen;
            ctx.stroke(g.path);
        }
    }

    // ── the ground ───────────────────────────────────────────────────────

    /** The editor's ground: a dot every metre, five or twenty-five, so an empty map still shows how far and which way. */
    grid(): void {
        const { ctx, v, dpr } = this;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = this.ink.textDisabled;
        for (const step of [1, 5, 25]) {
            const gap = step * v.scale;
            const a = ramp(gap, 14, 40) * 0.55;
            if (a < 0.02) continue;
            ctx.globalAlpha = a;
            const r = step === 1 ? 0.5 : 0.75;
            const x0 = Math.floor(-v.ox / gap);
            const y0 = Math.floor(-v.oy / gap);
            ctx.beginPath();
            for (let i = x0; i <= (v.width - v.ox) / gap; i++) {
                for (let j = y0; j <= (v.height - v.oy) / gap; j++) {
                    if (step < 25 && i % 5 === 0 && j % 5 === 0) continue;
                    ctx.rect(this.snap(v.ox + i * gap) - r, this.snap(v.oy + j * gap) - r, 2 * r, 2 * r);
                }
            }
            ctx.fill();
        }
    }
    area(t: Thing): void {
        const { ctx, ink } = this;
        const a = t.item as Area;
        this.frame(t);
        if (this.offScreen || t.here.x < 0.004) return;
        this.intoBox();
        ctx.globalAlpha = t.here.x;
        const radius = this.groundRadius(a);
        this.rect(0, radius);
        ctx.fillStyle =
            a.kind === 'campus' || a.kind === 'building'
                ? ink.muted
                : a.kind === 'ground'
                  ? ink.surface
                  : a.kind === 'seats'
                    ? this.blend('surface', 'accent', 0.06)
                    : css(mix(ink.dark ? this.raw.muted : this.raw.bgSubtle, this.tone('drink').base, 0.12));
        ctx.fill();
        this.rect(-this.hair / 2, radius - this.hair / 2);
        ctx.lineWidth = this.hair;
        ctx.strokeStyle = a.kind === 'seats' ? this.blend('border', 'accent', 0.16) : a.kind === 'green' ? css(mix(this.raw.border, this.tone('drink').base, 0.2)) : ink.border;
        ctx.stroke();
        if (a.kind === 'seats') this.stools(t);
    }
    /** Stools: dots in staggered rows, whole ones only, making way for the area's name. */
    private stools(t: Thing): void {
        const { ctx } = this;
        const a = t.item as Area;
        const s = this.v.scale;
        let gap = 1.3;
        while ((t.w.x * t.h.x) / (gap * gap) > 1600) gap *= 1.5;
        const show = this.seen(gap * s, 7, 12) * t.here.x;
        if (show < 0.02) return;
        const [cols, rows] = [Math.floor((t.w.x - 1.5) / gap), Math.floor((t.h.x - 1.5) / (gap * 0.86))];
        const r = Math.min(0.21 * s, 6);
        // The larger they are, the more room the name needs among them.
        const off = 2 * r + 2;
        const half = a.name ? this.measure('name', a.name) / 2 + off : 0;
        const named = t.label.want * t.label.word.x;
        const [nx, ny] = [t.nx.x * s, t.ny.x * s];
        ctx.fillStyle = this.blend('surface', 'accent', this.ink.dark ? 0.3 : 0.26);
        ctx.beginPath();
        const near: [number, number, number][] = [];
        for (let j = 0; j <= rows; j++) {
            const odd = j % 2;
            for (let i = 0; i <= cols - odd; i++) {
                const x = (i + odd / 2 - cols / 2) * gap * s;
                const y = (j - rows / 2) * gap * 0.86 * s;
                if (named > 0) {
                    // Upright like the name, however the area is turned.
                    const [dx, dy] = [(x - nx) * this.cos - (y - ny) * this.sin, (x - nx) * this.sin + (y - ny) * this.cos];
                    const free = Math.max(Math.abs(dx) - half, Math.abs(dy) - 6.5 - off);
                    if (free < 2) {
                        near.push([x, y, 1 - named * (1 - this.seen(free, 0, 2))]);
                        continue;
                    }
                }
                ctx.moveTo(x + r, y);
                ctx.arc(x, y, r, 0, 2 * Math.PI);
            }
        }
        ctx.globalAlpha = show;
        ctx.fill();
        for (const [x, y, k] of near) {
            if (k < 0.01) continue;
            ctx.globalAlpha = show * k;
            ctx.beginPath();
            ctx.arc(x, y, r, 0, 2 * Math.PI);
            ctx.fill();
        }
    }
    /**
     * All roads together, edges first, so that where two meet they become one.
     * An end reaches half the road's width past its last point, as a round cap
     * would, but a wide road ends like a road, with its corners rounded, and
     * not like a pill.
     */
    roads(list: readonly Thing[]): void {
        const { ctx, ink } = this;
        if (!list.length) return;
        const pass = (extra: number, colour: string, alpha: (t: Thing) => number) => {
            // Those as solid as each other are filled as one shape: while they fade in, no seam shows where they cross.
            const alike = new Map<number, Thing[]>();
            for (const t of list) {
                const a = Math.round(t.here.x * alpha(t) * 250) / 250;
                if (a > 0) alike.set(a, [...(alike.get(a) ?? []), t]);
            }
            ctx.fillStyle = colour;
            for (const [a, some] of alike) {
                ctx.globalAlpha = a;
                ctx.beginPath();
                for (const t of some) this.along(t, extra);
                ctx.fill();
            }
        };
        pass(this.hair, ink.border, () => 1);
        pass(1.5, ink.accent, t => t.chosen.x);
        pass(0, ink.hover, () => 1);
    }
    /** Adds a road to the path, `extra` px wider on every side. */
    private along(t: Thing, extra: number): void {
        const { ctx, dpr } = this;
        const { ox, oy, scale: s } = this.v;
        // Both its edges on whole pixels, so that its hairlines are.
        const wide = Math.max(0.5, this.snap(t.w.x * s));
        const put = (v: number) => this.snap(v - wide / 2) + wide / 2;
        const [half, corner] = [wide / 2 + extra, Math.min(wide / 2, 2.2 * s) + extra];
        const last = t.pts.length / 2 - 1;
        const at = (i: number): Pt => ({ x: put(ox + t.pts[2 * i]!.x * s), y: put(oy + t.pts[2 * i + 1]!.x * s) });
        for (let i = 0; i < last; i++) {
            const [p, q] = [at(i), at(i + 1)];
            const len = Math.hypot(q.x - p.x, q.y - p.y);
            const [c, d] = len > 0.01 ? [(q.x - p.x) / len, (q.y - p.y) / len] : [1, 0];
            ctx.setTransform(dpr * c, dpr * d, -dpr * d, dpr * c, dpr * p.x, dpr * p.y);
            const [a, b] = [i ? 0 : half, i < last - 1 ? 0 : half];
            ctx.roundRect(-a, -half, a + len + b, 2 * half, [a && corner, b && corner, b && corner, a && corner]);
            if (i) {
                ctx.moveTo(half, 0);
                ctx.arc(0, 0, half, 0, 2 * Math.PI);
            }
        }
    }
    // ── stalls ───────────────────────────────────────────────────────────

    stall(t: Thing, edit: boolean): void {
        const { ctx, ink } = this;
        const here = t.here.x;
        if (here < 0.004) return;
        const back = 1 - t.match.x;
        this.frame(t, (0.55 + 0.45 * here) * (1 - 0.14 * back));
        if (this.offScreen) return;
        const turning = Math.abs(t.w.x - t.w.to) + Math.abs(t.h.x - t.h.to) + Math.abs(t.r.x - t.r.to) / 45;
        this.still = this.crisp * settled(here) * settled(back) * (1 - ramp(turning, 0, 0.1));
        const { hair } = this;
        const px = Math.min(this.ew, this.eh);
        const alpha = Math.min(1, here) * (1 - 0.78 * back);
        const taken = t.taken.x;
        const { radius } = this;
        const solid = 1 - ramp(px, 14, 22);
        this.deep = AWNING;
        if (edit) {
            // Whichever way the stall is turned its number stands upright; an awning at its side makes way.
            const need = this.codeWidth((t.item as Stall).code) * Math.abs(this.sin) + 10 * Math.abs(this.cos) + 2 * this.pad;
            this.deep = clamp(1 - need / this.eh, SLIM, AWNING);
        }
        this.intoBox();
        if (taken < 0.996) this.pitch(t, alpha * (1 - taken), radius, solid, edit);
        if (taken > 0.004) {
            const tone = this.toneFor(t);
            const open = t.awning.x;
            ctx.globalAlpha = alpha * taken;
            this.rect(0, radius);
            ctx.fillStyle = this.body(tone, solid, open);
            ctx.fill();
            if (solid < 0.99) {
                ctx.globalAlpha = alpha * taken * (1 - solid);
                this.rect(-hair / 2, radius - hair / 2);
                ctx.lineWidth = hair;
                ctx.strokeStyle = this.blend('border', 'borderStrong', 0.3 + 0.5 * clamp(t.lift.x / 0.05, 0, 1));
                ctx.stroke();
            }
            if (open > 0.003 && solid < 0.99) this.awning(t, tone, open, alpha * taken);
        }
        if (t.invite.x > 0.004) {
            ctx.globalAlpha = alpha * t.invite.x;
            this.rect(1, radius + 1);
            ctx.lineWidth = 2;
            ctx.strokeStyle = ink.accent;
            ctx.stroke();
        }
        if (taken < 0.996) this.number(t, alpha * (1 - taken), edit);
        if (taken > 0.004 && t.face) {
            const k = t.was ? t.swap.x : 1;
            if (k < 0.996) this.inside(t, t.was!, alpha * taken * (1 - k), edit);
            this.inside(t, t.face, alpha * taken * k, edit);
            if (edit) this.numberOver(t, alpha * taken, k);
        }
    }
    /** A place nobody stands at: a dashed line on the ground. */
    private pitch(t: Thing, alpha: number, radius: number, solid: number, edit: boolean): void {
        const { ctx, bw: w, bh: h, hair } = this;
        ctx.globalAlpha = alpha * (edit ? 1 : 0.6);
        this.rect(0, radius);
        ctx.fillStyle = t.invite.x > 0.01 ? this.blend('surface', 'accentSubtle', t.invite.x) : this.ink.surface;
        ctx.fill();
        // As many dashes round it at any zoom, like paint on the ground; too
        // small for them, the line closes up.
        const round = 2 * (w + h) - 8 * radius + 2 * Math.PI * radius;
        const count = Math.max(8, Math.round((2 * (t.w.x + t.h.x)) / 0.43));
        const dash = round / count;
        const line = Math.max(hair, 0.75);
        ctx.globalAlpha = alpha * (1 - 0.35 * solid) * (1 - t.invite.x);
        ctx.setLineDash([dash * (0.55 + 0.45 * solid), dash * 0.45 * (1 - solid)]);
        ctx.lineCap = 'butt';
        this.rect(-line / 2, radius - line / 2);
        ctx.lineWidth = line;
        ctx.strokeStyle = edit ? this.ink.borderStrong : this.blend('border', 'borderStrong', 0.55);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineCap = 'round';
    }
    /** How many stripes an awning has, how wide each is, and how far their round ends hang over the front. */
    private scallops(t: Thing): { count: number; wide: number; drop: number } {
        const count = 2 * Math.max(1, Math.round((t.w.x / STRIPE - 1) / 2)) + 1;
        const wide = this.bw / count;
        return { count, wide, drop: wide * 0.44 * Math.min(1, t.awning.x * 3) * ramp(wide, 2, 4.5) };
    }
    /** Seen from above: striped along its depth, its lip scalloped, rolled out from inside the stall over its front. */
    private awning(t: Thing, tone: Tone, open: number, alpha: number): void {
        const { ctx, bw: w, bh: h } = this;
        const { count, wide, drop } = this.scallops(t);
        const deep = this.snap(h * this.deep);
        const top = h / 2 - deep;
        const lip = top + deep * open;
        const scallop = (i: number) => ctx.ellipse(-w / 2 + (i + 0.5) * wide, lip, wide / 2, drop, 0, 0, Math.PI);
        // The pale stripes' scallops are drawn without the full colour under them, which would show as a dark rim.
        const stripes = ramp(wide, 2.4, 6);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = tone.awning;
        ctx.beginPath();
        // Too small for scallops, its corners are the tile's.
        const corner = Math.min(this.radius * (1 - ramp(wide, 2, 4.5)), lip - top);
        ctx.roundRect(-w / 2, top, w, lip - top, [0, 0, corner, corner]);
        for (let i = 0; i < count; i += stripes < 0.99 ? 1 : 2) {
            ctx.moveTo(-w / 2 + (i + 1) * wide, lip);
            scallop(i);
        }
        ctx.fill();
        if (stripes < 0.01) return;
        ctx.globalAlpha = alpha * stripes;
        ctx.fillStyle = tone.stripe;
        ctx.beginPath();
        for (let i = 1; i < count; i += 2) {
            const x = -w / 2 + i * wide;
            ctx.moveTo(x, top);
            ctx.lineTo(x + wide, top);
            scallop(i);
            ctx.closePath();
        }
        ctx.fill();
    }
    /** How wide a number is at 12 px. Those of one length count as equally wide, so that a row's come in together. */
    private codeWidth(code: string): number {
        return Math.max(this.measure('code', code), this.measure('code', code.replace(/[A-Z]/g, 'D').replace(/\d/g, '0')));
    }
    /** How large a number is set in the tile, 12 px if there's room and a little less if that lets it stand there at all; and how much of it shows. */
    private codeSize(code: string, half?: number): { size: number; w: number; show: number } {
        const wide = this.codeWidth(code);
        const [c, s] = [Math.abs(this.cos), Math.abs(this.sin)];
        const [p, q] = this.inner(half);
        const k = Math.min((2 * p) / (wide * c + 10 * s), (2 * q) / (wide * s + 10 * c));
        const size = Math.round(clamp(12 * k, 9, 12) * 4) / 4;
        return { size, w: this.measure('code', code, size), show: code ? this.seen(k, 0.68, 0.77) : 0 };
    }
    /** An empty pitch's number, in its middle. */
    private number(t: Thing, alpha: number, edit: boolean): void {
        const { code } = t.item as Stall;
        const { size, w, show } = this.codeSize(code, 0.5);
        if (show * alpha < 0.01) return;
        this.ctx.globalAlpha = alpha * show;
        this.text(code, this.bx - w / 2, this.by, 'code', edit ? this.ink.textMuted : this.ink.textDisabled, size);
    }
    /** The space kept free along a tile's edges. */
    private get pad(): number {
        return clamp(Math.min(this.ew, this.eh) * 0.04, 1.5, 6);
    }
    /** Half of what the tile has to give along its width and, less the awning, its depth. */
    private inner(half = 0.5 - this.deep / 2): [number, number] {
        return [this.ew / 2 - this.pad, this.eh * half - this.pad];
    }
    /** How much is left over, in px, when an upright box this large stands in the tile, whichever way that is turned; below 0 it doesn't fit. */
    private fits(w: number, h: number): number {
        const [c, s] = [Math.abs(this.cos), Math.abs(this.sin)];
        const [p, q] = this.inner();
        return Math.min(p - (w * c + h * s) / 2, q - (w * s + h * c) / 2);
    }
    /** The tallest upright box of this width that fits. */
    private tallest(w: number): number {
        const [c, s] = [Math.abs(this.cos), Math.abs(this.sin)];
        const [p, q] = this.inner();
        return Math.min(s > 0.01 ? (2 * p - w * c) / s : Infinity, c > 0.01 ? (2 * q - w * s) / c : Infinity);
    }
    /** The largest upright square that fits. */
    private get square(): number {
        const [p, q] = this.inner();
        return (2 * Math.min(p, q)) / (Math.abs(this.cos) + Math.abs(this.sin));
    }
    /** The middle of the part of a tile its awning leaves free. Rolled in, the awning gives its part back, and that is the tile's own. */
    private free(open: number): Pt {
        const down = (-this.deep / 2) * this.bh * open;
        return { x: this.bx - down * this.sin, y: this.by + down * this.cos };
    }
    /**
     * In the editor: the number, a glyph before it and the name under it, each
     * once there's room. How much is left for the name and for the glyph, how
     * far they have taken their places, and where the number then stands.
     */
    private editing(t: Thing, face: Face, w: number): { name: Name; named: number; glyphed: number; pg: number; row: number; line: number } {
        const name = this.sized(face.name, 15);
        const named = this.fits(Math.max(name.w, w), 15 + name.h);
        const glyphed = this.fits(Math.max(name.w, w + 20), 19 + name.h) - 3;
        const [pn, pg] = [this.way(named, ...ROOM), this.way(glyphed, -1, 4)];
        return { name, named, glyphed, pg, row: w + pg * 19, line: this.free(t.awning.x).y + 6.5 - (13 + pn * (2 + name.h) + pg * 2) / 2 };
    }
    /** A taken stall's number. It stays while one vendor gives way to another, `k` of the way. */
    private numberOver(t: Thing, alpha: number, k: number): void {
        const { code } = t.item as Stall;
        const { size, w, show } = this.codeSize(code);
        if (show * alpha < 0.01) return;
        const now = this.editing(t, t.face!, w);
        const was = k < 0.996 ? this.editing(t, t.was!, w) : now;
        this.ctx.globalAlpha = alpha * show;
        this.text(code, this.free(t.awning.x).x + lerp(was.row, now.row, k) / 2 - w, lerp(was.line, now.line, k), 'code', this.ink.textMuted, size);
    }
    /** What a stall says of who stands there, upright in the part its awning leaves free. */
    private inside(t: Thing, face: Face, alpha: number, edit: boolean): void {
        if (alpha < 0.01) return;
        const { ctx, ink } = this;
        const px = Math.min(this.ew, this.eh);
        const open = t.awning.x;
        const { x, y } = this.free(open);
        const tone = this.tone(face.kind);
        const colour = open > 0.98 ? ink.text : this.blend('textMuted', 'text', open);
        // A name fades up where it is going to stand.
        if (edit) {
            const { name, named, glyphed, pg, row, line } = this.editing(t, face, this.codeSize((t.item as Stall).code).w);
            this.glyph(face.kind, x - row / 2 - 2.5 + pg * 10, line, 20, this.glyphOf(tone, open), alpha * this.seen(glyphed, -1, 4));
            this.lines(name, x, y - (13 + 2 + name.h + pg * 2) / 2 + 15 + pg * 2, alpha * this.seen(named, ...ROOM), colour);
            return;
        }
        // Alone, the glyph takes what room there is. With the name under it,
        // it takes what the name leaves; closest of all there is the score too.
        const score = face.score === null ? '' : face.score.toFixed(1);
        const name = this.sized(face.name, 18);
        const named = this.fits(name.w, name.h + 18);
        const scored = score ? this.fits(name.w, name.h + 50) : -99;
        const [pn, ps] = [this.way(named, ...ROOM), this.way(scored, ...ROOM)];
        const most = lerp(23, 38, ramp(px, 84, 170));
        const alone = clamp(this.square * 0.77, 0, 21);
        const gap = lerp(4, 9, ramp(px, 84, 170));
        const beside = clamp(Math.min(this.square, this.tallest(name.w) - name.h - gap - 2 - ps * 19), 13, most);
        const g = lerp(alone, beside, pn);
        const top = y - (g + pn * (gap + name.h) + ps * 18) / 2;
        this.glyph(face.kind, x, top + g / 2, g / FILLS, this.glyphOf(tone, open), alpha * this.seen(px, 20, 27));
        const under = y + (beside + gap - name.h - ps * 18) / 2;
        this.lines(name, x, under, alpha * this.seen(named, ...ROOM), colour);
        const rated = alpha * this.seen(scored, ...ROOM);
        if (rated > 0.01) {
            ctx.globalAlpha = rated;
            this.text(score, x - this.measure('name', score) / 2, under + name.h + 11, 'name', ink.textMuted);
        }
    }
    private lines(n: Name, x: number, top: number, alpha: number, colour: string): void {
        if (alpha < 0.01) return;
        this.ctx.globalAlpha = alpha;
        const step = (LINE * n.size) / SIZES.name;
        n.lines.forEach((l, i) => this.text(l.text, x - l.w / 2, top + step * (i + 0.5) - 1, 'name', colour, n.size));
    }

    // ── what is chosen ───────────────────────────────────────────────────

    /** In the editor: a plain line around a stall or an area, in place of its own hairline and a pixel beyond. A road's is drawn with the roads, a mark's or a word's by labels.ts. */
    outline(t: Thing): void {
        if (t.item.t !== 'stall' && t.item.t !== 'area') return;
        const out = (1 - this.hair) / 2;
        this.frame(t);
        this.intoBox();
        this.rect(out, (t.item.t === 'stall' ? this.radius : this.groundRadius(t.item)) + out);
        this.strokeChosen(t);
    }
    strokeChosen(t: Thing): void {
        const { ctx } = this;
        ctx.lineWidth = 1 + this.hair;
        ctx.strokeStyle = this.ink.accent;
        ctx.globalAlpha = t.chosen.x * t.here.x;
        ctx.stroke();
    }
    /**
     * For readers: a ring drawn round the stall by hand, once round and a
     * little past where it began. `from` and `to` are the part of the stroke
     * there is, 0 to 1; every stall's is its own.
     */
    ring(t: Thing, from: number, to: number): void {
        const { ctx } = this;
        if (to - from < 0.002 || t.here.x < 0.01) return;
        this.frame(t);
        this.intoBox();
        const px = Math.min(this.bw, this.bh);
        const off = lerp(4.5, 8, ramp(px, 14, 80));
        const { drop } = this.scallops(t);
        const a = this.bw / 2 + off;
        const b = this.bh / 2 + off + drop / 2;
        const n = lerp(2.3, 5.4, ramp(px, 14, 80));
        const seed = [...t.item.id].reduce((v, c) => (v * 31 + c.charCodeAt(0)) % 997, 7);
        const [p, q] = [(seed % 63) / 10, (seed % 41) / 6.5];
        const start = -2.35 - Math.atan2(this.sin, this.cos);
        const sweep = 2 * Math.PI + 0.42;
        const at = (k: number): [number, number] => {
            const u = start + sweep * k;
            const [c, s] = [Math.cos(u), Math.sin(u)];
            const r = (Math.abs(c / a) ** n + Math.abs(s / b) ** n) ** (-1 / n);
            const wander = r * (0.011 * Math.sin(2 * u + p) + 0.009 * Math.sin(3 * u + q)) + lerp(2.4, -1.4, k);
            return [c * (r + wander), s * (r + wander) + drop / 2];
        };
        const steps = Math.max(2, Math.ceil(72 * (to - from)));
        ctx.beginPath();
        let [x0, y0] = at(from);
        ctx.moveTo(x0, y0);
        for (let i = 1; i <= steps; i++) {
            const [x1, y1] = at(from + ((to - from) * i) / steps);
            ctx.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
            [x0, y0] = [x1, y1];
        }
        ctx.lineTo(x0, y0);
        ctx.globalAlpha = Math.min(1, t.here.x);
        ctx.lineWidth = 2;
        ctx.strokeStyle = this.ink.accent;
        ctx.stroke();
    }
}
