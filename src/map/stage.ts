// The drawn map: takes the map and who stands on it, hears the hand, and draws
// a frame whenever something moves. How the view moves is camera.ts's, what
// things look like draw.ts's, and what they are at this moment things.ts's.
import { reducedMotion, Spring } from '../lib/spring.ts';
import { boundsOf, type Bounds, type Item, type MapDoc, type Pt } from '../shared/map.ts';
import { now, openAt, type Moment } from '../shared/time.ts';
import { Camera, clamp, type Sight } from './camera.ts';
import { markSize, Painter } from './draw.ts';
import { Labels } from './labels.ts';
import { aim, grab, make, middle, place, stepThing, type Thing } from './things.ts';
import type { Face, Insets, Press, StageApi, View } from './types.ts';

/** Further than this, in px, and a press is no longer a tap. */
const SLOP = { mouse: 4, touch: 9 };
/** Two taps this close together, in ms and px, are one double tap. */
const TWICE = { ms: 320, px: 28 };
/** A stall flown to is at least this large: 3 m come to 90 px, room for its name on two lines. */
const NEAR = 30;
/** One notch of a mouse's wheel as macOS counts it, in px: an odd number nothing else ever sends. */
const NOTCH = 4.000244140625;
/** The zoom rests once it hasn't changed for this long, in ms. */
const REST = 90;
/** A press a tool holds this near the edge of the canvas pulls the map along. */
const EDGE = 48;

/** The pen's own pace for a stroke: cubic-bezier(0.55, 0.05, 0.25, 1), the tokens' --ease-ink. */
function inkEase(t: number): number {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    let u = t;
    for (let i = 0; i < 6; i++) {
        const x = 3 * u * (1 - u) ** 2 * 0.55 + 3 * u * u * (1 - u) * 0.25 + u ** 3;
        const d = 3 * (1 - u) ** 2 * 0.55 + 6 * u * (1 - u) * (0.25 - 0.55) + 3 * u * u * (1 - 0.25);
        u = clamp(u - (x - t) / Math.max(d, 0.05), 0, 1);
    }
    return 3 * u * (1 - u) ** 2 * 0.05 + 3 * u * u * (1 - u) + u ** 3;
}

/** The ring round a chosen stall: seconds since it began to be drawn, and since it began to be rubbed out. */
interface Ring {
    id: string;
    drawn: number;
    rubbed: number | null;
}
const DRAW = 0.56;
const RUB = 0.28;

/** Where a finger or the mouse has been in the last moment, for how fast it lets go. */
class Trail {
    private seen: { t: number; x: number; y: number; z: number }[] = [];
    clear(): void {
        this.seen = [];
    }
    add(t: number, p: Pt, z = 0): void {
        this.seen.push({ t, ...p, z });
        while (this.seen.length > 2 && t - this.seen[0]!.t > 160) this.seen.shift();
    }
    /** Pixels, and octaves of zoom, a second, over the last 80 ms before `t`. */
    speed(t: number): { x: number; y: number; z: number } {
        const last = this.seen[this.seen.length - 1];
        const first = this.seen.find(s => t - s.t <= 80);
        if (!first || !last || last.t - first.t < 6) return { x: 0, y: 0, z: 0 };
        const s = (last.t - first.t) / 1000;
        return { x: (last.x - first.x) / s, y: (last.y - first.y) / s, z: (last.z - first.z) / s };
    }
}

interface Hand {
    id: number;
    touch: boolean;
    /** Where the press began, on the canvas and on the ground, and when. */
    start: Pt;
    from: Pt;
    since: number;
    at: Pt;
    event: PointerEvent;
    moved: boolean;
    /** The tool keeps this press: the map stays put. */
    kept: boolean;
}

export class Stage implements StageApi {
    onTap: StageApi['onTap'] = null;
    onHover: StageApi['onHover'] = null;
    onView: StageApi['onView'] = null;
    onHoverMove: StageApi['onHoverMove'] = null;

    private readonly canvas: HTMLCanvasElement;
    private readonly painter: Painter;
    private readonly labels: Labels;
    private readonly camera = new Camera();
    private readonly undo: (() => void)[] = [];

    private doc: MapDoc = { v: 1, items: [] };
    private things = new Map<string, Thing>();
    private faces = new Map<number, Face>();
    private moment: Moment = now();
    private matching: ReadonlySet<number> | null = null;
    private hovered: string | null = null;
    private invited: string | null = null;
    private chosen: ReadonlySet<string> = new Set();
    private grabbed: ReadonlySet<string> = new Set();
    private rings: Ring[] = [];

    private raf = 0;
    private last = 0;
    private sight: Sight;
    private stale = true;
    /** Whether a map has been drawn yet: until then everything is put in place at once. */
    private shown = false;
    /** Whether there has been a map to draw, if only an empty one. */
    private given = false;
    /** While the tool is being told of a press: what it changes then is no reason to move the view. */
    private telling = false;
    /** 1 while the zoom rests and edges sit on whole pixels, 0 while it changes. */
    private crisp = new Spring(1, 26);
    /** The zoom last drawn, and when it last changed. A trackpad's pinch comes in steps, with frames between them. */
    private zoomed = { z: 0, t: 0 };

