// Where the map is seen from, and how that moves: under the hand, thrown,
// settling back at the edges, and in flight. Nothing here draws or listens;
// stage.ts hears the pointers and steps this once a frame.
//
// The camera looks at the middle of the clear part of the canvas, what the
// islands leave free, so an island that opens slides the map along with it.
import { Spring, W } from '../lib/spring.ts';
import type { Bounds, Pt } from '../shared/map.ts';
import type { Insets, View } from './types.ts';

/** Friction: a thrown map's speed falls to 1/e in this many seconds. */
const TAU = 0.32;
/** The closest the map comes, 56 px to a metre, as log2. */
const CLOSEST = Math.log2(56);
/** How readily the map still follows once it is past an edge: the share iOS gives its own lists. */
const GIVE = 0.55;
/** Van Wijk and Nuij's trade between zooming out and going far. */
const RHO = 1.35;
/** How stiff a zoom about a point is; its momentum runs out at the same rate. */
const ZOOM_W = 12;
/** Where a map with nothing on it is looked at. */
const NOWHERE: Bounds = { x0: -30, y0: -20, x1: 30, y1: 20 };
/** How far out the editor can always go, however little is drawn yet: 3 px to a metre. */
const DRAWING = Math.log2(3);

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** How far something shows past its edge when the hand has pulled it `over`, in a space of `room`. */
const band = (over: number, room: number): number => {
    const q = (Math.abs(over) * GIVE) / room;
    return (Math.sign(over) * room * q) / (q + 1);
};
/** The other way: how far the hand must have pulled for it to show there. */
const unband = (seen: number, room: number): number => {
    const s = Math.min(Math.abs(seen) / room, 0.9);
    return (Math.sign(seen) * (s / (1 - s)) * room) / GIVE;
};
/** How much of the hand's speed is left at that point. */
const slack = (seen: number, room: number): number => (seen ? GIVE * (1 - Math.min(Math.abs(seen) / room, 0.9)) ** 2 : 1);

/** Close enough to its mark that nobody could see the difference, at `k` px to a unit: puts it there. */
const landed = (s: Spring, k: number): boolean => {
    if (Math.abs(s.x - s.to) * k > 0.04 || Math.abs(s.v) * k > 0.8) return false;
    s.jump(s.to);
    return true;
};

/** A view that also gives the painter the ground's origin on screen, and the box the islands leave clear. */
export interface Sight extends View {
    ox: number;
    oy: number;
    clear: Bounds;
}

type Run = { step(dt: number): boolean } & (
    | { kind: 'glide' | 'fly' }
    | { kind: 'zoom'; to: number }
    | { kind: 'settle'; x: Spring; y: Spring; z: Spring }
    | { kind: 'scroll'; raw: Pt }
    | { kind: 'squeeze'; raw: number }
);

export class Camera {
    width = 1;
    height = 1;
    dpr = 1;
    /** The ground in the middle of the clear part, and the zoom: log2 of the pixels to a metre. */
    x = 0;
    y = 0;
    z = 3;
    /** The editor leaves room around the map to draw in. */
    roomy = false;
    private vx = 0;
    private vy = 0;
    private vz = 0;
    private bounds = NOWHERE;
    private readonly inset: Record<keyof Insets, Spring> = { top: new Spring(0), right: new Spring(0), bottom: new Spring(0), left: new Spring(0) };
    private run: Run | null = null;
    /** What a press stopped, in case it only meant to tap. */
    private stopped: Run | null = null;
    private grip: { ground: Pt; z: number; spread: number; at: Pt; now: number } | null = null;
    /** What fit() was last asked for, while the view is still as it left it; it then holds through a resize. */
    private fitted: { b: Bounds | null } | null = null;

    get scale(): number {
        return 2 ** this.z;
    }
    get held(): boolean {
        return this.grip !== null;
    }
    get flying(): boolean {
        return this.run?.kind === 'fly';
    }

    // ── the space there is ───────────────────────────────────────────────

    /** The clear part: its middle and size. `settled`: as it will be once the islands have stopped. */
    clear(settled = false): { x: number; y: number; w: number; h: number } {
        const at = (k: keyof Insets) => (settled ? this.inset[k].to : this.inset[k].x);
        // Under a sheet pulled all the way up there is next to nothing left:
        // the map then stays put rather than squeezing into a slit.
        const axis = (size: number, before: number, after: number): [number, number] => {
            const least = Math.min(size, Math.max(140, size * 0.34));
            const free = size - before - after;
            const mid = before + free / 2;
            return free >= least ? [mid, free] : [clamp(mid, least / 2, size - least / 2), least];
        };
        const [x, w] = axis(this.width, at('left'), at('right'));
        const [y, h] = axis(this.height, at('top'), at('bottom'));
        return { x, y, w, h };
    }
    private zoomFor(b: Bounds): number {
        const c = this.clear(true);
        const pad = clamp(Math.min(c.w, c.h) * 0.06, 14, 40);
        return Math.log2(Math.min((c.w - 2 * pad) / Math.max(b.x1 - b.x0, 2), (c.h - 2 * pad) / Math.max(b.y1 - b.y0, 2)));
    }
    private get farthest(): number {
        const whole = this.zoomFor(this.bounds);
        return this.roomy ? Math.min(whole - 1, DRAWING) : Math.min(whole, CLOSEST - 1);
    }
    /**
     * Where the middle of the view may rest. With the whole map in view that is
     * one point, the map's own middle; a third closer in, anything on the map
     * can be brought to the middle of the screen. The editor can push the map
     * all the way out of view, to draw on beside it.
     */
    private limits(z: number): Bounds {
        const { x0, y0, x1, y1 } = this.bounds;
        const k = this.roomy ? 1 : clamp(4 * (1 - 2 ** (this.farthest - z)), 0, 1);
        const c = this.roomy ? this.clear() : null;
        const w = ((x1 - x0) / 2) * k + (c ? Math.max(40, c.w / 2 ** (z + 1)) : 0);
        const h = ((y1 - y0) / 2) * k + (c ? Math.max(40, c.h / 2 ** (z + 1)) : 0);
        return { x0: (x0 + x1) / 2 - w, y0: (y0 + y1) / 2 - h, x1: (x0 + x1) / 2 + w, y1: (y0 + y1) / 2 + h };
    }
    /** Where the view goes when the hand would have it at `p`: resisting past the limits. `loose` is the way back. */
    private give(p: Pt, z: number, loose = false): Pt {
        const l = this.limits(z);
        const c = this.clear();
        const s = 2 ** z;
        const f = loose ? unband : band;
        const nx = clamp(p.x, l.x0, l.x1);
        const ny = clamp(p.y, l.y0, l.y1);
        return { x: nx + f((p.x - nx) * s, c.w) / s, y: ny + f((p.y - ny) * s, c.h) / s };
    }
    private giveZoom(z: number, loose = false): number {
        const n = clamp(z, this.farthest, CLOSEST);
        return n + (loose ? unband : band)(z - n, 1);
    }

    // ── what the stage tells it ──────────────────────────────────────────

    resize(width: number, height: number, dpr: number): void {
        const same = width === this.width && height === this.height;
        this.width = width;
        this.height = height;
        this.dpr = dpr;
        if (!same) this.refit(true);
    }
    /** What there is to see on the map, which is as far as the view goes. Null: nothing yet. */
    setBounds(b: Bounds | null): void {
        this.bounds = b ?? NOWHERE;
    }
    setInsets(i: Partial<Insets>, still: boolean): void {
        let changed = false;
        for (const k of ['top', 'right', 'bottom', 'left'] as const) {
            const to = i[k];
            if (to === undefined || (this.inset[k].to === to && (!still || this.inset[k].x === to))) continue;
            changed = true;
            if (still) this.inset[k].jump(to);
            else this.inset[k].go(to);
        }
        if (changed) this.refit(still);
    }
    /** The clear part has changed: what was fitted into it is again, and the view keeps within its limits. */
    private refit(still: boolean): void {
        if (this.grip) return;
        if (this.fitted) {
            const t = this.fitting(this.fitted.b);
            if (still) this.jump(t.x, t.y, t.z);
            else this.settle(t.x, t.y, t.z);
        } else if (!this.run || this.run.kind === 'settle') this.tuck();
    }
    private fitting(b: Bounds | null): { x: number; y: number; z: number } {
        const box = b ?? this.bounds;
        return { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2, z: clamp(this.zoomFor(box), this.farthest, CLOSEST - 0.5) };
    }