    private hand: Hand | null = null;
    private fingers = new Map<number, Pt>();
    private pinching = false;
    private pinch: { since: number; moved: boolean; at: Pt; spread: number } | null = null;
    private let: { t: number; v: Pt; z: number; at: Pt } | null = null;
    private trail = new Trail();
    private tapped: { t: number; at: Pt } | null = null;
    /** Where the mouse rests on the map; null when it's elsewhere. */
    private mouse: Pt | null = null;
    private under: string | null = null;
    private wheeled = { t: 0, mouse: false };
    private gesture = 1;

    private _mode: 'view' | 'edit' = 'view';
    private _tool: StageApi['tool'] = null;
    private _overlay: StageApi['overlay'] = null;

    constructor(canvas: HTMLCanvasElement) {
        this.canvas = canvas;
        this.painter = new Painter(canvas);
        this.labels = new Labels(this.painter);
        canvas.style.touchAction = 'none';
        if (!canvas.hasAttribute('tabindex')) canvas.tabIndex = 0;
        this.measure();
        this.camera.fit(null, true);
        this.sight = this.camera.sight(1);

        const on = <E extends Event>(target: EventTarget, type: string, f: (e: E) => void, options?: AddEventListenerOptions) => {
            target.addEventListener(type, f as EventListener, options);
            this.undo.push(() => target.removeEventListener(type, f as EventListener, options));
        };
        on(canvas, 'pointerdown', this.down);
        on(canvas, 'pointermove', this.move);
        on(canvas, 'pointerup', this.up);
        on(canvas, 'pointercancel', this.cancel);
        on(canvas, 'lostpointercapture', this.lost);
        on(canvas, 'pointerleave', this.leave);
        on(canvas, 'wheel', this.wheel, { passive: false });
        on(canvas, 'keydown', this.key);
        on(canvas, 'gesturestart', this.gestured, { passive: false });
        on(canvas, 'gesturechange', this.gestured, { passive: false });
        on(canvas, 'gestureend', this.gestured, { passive: false });
        on<PointerEvent>(canvas, 'contextmenu', e => {
            if (e.pointerType && e.pointerType !== 'mouse') e.preventDefault();
        });
        on(window, 'blur', () => this.drop());

        const size = new ResizeObserver(() => {
            if (this.measure()) this.frame(performance.now());
        });
        size.observe(canvas);
        this.undo.push(() => size.disconnect());

        const recolour = () => {
            this.painter.readInk();
            this.wake();
        };
        const theme = new MutationObserver(recolour);
        theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });
        this.undo.push(() => theme.disconnect());
        on(matchMedia('(prefers-color-scheme: dark)'), 'change', recolour);
        this.wake();
    }

    destroy(): void {
        cancelAnimationFrame(this.raf);
        this.raf = -1;
        for (const f of this.undo) f();
        this.undo.length = 0;
    }

    // ── what is on the map ───────────────────────────────────────────────

    get mode(): 'view' | 'edit' {
        return this._mode;
    }
    set mode(m: 'view' | 'edit') {
        if (m === this._mode) return;
        this._mode = m;
        this.camera.roomy = m === 'edit';
        this.setChosen([...this.chosen]);
        this.wake();
    }
    setDoc(doc: MapDoc, still = false): void {
        const before = this.doc;
        const first = !this.shown;
        this.doc = doc;
        // A street runs on past what there is to see, so the view goes by everything else.
        const ground = doc.items.filter(i => i.t !== 'road');
        this.camera.setBounds(boundsOf(ground.length ? ground : doc.items));
        const next = new Map<string, Thing>();
        const come: Thing[] = [];
        for (const item of doc.items) {
            let t = this.things.get(item.id);
            if (!t || t.item.t !== item.t) {
                t = make(item);
                if (this.grabbed.has(item.id)) grab(t, true);
                come.push(t);
            } else {
                if (t.item !== item) place(t, item, still);
                if (t.gone) {
                    t.gone = false;
                    aim(t.here, 1, still);
                    t.busy = true;
                }
            }
            next.set(item.id, t);
        }
        for (const [id, t] of this.things) {
            if (next.has(id) || still) continue;
            // On its way out; drawn until it's gone.
            if (!t.gone) {
                t.gone = true;
                t.here.w = 15;
                t.here.go(0);
                t.busy = true;
            }
            next.set(id, t);
        }
        this.things = next;
        // One after another, the ground first; however many there are, the last sets out within 0.4 s.
        const stalls = come.filter(t => t.item.t === 'stall');
        const each = Math.min(0.012, 0.4 / Math.max(1, stalls.length));
        for (const t of come) if (t.item.t !== 'stall') aim(t.here, 1, still);
        stalls.forEach((t, i) => {
            aim(t.here, 1, still, i * each);
            this.tend(t, still, i * each + 0.12);
        });
        for (const t of next.values()) if (t.item.t === 'stall' && !t.gone && !come.includes(t)) this.tend(t, still);
        this.placeNames(still || first);
        // The first map is shown whole, and so is one that takes an empty one's
        // place all at once. Later the view is left alone: somebody is looking, or drawing.
        const whole = !this.given || doc.items.length > 4;
        if (whole && doc.items.length && !before.items.length && !this.hand && !this.telling) {
            this.camera.fit(null, true);
            this.zoomed.z = this.camera.z;
            this.stale = true;
        }
        this.given = true;
        this.wake();
    }
    setFaces(faces: readonly Face[]): void {
        this.faces = new Map(faces.map(f => [f.id, f]));
        this.tendAll();
    }
    setMoment(m: Moment): void {
        this.moment = m;
        this.tendAll();
    }
    setMatch(vendors: ReadonlySet<number> | null, from?: Pt): void {
        this.matching = vendors;
        const c = from ?? this.camera;
        const reach = this.reach;
        for (const t of this.things.values()) {
            if (t.item.t !== 'stall') continue;
            t.match.go(this.matches(t) ? 1 : 0, Math.min(0.3, (Math.hypot(t.x.x - c.x, t.y.x - c.y) / reach) * 0.3));
            t.busy = true;
        }
        this.wake();
    }
    setHover(stall: string | null): void {
        this.hovered = stall;
        this.raise();
    }
    setInvite(stall: string | null): void {
        this.invited = stall;
        this.raise();
    }
    private raise(): void {
        for (const [id, t] of this.things) {
            const lift = id === this.invited ? 0.14 : id === this.hovered ? 0.05 : 0;
            const open = id === this.invited ? 1 : 0;
            if (t.lift.to === lift && t.invite.to === open) continue;
            t.lift.go(lift);
            t.invite.go(open);
            t.busy = true;
        }
        this.wake();
    }
    setChosen(ids: readonly string[]): void {
        this.chosen = new Set(ids);
        const edit = this._mode === 'edit';
        for (const [id, t] of this.things) {
            const to = edit && this.chosen.has(id) ? 1 : 0;
            if (t.chosen.to === to) continue;
            t.chosen.go(to);
            t.busy = true;
        }
        for (const r of this.rings) if (r.rubbed === null && (edit || !this.chosen.has(r.id))) r.rubbed = 0;
        if (!edit) {
            for (const id of ids) {
                if (this.rings.some(r => r.id === id && r.rubbed === null)) continue;
                // With a flight just begun, the pen waits until there is something to draw round.
                this.rings.push({ id, drawn: this.camera.flying ? -0.22 : 0, rubbed: null });
            }
        }
        this.wake();
    }
    setGrabbed(ids: readonly string[]): void {
        const next = new Set(ids);
        for (const id of this.grabbed) if (!next.has(id)) this.let_(id);
        for (const id of next) {
            const t = this.things.get(id);
            if (t && !this.grabbed.has(id)) grab(t, true);
        }
        this.grabbed = next;
    }
    private let_(id: string): void {
        const t = this.things.get(id);
        if (t) grab(t, false);
    }

    /** How far the corners of the view are from its middle, in metres. */
    private get reach(): number {
        return Math.max(1, Math.hypot(this.camera.width, this.camera.height) / 2 / this.camera.scale);
    }
    private matches(t: Thing): boolean {
        return !this.matching || (t.item.t === 'stall' && t.item.vendor !== null && this.matching.has(t.item.vendor));
    }
    private tendAll(): void {
        for (const t of this.things.values()) if (t.item.t === 'stall' && !t.gone) this.tend(t, false);
        this.wake();
    }
    /** Sends a stall towards how it should look: who stands there, and whether they're open. */
    private tend(t: Thing, still: boolean, wait = 0): void {
        if (t.item.t !== 'stall') return;
        const face = t.item.vendor === null ? null : (this.faces.get(t.item.vendor) ?? null);
        if (face && t.face && t.face.id !== face.id && t.taken.x > 0.02 && !still) {
            t.was = t.face;
            t.swap.jump(0);
            t.swap.go(1);
        }
        if (face) t.face = face;
        // Nothing is known of a stall that has only just been put there still:
        // it takes its first look at once, instead of opening before your eyes.
        const now = still || (t.fresh && t.here.x === 1 && !this.shown);
        aim(t.taken, face ? 1 : 0, now || (t.fresh && t.here.x < 0.01));
        const c = this.camera;
        // Awnings go out and in from the middle of the view outwards.
        const wave = wait || Math.min(0.35, (Math.hypot(t.x.x - c.x, t.y.x - c.y) / this.reach) * 0.35);
        aim(t.awning, face && openAt(face, this.moment) ? 1 : 0, now, wave);
        if (t.fresh) t.match.jump(this.matches(t) ? 1 : 0);
        else if (t.match.to !== (this.matches(t) ? 1 : 0)) t.match.go(this.matches(t) ? 1 : 0);
        if (face || this.faces.size) t.fresh = false;
        t.busy = true;
    }
    /** Finds each area's name a clear place, near its middle and away from stalls and roads. */
    private placeNames(still: boolean): void {
        const { items } = this.doc;
        for (const a of items) {
            if (a.t !== 'area' || !a.name) continue;
            const t = this.things.get(a.id)!;
            const title = a.kind === 'campus';
            const wide = this.painter.measure(title ? 'title' : 'name', a.name) / (title ? 20 : 17);
            const [c, s] = [Math.cos((a.r * Math.PI) / 180), Math.sin((a.r * Math.PI) / 180)];
            const [ac, as] = [Math.abs(c), Math.abs(s)];
            // Everything on it that the name could run into, as upright boxes: middle and half its sides.
            const own = boundsOf([a])!;
            const boxes: [number, number, number, number][] = [];
            const add = (x: number, y: number, w: number, h: number) => {
                if (x + w > own.x0 && x - w < own.x1 && y + h > own.y0 && y - h < own.y1) boxes.push([x, y, w, h]);
            };
            for (const i of items) {
                if (i.t === 'stall' || (i.t === 'area' && i !== a && i.w * i.h < a.w * a.h)) {
                    const b = boundsOf([i])!;
                    add(i.x, i.y, (b.x1 - b.x0) / 2, (b.y1 - b.y0) / 2);
                } else if (i.t === 'mark') add(i.x, i.y + 0.6, 1.4, 1.6);
                else if (i.t === 'text') add(i.x, i.y, 2, 0.8);
                else if (i.t === 'road') {
                    for (let n = 1; n < i.pts.length; n++) {
                        const [p, q] = [i.pts[n - 1]!, i.pts[n]!];
                        const steps = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / Math.max(1, i.width / 2)));
                        for (let k = 0; k <= steps; k++) add(p.x + ((q.x - p.x) * k) / steps, p.y + ((q.y - p.y) * k) / steps, i.width / 2, i.width / 2);
                    }
                }
            }
            let [best, bx, by, room] = [-Infinity, 0, 0, 0];
            for (let i = 0; i < 17; i++) {
                for (let j = 0; j < 13; j++) {
                    // From the middle outwards: 0, 1, -1, 2, -2 …
                    const lx = ((i % 2 ? 1 : -1) * Math.ceil(i / 2) * a.w) / 18;
                    const ly = ((j % 2 ? 1 : -1) * Math.ceil(j / 2) * a.h) / 14;
                    let free = Math.min((a.w / 2 - Math.abs(lx)) / (wide * ac + as), (a.h / 2 - Math.abs(ly)) / (wide * as + ac));
                    const [gx, gy] = [a.x + lx * c - ly * s, a.y + lx * s + ly * c];
                    for (const [ox, oy, ow, oh] of boxes) {
                        if (free <= 0) break;
                        free = Math.min(free, Math.max((Math.abs(gx - ox) - ow) / wide, Math.abs(gy - oy) - oh));
                    }
                    const worth = Math.min(free, 1.5) - 0.35 * Math.hypot(lx / a.w, ly / a.h);
                    if (worth > best) [best, bx, by, room] = [worth, lx, ly, free];
                }
            }
            // On an area that has only just come it is there from the start.
            const at = still || t.here.x < 0.01;
            aim(t.nx, bx, at);
            aim(t.ny, by, at);
            t.room = room;
            t.busy = true;
        }
    }

    // ── the view ─────────────────────────────────────────────────────────

    get view(): View {
        return this.look();
    }
    private look(): Sight {
        if (this.stale) {
            this.sight = this.camera.sight(this.crisp.x);
            this.stale = false;
        }
        return this.sight;
    }
    /** The camera has been moved by hand. */
    private turned(): void {
        this.stale = true;
        this.wake();
    }
    setInsets(i: Partial<Insets>, still = false): void {
        this.camera.setInsets(i, still || !this.shown);
        this.turned();
    }
    flyTo(id: string, scale = NEAR): void {
        const t = this.things.get(id);
        if (!t) return;
        const p = t.item.t === 'road' ? middle(t) : { x: t.item.x, y: t.item.y };
        this.camera.flyTo(p, scale);
        this.turned();
    }
    fit(b?: Bounds, still = false): void {
        this.camera.fit(b ?? null, still || !this.shown);
        if (still) this.zoomed.z = this.camera.z;
        this.turned();
    }
    zoomBy(factor: number, about?: Pt): void {
        this.camera.zoomBy(Math.log2(factor), about);
        this.turned();
    }

    // ── what is where ────────────────────────────────────────────────────

    private local(e: { clientX: number; clientY: number }): Pt {
        const r = this.canvas.getBoundingClientRect();
        return { x: e.clientX - r.left, y: e.clientY - r.top };
    }
    itemAt(clientX: number, clientY: number, kind?: Item['t']): Item | null {
        const p = this.local({ clientX, clientY });
        if (p.x < 0 || p.y < 0 || p.x > this.camera.width || p.y > this.camera.height) return null;
        return this.pick(p, kind ? 6 : 0, kind);
    }
    /** The topmost thing under a point of the canvas. `slop`, in px, is how far outside it a press still counts; a finger's is 20 less half the thing. */
    private pick(p: Pt, slop: number | 'finger', kind?: Item['t']): Item | null {
        const v = this.look();
        const s = v.scale;
        const g = v.toGround(p);
        const list = [...this.things.values()].filter(t => !t.gone && (!kind || t.item.t === kind)).reverse();
        /** How far outside a thing the point is, in px. */
        const away = (t: Thing): number => {
            // Where it is drawn: marks and words may have stepped aside.
            const [dx, dy] = [g.x - t.x.x - t.label.dx.x / s, g.y - t.y.x - t.label.dy.x / s];
            if (t.item.t === 'mark') return Math.max(0, Math.hypot(dx, dy) * s - markSize(t.item.kind, s) / 2);
            if (t.item.t === 'text') return Math.hypot(Math.max(0, Math.abs(dx) * s - this.painter.measure('name', t.item.text) / 2), Math.max(0, Math.abs(dy) * s - 9));
            if (t.item.t === 'road') {
                let d = Infinity;
                for (let i = 2; i < t.pts.length; i += 2) {
                    const [ax, ay, bx, by] = [0, 1, 2, 3].map(n => t.pts[i - 2 + n]!.x) as [number, number, number, number];
                    const len = (bx - ax) ** 2 + (by - ay) ** 2;
                    const k = len ? clamp(((g.x - ax) * (bx - ax) + (g.y - ay) * (by - ay)) / len, 0, 1) : 0;
                    d = Math.min(d, Math.hypot(g.x - ax - (bx - ax) * k, g.y - ay - (by - ay) * k));
                }
                return Math.max(0, (d - t.w.x / 2) * s);
            }
            const a = (-t.r.x * Math.PI) / 180;
            const [lx, ly] = [dx * Math.cos(a) - dy * Math.sin(a), dx * Math.sin(a) + dy * Math.cos(a)];
            return Math.hypot(Math.max(0, Math.abs(lx) - t.w.x / 2), Math.max(0, Math.abs(ly) - t.h.x / 2)) * s;
        };
        const reach = (t: Thing): number => {
            if (slop !== 'finger') return slop;
            const size = t.item.t === 'stall' ? Math.min(t.w.x, t.h.x) * s : t.item.t === 'mark' ? markSize(t.item.kind, s) : t.item.t === 'text' ? 18 : t.w.x * s;
            return Math.max(4, 20 - size / 2);
        };
        const on = (t: Item['t']) => list.find(x => x.item.t === t && away(x) === 0);
        const near = (kinds: Item['t'][]) => {
            let best: Thing | null = null;
            let least = Infinity;
            for (const t of list) {
                if (!kinds.includes(t.item.t)) continue;
                const d = away(t);
                if (d <= reach(t) && d < least) [best, least] = [t, d];
            }
            return best;
        };
        const found = on('stall') ?? on('mark') ?? on('text') ?? near(['stall', 'mark', 'text']) ?? on('road') ?? near(['road']) ?? on('area');
        return found?.item ?? null;
    }
    rectOf(id: string): DOMRect | null {
        const t = this.things.get(id);
        if (!t) return null;
        const v = this.look();
        const s = v.scale;
        const c = this.canvas.getBoundingClientRect();
        let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
        const add = (x: number, y: number, w: number, h: number) => {
            x0 = Math.min(x0, x - w);
            x1 = Math.max(x1, x + w);
            y0 = Math.min(y0, y - h);
            y1 = Math.max(y1, y + h);
        };
        const p = v.toScreen({ x: t.x.x + t.label.dx.x / s, y: t.y.x + t.label.dy.x / s });
        if (t.item.t === 'road') {
            const half = (t.w.x / 2) * s;
            for (let i = 0; i < t.pts.length; i += 2) add(v.ox + t.pts[i]!.x * s, v.oy + t.pts[i + 1]!.x * s, half, half);
        } else if (t.item.t === 'mark') add(p.x, p.y, markSize(t.item.kind, s) / 2, markSize(t.item.kind, s) / 2);
        else if (t.item.t === 'text') add(p.x, p.y, this.painter.measure('name', t.item.text) / 2, 9);
        else {
            const a = (t.r.x * Math.PI) / 180;
            const [cos, sin] = [Math.abs(Math.cos(a)), Math.abs(Math.sin(a))];
            add(p.x, p.y, ((t.w.x * cos + t.h.x * sin) / 2) * s, ((t.w.x * sin + t.h.x * cos) / 2) * s);
        }
        return new DOMRect(c.left + x0, c.top + y0, x1 - x0, y1 - y0);
    }

    // ── tools ────────────────────────────────────────────────────────────

    get tool(): StageApi['tool'] {
        return this._tool;
    }
    set tool(f: StageApi['tool']) {
        this._tool = f;
        this.point();
    }
    get overlay(): StageApi['overlay'] {
        return this._overlay;
    }
    set overlay(f: StageApi['overlay']) {
        this._overlay = f;
        this.wake();
    }
    redraw(): void {
        this.wake();
    }

    // ── the hand ─────────────────────────────────────────────────────────

    private press(phase: Press['phase'], h: Hand): Press {
        const at = this.look().toGround(h.at);
        return { phase, at, from: h.from, screen: h.at, moved: h.moved, hit: this.pick(h.at, h.touch ? 'finger' : 0), event: h.event };
    }
    /** Hands a press to the tool. Returns whether it keeps it. */
    private tell(phase: Press['phase'], h: Hand): boolean {
        if (!this._tool) return false;
        this.telling = true;
        try {
            return this._tool(this.press(phase, h)) === true;
        } finally {
            this.telling = false;
        }
    }
    private down = (e: PointerEvent): void => {
        const touch = e.pointerType !== 'mouse';
        if (!touch && e.button !== 0 && e.button !== 1) return;
        if (this.fingers.size > 1) return;
        const at = this.local(e);
        if (this.fingers.size === 1) {
            // A second finger. It turns the press into a pinch, unless a tool is well into its drag.
            const h = this.hand;
            if (h?.kept) {
                if (h.moved && e.timeStamp - h.since > 300) return;
                this.tell('cancel', h);
            }
            this.hand = null;
        }
        this.canvas.setPointerCapture(e.pointerId);
        this.fingers.set(e.pointerId, at);
        this.trail.clear();
        this.let = null;
        if (this.fingers.size === 2) {
            this.pinching = true;
            const { mid, spread } = this.two();
            this.pinch = { since: e.timeStamp, moved: false, at: mid, spread };
            this.camera.hold(mid, spread);
            this.trail.add(e.timeStamp, mid, Math.log2(spread));
            this.turned();
            return;
        }
        this.camera.stop();
        this.stale = true;
        if (touch) this.leave();
        const h: Hand = { id: e.pointerId, touch, start: at, from: this.look().toGround(at), since: e.timeStamp, at, event: e, moved: false, kept: false };
        this.hand = h;
        if (e.button !== 1) h.kept = this.tell('down', h);
        if (h.kept) this.camera.unfit();
        this.trail.add(e.timeStamp, at);
        this.wake();
    };
    private two(): { mid: Pt; spread: number } {
        const [a, b] = [...this.fingers.values()] as [Pt, Pt];
        return { mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, spread: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)) };
    }
    private move = (e: PointerEvent): void => {
        const at = this.local(e);
        if (!this.fingers.has(e.pointerId)) {
            if (e.pointerType === 'mouse' && !this.fingers.size) this.hover(at, e);
            return;
        }
        this.fingers.set(e.pointerId, at);
        if (this.pinching) {
            if (this.fingers.size < 2) {
                // One finger is left of a pinch: it goes on as a drag.
                this.trail.add(e.timeStamp, at);
                this.camera.drag(at);
            } else {
                const { mid, spread } = this.two();
                const p = this.pinch!;
                if (Math.hypot(mid.x - p.at.x, mid.y - p.at.y) > 8 || Math.abs(spread - p.spread) > 12) p.moved = true;
                this.trail.add(e.timeStamp, mid, Math.log2(spread));
                this.camera.drag(mid, spread);
            }
            this.turned();
            return;
        }
        const h = this.hand;
        if (!h || h.id !== e.pointerId) return;
        h.at = at;
        h.event = e;
        this.trail.add(e.timeStamp, at);
        const began = !h.moved && Math.hypot(at.x - h.start.x, at.y - h.start.y) > (h.touch ? SLOP.touch : SLOP.mouse);
        if (began) h.moved = true;
        if (h.kept) {
            this.tell('move', h);
            this.wake();
            return;
        }
        if (began) {
            // From where it is now, not from where it was pressed, so the map doesn't jump to catch up.
            this.camera.hold(at);
            this.point();
        }
        if (h.moved) {
            this.camera.drag(at);
            this.turned();
        }
    };
    private up = (e: PointerEvent): void => {
        if (!this.fingers.has(e.pointerId)) return;
        const at = this.local(e);
        if (this.pinching) {
            const speed = this.trail.speed(e.timeStamp);
            const { mid } = this.fingers.size > 1 ? this.two() : { mid: at };
            this.fingers.delete(e.pointerId);
            if (this.fingers.size) {
                // The other finger follows in a moment, or drags on.
                this.let = { t: e.timeStamp, v: speed, z: speed.z, at: mid };
                this.trail.clear();
                this.camera.hold([...this.fingers.values()][0]!);
                return;
            }
            this.pinching = false;
            const p = this.pinch!;
            const l = this.let;
            if (!p.moved && e.timeStamp - p.since < 280) {
                // Two fingers, one tap: a step back.
                this.camera.letGo({ x: 0, y: 0 });
                this.camera.zoomBy(-1, p.at);
            } else if (l && e.timeStamp - l.t < 130) this.camera.letGo(this.calm(l.v), this.calmed ? 0 : l.z, l.at);
            else this.camera.letGo(this.calm(speed));
            this.turned();
            return;
        }
        this.fingers.delete(e.pointerId);
        const h = this.hand;
        if (!h || h.id !== e.pointerId) return;
        h.at = at;
        h.event = e;
        this.hand = null;
        if (h.kept) {
            this.tell('up', h);
            this.camera.leave();
        } else if (h.moved) this.camera.letGo(this.calm(this.trail.speed(e.timeStamp)));
        else this.tap(h, e.timeStamp);
        if (!h.touch) this.hover(at, e);
        this.point();
        this.turned();
    };
    /** Whether things land at once instead of moving. */
    private get calmed(): boolean {
        return reducedMotion();
    }
    private calm(v: Pt): Pt {
        const speed = Math.hypot(v.x, v.y);
        if (this.calmed || speed < 40) return { x: 0, y: 0 };
        const k = Math.min(1, 7000 / speed);
        return { x: v.x * k, y: v.y * k };
    }
    private tap(h: Hand, t: number): void {
        const before = this.tapped;
        const twice = before && t - before.t < TWICE.ms && Math.hypot(h.at.x - before.at.x, h.at.y - before.at.y) < TWICE.px;
        this.tapped = twice ? null : { t, at: h.at };
        if (twice) {
            // If the first tap already set off somewhere, that is where the second meant too.
            if (this.camera.wasFlying) this.camera.leave(true);
            else this.camera.zoomBy(1, h.at);
            return;
        }
        this.camera.leave();
        this.onTap?.(this.pick(h.at, h.touch ? 'finger' : 0), this.press('up', h));
    }
    private cancel = (e: PointerEvent): void => {
        if (this.fingers.has(e.pointerId)) this.drop();
    };
    private lost = (e: PointerEvent): void => {
        // After an ordinary release the finger is already forgotten.
        if (this.fingers.has(e.pointerId)) this.drop();
    };
    /** Lets go of everything without a throw: the press was taken away. */
    private drop(): void {
        if (!this.fingers.size) return;
        const h = this.hand;
        this.hand = null;
        this.fingers.clear();
        this.pinching = false;
        if (h?.kept) this.tell('cancel', h);
        if (this.camera.held) this.camera.letGo({ x: 0, y: 0 });
        else this.camera.leave();
        this.point();
        this.turned();
    }

    /** The mouse on the map with nothing pressed. */
    private hover(at: Pt, e?: PointerEvent): void {
        this.mouse = at;
        const item = this.pick(at, 0);
        if ((item?.id ?? null) !== this.under) {
            this.under = item?.id ?? null;
            this.onHover?.(item);
        }
        this.point(item);
        if (e && this.onHoverMove) {
            const g = this.look().toGround(at);
            this.onHoverMove({ phase: 'move', at: g, from: g, screen: at, moved: false, hit: item, event: e });
        }
    }
    private leave = (): void => {
        this.mouse = null;
        if (this.under === null) return;
        this.under = null;
        this.onHover?.(null);
    };
    /** The cursor: the page's own over the ground and for a tool, a pointing hand over a stall, a closed one while dragging. */
    private point(item?: Item | null): void {
        const dragging = this.hand?.moved && !this.hand.kept;
        this.canvas.style.cursor = dragging ? 'grabbing' : !this._tool && item?.t === 'stall' ? 'pointer' : '';
    }

    private wheel = (e: WheelEvent): void => {
        e.preventDefault();
        if (this.fingers.size) return;
        const at = this.local(e);
        const lines = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 400 : 1;
        // A wheel turns in whole notches; a trackpad's legacy count is three
        // times its pixels. What a scroll began as, it is to the end.
        const legacy = (e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY;
        const notch = e.deltaX === 0 && e.deltaY !== 0 && e.deltaY % NOTCH === 0;
        if (notch || e.timeStamp - this.wheeled.t > 260) {
            const whole = e.deltaX === 0 && Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 40 && legacy !== -3 * e.deltaY;
            this.wheeled.mouse = e.deltaMode === 1 || notch || whole;
        } else if (e.deltaX !== 0 && !e.shiftKey) this.wheeled.mouse = false;
        this.wheeled.t = e.timeStamp;
        const dy = e.deltaY * lines;
        if (this.wheeled.mouse && !e.shiftKey) this.camera.zoomBy(-Math.sign(dy) * clamp(Math.abs(dy) / 200, 0.25, 1.2), at);
        else if (e.ctrlKey) this.camera.squeeze(-dy / (100 * Math.LN2), at);
        else this.camera.scroll(e.shiftKey && !e.deltaX ? dy : e.deltaX * lines, e.shiftKey && !e.deltaX ? 0 : dy);
        this.turned();
    };
    /** Safari's own pinch events: a trackpad there sends these, not a wheel. With fingers on the glass they only have to be stopped from zooming the page. */
    private gestured = (e: Event): void => {
        e.preventDefault();
        if (this.fingers.size) return;
        const g = e as Event & { scale: number; clientX: number; clientY: number };
        if (e.type === 'gesturestart') this.gesture = 1;
        else if (e.type === 'gesturechange' && g.scale > 0) {
            this.camera.squeeze(Math.log2(g.scale / this.gesture), this.local(g));
            this.gesture = g.scale;
            this.turned();
        }
    };
    private key = (e: KeyboardEvent): void => {
        if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
        const c = this.camera.clear();
        const step = clamp(Math.min(c.w, c.h) * 0.22, 60, 180);
        const way = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
        if (way) {
            // In the editor the arrows belong to what's chosen.
            if (this._mode === 'edit' && this.chosen.size) return;
            this.camera.nudge(way[0] * step, way[1] * step);
        } else if (e.key === '+' || e.key === '=') this.camera.zoomBy(0.6);
        else if (e.key === '-' || e.key === '_') this.camera.zoomBy(-0.6);
        else if (e.key === '0') this.camera.fit(null, false);
        else return;
        e.preventDefault();
        this.turned();
    };

    /** While a tool holds a press near an edge, the map comes to meet it, faster the nearer it is. */
    private creep(dt: number): boolean {
        const h = this.hand;
        if (!h?.kept || !h.moved) return false;
        const pull = (p: number, size: number): number => {
            const near = p < EDGE ? p - EDGE : p > size - EDGE ? p - (size - EDGE) : 0;
            const k = clamp(near / EDGE, -1.4, 1.4);
            return k * Math.abs(k) * 620 * dt;
        };
        const [dx, dy] = [pull(h.at.x, this.camera.width), pull(h.at.y, this.camera.height)];
        if (!dx && !dy) return false;
        this.camera.creep(dx, dy);
        this.stale = true;
        this.tell('move', h);
        return true;
    }

    // ── each frame ───────────────────────────────────────────────────────

    private measure(): boolean {
        const { canvas, camera } = this;
        const dpr = Math.min(3, window.devicePixelRatio || 1);
        const [w, h] = [canvas.clientWidth, canvas.clientHeight];
        const [pw, ph] = [Math.round(w * dpr), Math.round(h * dpr)];
        if (canvas.width === pw && canvas.height === ph && camera.dpr === dpr && camera.width === w) return false;
        if (canvas.width !== pw) canvas.width = pw;
        if (canvas.height !== ph) canvas.height = ph;
        camera.resize(w, h, dpr);
        this.stale = true;
        return true;
    }
    private wake(): void {
        if (this.raf) return;
        this.last = performance.now();
        this.raf = requestAnimationFrame(this.frame);
    }
    private frame = (t: number): void => {
        if (this.raf === -1) return;
        cancelAnimationFrame(this.raf);
        this.raf = 0;
        if (Math.min(3, window.devicePixelRatio || 1) !== this.camera.dpr) this.measure();
        // With reduced motion a frame is as long as it takes for everything to land.
        const calm = this.calmed;
        const dt = calm ? 30 : clamp((t - this.last) / 1000, 0.001, 0.05);
        this.last = t;

        const creeping = this.creep(Math.min(dt, 0.05));
        const { x, y, z } = this.camera;
        let on = this.camera.step(dt) || creeping;
        const moved = this.stale || x !== this.camera.x || y !== this.camera.y || z !== this.camera.z || on;
        if (Math.abs(this.camera.z - this.zoomed.z) > 1e-4) this.zoomed = { z: this.camera.z, t: this.shown ? t : 0 };
        const waiting = !calm && t - this.zoomed.t < REST;
        this.crisp.go(waiting || (this.camera.held && this.pinching) ? 0 : 1);
        const settling = this.crisp.step(dt) || waiting;
        if (moved || settling) this.stale = true;
        on = on || settling;
        for (const [id, thing] of this.things) {
            if (stepThing(thing, dt)) on = true;
            else if (thing.gone && thing.here.x < 0.01) this.things.delete(id);
        }
        this.rings = this.rings.filter(r => (r.rubbed === null || r.rubbed < RUB) && this.things.has(r.id));
        for (const r of this.rings) {
            if (r.drawn < DRAW) r.drawn += dt;
            if (r.rubbed !== null) r.rubbed += dt;
            if (r.drawn < DRAW || r.rubbed !== null) on = true;
        }

        if (moved) {
            this.onView?.(this.look());
            // What is under a mouse that hasn't moved: other things, once the map has. A flight passes over them.
            if (this.mouse && !this.hand && !this.camera.flying) this.hover(this.mouse);
        }
        if (this.paint(dt)) on = true;
        if (on || (calm && this.raf === 0 && this.stale)) this.again();
    };
    private again(): void {
        if (!this.raf) this.raf = requestAnimationFrame(this.frame);
    }
    /** Draws the frame. Returns whether what is written on the map is still settling. */
    private paint(dt: number): boolean {
        const { painter: p, camera } = this;
        if (!camera.width || !camera.height) return false;
        const v = this.look();
        const edit = this._mode === 'edit';
        const all = [...this.things.values()];
        const raised = (t: Thing) => this.chosen.has(t.item.id) || this.grabbed.has(t.item.id) || t.lift.x > 0.002;
        const stalls = all.filter(t => t.item.t === 'stall');
        p.begin(v, camera.dpr, this.crisp.x);
        const settling = this.labels.settle(all, edit, dt);
        if (edit) p.grid();
        for (const t of all) if (t.item.t === 'area') p.area(t);
        p.roads(all.filter(t => t.item.t === 'road'));
        this.labels.draw();
        for (const t of stalls) if (!raised(t)) p.stall(t, edit);
        for (const t of stalls) if (raised(t)) p.stall(t, edit);
        for (const t of all) if (t.chosen.x > 0.004) (t.item.t === 'mark' || t.item.t === 'text' ? this.labels : p).outline(t);
        for (const r of this.rings) {
            const t = this.things.get(r.id);
            if (t) p.ring(t, r.rubbed === null ? 0 : inkEase(r.rubbed / RUB), inkEase(r.drawn / DRAW));
        }
        if (this._overlay) {
            const { ctx } = p;
            ctx.save();
            ctx.setTransform(camera.dpr, 0, 0, camera.dpr, 0, 0);
            ctx.globalAlpha = 1;
            this._overlay(ctx, v, p.ink);
            ctx.restore();
        }
        if (this.doc.items.length) this.shown = true;
        return settling;
    }
}