    // ── under the hand ───────────────────────────────────────────────────

    /** A press: whatever was moving stops where it is. */
    stop(): void {
        this.stopped = this.run;
        this.run = null;
        this.vx = this.vy = this.vz = 0;
    }
    /** That press came to nothing: back inside the limits if it caught the map outside them. With `resume`, the flight goes on. */
    leave(resume = false): void {
        if (resume && this.stopped?.kind === 'fly') this.run = this.stopped;
        else if (!this.grip && !this.run) this.tuck();
        this.stopped = null;
    }
    get wasFlying(): boolean {
        return this.stopped?.kind === 'fly';
    }
    /** Takes hold of the ground under a point; with two fingers, `spread` is how far apart they are. */
    hold(at: Pt, spread = 0): void {
        this.run = this.stopped = this.fitted = null;
        const c = this.clear();
        const s = this.scale;
        const p = this.give(this, this.z, true);
        this.grip = {
            ground: { x: p.x + (at.x - c.x) / s, y: p.y + (at.y - c.y) / s },
            z: spread ? this.giveZoom(this.z, true) : this.z,
            spread,
            at,
            now: spread,
        };
    }
    /** The hand has moved: the ground it holds goes with it. */
    drag(at: Pt, spread = 0): void {
        const g = this.grip;
        if (!g) return;
        g.at = at;
        g.now = spread;
        if (g.spread && spread) this.z = this.giveZoom(g.z + Math.log2(spread / g.spread));
        const c = this.clear();
        const s = this.scale;
        const p = this.give({ x: g.ground.x - (at.x - c.x) / s, y: g.ground.y - (at.y - c.y) / s }, this.z);
        this.x = p.x;
        this.y = p.y;
    }
    /** Lets go with the hand's speed, in px and in octaves a second. */
    letGo(v: Pt, vz = 0, at?: Pt): void {
        const hand = at ?? this.grip?.at ?? this.clear();
        this.grip = null;
        const n = clamp(this.z, this.farthest, CLOSEST);
        const past = this.z - n;
        if (Math.abs(vz) > 0.35 || Math.abs(past) > 1e-4) {
            const speed = clamp(vz, -7, 7) * slack(past, 1);
            this.zoomTo(this.z + speed / ZOOM_W, hand, speed, v);
            return;
        }
        const c = this.clear();
        const l = this.limits(this.z);
        const s = this.scale;
        this.glide((-v.x / s) * slack((this.x - clamp(this.x, l.x0, l.x1)) * s, c.w), (-v.y / s) * slack((this.y - clamp(this.y, l.y0, l.y1)) * s, c.h));
    }
    /** Moves the view by so many pixels, without going past the limits: a tool's press near the edge of the canvas. */
    creep(dx: number, dy: number): void {
        const l = this.limits(this.z);
        const s = this.scale;
        this.fitted = null;
        this.x = clamp(this.x + dx / s, Math.min(l.x0, this.x), Math.max(l.x1, this.x));
        this.y = clamp(this.y + dy / s, Math.min(l.y0, this.y), Math.max(l.y1, this.y));
    }

    // ── the wheel ────────────────────────────────────────────────────────

    /** A trackpad's scroll. Its momentum is the system's own, so past the edge the map only leans, and comes back as the pushing dies down. */
    scroll(dx: number, dy: number): void {
        this.fitted = null;
        let r = this.run;
        if (r?.kind !== 'scroll') {
            const raw = this.give(this, this.z, true);
            r = {
                kind: 'scroll',
                raw,
                step: dt => {
                    const l = this.limits(this.z);
                    const e = Math.exp(-dt * 9);
                    const nx = clamp(raw.x, l.x0, l.x1);
                    const ny = clamp(raw.y, l.y0, l.y1);
                    raw.x = nx + (raw.x - nx) * e;
                    raw.y = ny + (raw.y - ny) * e;
                    const p = this.give(raw, this.z);
                    this.x = p.x;
                    this.y = p.y;
                    return Math.hypot(raw.x - nx, raw.y - ny) * this.scale > 0.1;
                },
            };
            this.run = r;
        }
        r.raw.x += dx / this.scale;
        r.raw.y += dy / this.scale;
        const p = this.give(r.raw, this.z);
        this.x = p.x;
        this.y = p.y;
    }
    /** A trackpad's pinch: closer by `dz` octaves about a point, at once. */
    squeeze(dz: number, at: Pt): void {
        this.fitted = null;
        const old = this.run?.kind === 'squeeze' ? this.run.raw : this.giveZoom(this.z, true);
        const g = this.ground(at);
        const put = (raw: number) => {
            // The limits close in on the map's middle as it gets smaller, and take the view along.
            const l0 = this.limits(this.z);
            const ex = this.x - clamp(this.x, l0.x0, l0.x1);
            const ey = this.y - clamp(this.y, l0.y0, l0.y1);
            this.z = this.giveZoom(raw);
            const s = this.scale;
            const c = this.clear();
            const l = this.limits(this.z);
            this.x = clamp(g.x - (at.x - c.x) / s - ex, l.x0, l.x1) + ex * 0.9;
            this.y = clamp(g.y - (at.y - c.y) / s - ey, l.y0, l.y1) + ey * 0.9;
        };
        const run: Run & { kind: 'squeeze' } = {
            kind: 'squeeze',
            raw: old + dz,
            step: dt => {
                const n = clamp(run.raw, this.farthest, CLOSEST);
                const past = (run.raw - n) * Math.exp(-dt * 9);
                if (run.raw === n) return false;
                run.raw = Math.abs(past) < 1e-4 ? n : n + past;
                put(run.raw);
                return run.raw !== n;
            },
        };
        this.run = run;
        put(run.raw);
    }

    // ── on its own ───────────────────────────────────────────────────────

    /** On with this speed (metres a second), slowing down; at an edge it runs a little over and comes back. */
    private glide(vx: number, vy: number): void {
        const l = this.limits(this.z);
        const s = this.scale;
        const axis = (x: number, v: number, lo: number, hi: number, put: (x: number) => void) => {
            let edge: Spring | null = null;
            const meet = () => {
                edge = new Spring(x);
                edge.v = v;
                edge.to = clamp(x, lo, hi);
            };
            if (x < lo || x > hi) meet();
            return (dt: number): boolean => {
                if (edge) {
                    edge.step(dt);
                    const done = landed(edge, s);
                    put(edge.x);
                    return !done;
                }
                const e = Math.exp(-dt / TAU);
                x += v * TAU * (1 - e);
                v *= e;
                if (x < lo || x > hi) meet();
                put(x);
                return edge !== null || Math.abs(v) * s > 4;
            };
        };
        const ax = axis(this.x, vx, l.x0, l.x1, x => (this.x = x));
        const ay = axis(this.y, vy, l.y0, l.y1, y => (this.y = y));
        this.run = {
            kind: 'glide',
            step: dt => {
                const a = ax(dt);
                return ay(dt) || a;
            },
        };
    }
    /** Zooms on the spring, holding the ground under a point where it is, or letting it drift on with the hand's speed. */
    zoomTo(z: number, at: Pt, vz = this.vz, v: Pt = { x: 0, y: 0 }): void {
        this.fitted = null;
        const to = clamp(z, this.farthest, CLOSEST);
        const g = this.ground(at);
        const zs = new Spring(this.z, ZOOM_W);
        zs.v = vz;
        zs.to = to;
        // Where that would leave the view, and what brings it back inside the limits on the way.
        const c1 = this.clear(true);
        const s1 = 2 ** to;
        const l = this.limits(to);
        const ex = g.x - (at.x + v.x * TAU - c1.x) / s1;
        const ey = g.y - (at.y + v.y * TAU - c1.y) / s1;
        const fx = new Spring(0);
        const fy = new Spring(0);
        fx.to = clamp(ex, l.x0, l.x1) - ex;
        fy.to = clamp(ey, l.y0, l.y1) - ey;
        let mx = at.x;
        let my = at.y;
        let ux = v.x;
        let uy = v.y;
        this.run = {
            kind: 'zoom',
            to,
            step: dt => {
                zs.step(dt);
                fx.step(dt);
                fy.step(dt);
                const e = Math.exp(-dt / TAU);
                mx += ux * TAU * (1 - e);
                my += uy * TAU * (1 - e);
                ux *= e;
                uy *= e;
                // A thousandth of an octave moves the edge of a big screen by half a pixel.
                const a = landed(zs, 800);
                const b = landed(fx, s1);
                const d = landed(fy, s1);
                this.z = zs.x;
                const s = this.scale;
                const c = this.clear();
                this.x = g.x - (mx - c.x) / s + fx.x;
                this.y = g.y - (my - c.y) / s + fy.x;
                return !a || !b || !d || Math.hypot(ux, uy) > 4;
            },
        };
    }
    /** Closer or farther by so many octaves; one after another they add up. */
    zoomBy(dz: number, at?: Pt): void {
        const from = this.run?.kind === 'zoom' ? this.run.to : this.z;
        this.zoomTo(from + dz, at ?? this.clear(true));
    }
    /** To a place on three springs: short moves, and ones whose end keeps changing. */
    private settle(x: number, y: number, z: number): void {
        let r = this.run;
        if (r?.kind !== 'settle') {
            const spring = (at: number, v: number) => {
                const s = new Spring(at, W);
                s.v = v;
                return s;
            };
            const [sx, sy, sz] = [spring(this.x, this.vx), spring(this.y, this.vy), spring(this.z, this.vz)];
            r = {
                kind: 'settle',
                x: sx,
                y: sy,
                z: sz,
                step: dt => {
                    sx.step(dt);
                    sy.step(dt);
                    sz.step(dt);
                    const s = 2 ** sz.to;
                    const a = landed(sx, s);
                    const b = landed(sy, s);
                    const c = landed(sz, 800);
                    this.x = sx.x;
                    this.y = sy.x;
                    this.z = sz.x;
                    return !a || !b || !c;
                },
            };
            this.run = r;
        }
        r.x.go(x);
        r.y.go(y);
        r.z.go(z);
    }
    /** Back inside the limits, if it's outside them or on its way there. */
    private tuck(): void {
        const r = this.run?.kind === 'settle' ? this.run : null;
        const z = clamp(r ? r.z.to : this.z, this.farthest, CLOSEST);
        const l = this.limits(z);
        const x = clamp(r ? r.x.to : this.x, l.x0, l.x1);
        const y = clamp(r ? r.y.to : this.y, l.y0, l.y1);
        if (Math.abs(z - this.z) > 1e-4 || Math.hypot(x - this.x, y - this.y) * this.scale > 0.1) this.settle(x, y, z);
    }
    /** Along by so many pixels, on the spring: the arrow keys. */
    nudge(dx: number, dy: number): void {
        const r = this.run?.kind === 'settle' ? this.run : null;
        const z = r ? r.z.to : this.z;
        const s = 2 ** z;
        const l = this.limits(z);
        this.fitted = null;
        this.settle(clamp((r ? r.x.to : this.x) + dx / s, l.x0, l.x1), clamp((r ? r.y.to : this.y) + dy / s, l.y0, l.y1), z);
    }
    jump(x: number, y: number, z: number): void {
        this.run = null;
        this.x = x;
        this.y = y;
        this.z = z;
        this.vx = this.vy = this.vz = 0;
    }
    /** All of this in view; null is the whole map. */
    fit(b: Bounds | null, still: boolean): void {
        const t = this.fitting(b);
        if (still) this.jump(t.x, t.y, t.z);
        else this.fly(t.x, t.y, t.z);
        this.fitted = { b };
    }
    /** The view is somebody's own now, not a fit to be kept. */
    unfit(): void {
        this.fitted = null;
    }
    /** Brings a place to the middle, no farther than `least` px to a metre. */
    flyTo(p: Pt, least: number): void {
        const z = clamp(Math.max(this.run?.kind === 'fly' ? 0 : this.z, Math.log2(least), this.farthest + 0.42), this.farthest, CLOSEST);
        this.fly(p.x, p.y, z);
    }
    /**
     * Van Wijk and Nuij's path: far moves draw back, travel and come in again,
     * in the proportion that looks like one even movement. It runs on the
     * spring's curve, and what speed the view already had dies down along it.
     */
    private fly(x1: number, y1: number, z1: number): void {
        this.fitted = null;
        const { x: x0, y: y0, z: z0 } = this;
        const c = this.clear(true);
        const span = Math.max(c.w, c.h);
        const w0 = span / 2 ** z0;
        const w1 = span / 2 ** z1;
        const d = Math.hypot(x1 - x0, y1 - y0);
        const r2 = RHO * RHO;
        const near = d < 1e-4 * Math.min(w0, w1);
        const r0 = near ? 0 : -Math.asinh((w1 * w1 - w0 * w0 + r2 * r2 * d * d) / (2 * w0 * r2 * d));
        const r1 = near ? 0 : -Math.asinh((w1 * w1 - w0 * w0 - r2 * r2 * d * d) / (2 * w1 * r2 * d));
        const len = near ? Math.abs(Math.log(w1 / w0)) / RHO : (r1 - r0) / RHO;
        /** How far along the ground, 0 to 1, and how wide the view, after a share of the way. */
        const path = (e: number): [number, number] => {
            if (near) return [e, w0 * (w1 / w0) ** e];
            const s = RHO * len * e + r0;
            return [(w0 / (r2 * d)) * (Math.cosh(r0) * Math.tanh(s) - Math.sinh(r0)), (w0 * Math.cosh(r0)) / Math.cosh(s)];
        };
        const w = 8 / (0.5 + 0.6 * clamp((len - 0.15) / 2, 0, 1));
        const px = this.vx * this.scale;
        const py = this.vy * this.scale;
        const pz = this.vz;
        let t = 0;
        this.run = {
            kind: 'fly',
            step: dt => {
                t += dt;
                const rest = Math.exp(-w * t);
                const e = 1 - (1 + w * t) * rest;
                if (w * t > 13) {
                    this.x = x1;
                    this.y = y1;
                    this.z = z1;
                    return false;
                }
                const [u, wide] = path(e);
                this.z = Math.log2(span / wide) + pz * t * rest;
                const s = this.scale;
                this.x = x0 + (x1 - x0) * u + (px * t * rest) / s;
                this.y = y0 + (y1 - y0) * u + (py * t * rest) / s;
                return true;
            },
        };
    }

    /** On by `dt` seconds. Returns whether it is still moving. */
    step(dt: number): boolean {
        const { x, y, z } = this;
        let sliding = false;
        for (const s of Object.values(this.inset)) if (s.step(dt)) sliding = !landed(s, 1) || sliding;
        if (this.grip) {
            if (sliding) this.drag(this.grip.at, this.grip.now);
            return sliding;
        }
        if (!this.run) {
            this.vx = this.vy = this.vz = 0;
            return sliding;
        }
        const run = this.run;
        const on = run.step(dt);
        if (!on && this.run === run) this.run = null;
        this.vx = on ? (this.x - x) / dt : 0;
        this.vy = on ? (this.y - y) / dt : 0;
        this.vz = on ? (this.z - z) / dt : 0;
        return true;
    }

    /** The ground under a point of the canvas. */
    ground(p: Pt): Pt {
        const c = this.clear();
        const s = this.scale;
        return { x: this.x + (p.x - c.x) / s, y: this.y + (p.y - c.y) / s };
    }
    /** The view as it is now. `crisp`, 0 to 1, is how far it is drawn onto the screen's own pixels. */
    sight(crisp: number): Sight {
        const c = this.clear();
        const s = this.scale;
        const snap = (v: number) => v + (Math.round(v * this.dpr) / this.dpr - v) * crisp;
        const ox = snap(c.x - this.x * s);
        const oy = snap(c.y - this.y * s);
        return {
            scale: s,
            width: this.width,
            height: this.height,
            ox,
            oy,
            clear: { x0: c.x - c.w / 2, y0: c.y - c.h / 2, x1: c.x + c.w / 2, y1: c.y + c.h / 2 },
            toScreen: p => ({ x: ox + p.x * s, y: oy + p.y * s }),
            toGround: p => ({ x: (p.x - ox) / s, y: (p.y - oy) / s }),
        };
    }
}
