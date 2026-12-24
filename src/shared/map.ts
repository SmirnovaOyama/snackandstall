// The map as data: what the admin draws, the Worker stores and the page shows.
//
// Distances are metres. x runs east and y runs south, so north is up on screen.
// Angles are degrees, clockwise. A box is placed by its centre.

export interface Pt {
    x: number;
    y: number;
}
export interface Box extends Pt {
    w: number;
    h: number;
    r: number;
}

/** A pitch on the ground, with a number. Its front, where people queue, is its local +y side: south at r = 0. */
export interface Stall extends Box {
    id: string;
    t: 'stall';
    code: string;
    /** Who stands here, by the vendor's id. */
    vendor: number | null;
}
export interface Road {
    id: string;
    t: 'road';
    pts: Pt[];
    width: number;
    name: string;
}
export const AREA_KINDS = ['campus', 'building', 'green', 'seats', 'ground'] as const;
export type AreaKind = (typeof AREA_KINDS)[number];
export interface Area extends Box {
    id: string;
    t: 'area';
    kind: AreaKind;
    name: string;
}
export const MARK_KINDS = ['gate', 'toilet', 'bin', 'sink', 'seat', 'bike', 'bus', 'power'] as const;
export type MarkKind = (typeof MARK_KINDS)[number];
export interface Mark extends Pt {
    id: string;
    t: 'mark';
    kind: MarkKind;
    name: string;
}
export interface Label extends Pt {
    id: string;
    t: 'text';
    text: string;
}
export type Item = Stall | Road | Area | Mark | Label;
export interface MapDoc {
    v: 1;
    /** In drawing order within a kind; areas always lie under roads, roads under stalls. */
    items: Item[];
}

export const EMPTY_MAP: MapDoc = { v: 1, items: [] };
export const AREA_NAMES: Record<AreaKind, string> = { campus: '校园', building: '建筑', green: '绿地', seats: '座位区', ground: '空地' };
export const MARK_NAMES: Record<MarkKind, string> = {
    gate: '校门',
    toilet: '厕所',
    bin: '垃圾桶',
    sink: '洗手池',
    seat: '桌椅',
    bike: '停车',
    bus: '公交站',
    power: '电源',
};

export const uid = (): string => Math.random().toString(36).slice(2, 10);
export const isStall = (i: Item): i is Stall => i.t === 'stall';
export const stallsOf = (doc: MapDoc): Stall[] => doc.items.filter(isStall);
/** The stall each vendor stands at. */
export const stallByVendor = (doc: MapDoc): Map<number, Stall> =>
    new Map(stallsOf(doc).flatMap(s => (s.vendor === null ? [] : [[s.vendor, s] as const])));

// ── geometry ─────────────────────────────────────────────────────────────

const RAD = Math.PI / 180;
export const turn = (p: Pt, deg: number): Pt => {
    const c = Math.cos(deg * RAD);
    const s = Math.sin(deg * RAD);
    return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
};
/** A point on the ground, as the box sees it: from its centre, along its own sides. */
export const toLocal = (b: Box, p: Pt): Pt => turn({ x: p.x - b.x, y: p.y - b.y }, -b.r);
export const fromLocal = (b: Box, p: Pt): Pt => {
    const q = turn(p, b.r);
    return { x: q.x + b.x, y: q.y + b.y };
};
export const corners = (b: Box): Pt[] =>
    [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
    ].map(([sx, sy]) => fromLocal(b, { x: (sx! * b.w) / 2, y: (sy! * b.h) / 2 }));

export interface Bounds {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}
const pointsOf = (i: Item): Pt[] => {
    if (i.t === 'stall' || i.t === 'area') return corners(i);
    if (i.t === 'road') return i.pts.flatMap(p => [
        { x: p.x - i.width / 2, y: p.y - i.width / 2 },
        { x: p.x + i.width / 2, y: p.y + i.width / 2 },
    ]);
    return [i];
};
export function boundsOf(items: readonly Item[]): Bounds | null {
    let b: Bounds | null = null;
    for (const p of items.flatMap(pointsOf)) {
        b ??= { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
        b.x0 = Math.min(b.x0, p.x);
        b.y0 = Math.min(b.y0, p.y);
        b.x1 = Math.max(b.x1, p.x);
        b.y1 = Math.max(b.y1, p.y);
    }
    return b;
}

const toSegment = (p: Pt, a: Pt, b: Pt): number => {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len)) : 0;
    return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
};
/** Whether a point on the ground lands on an item; `slop` is how far outside still counts, in metres. */
export function hits(i: Item, p: Pt, slop = 0): boolean {
    if (i.t === 'stall' || i.t === 'area') {
        const q = toLocal(i, p);
        return Math.abs(q.x) <= i.w / 2 + slop && Math.abs(q.y) <= i.h / 2 + slop;
    }
    if (i.t === 'road') return i.pts.slice(1).some((b, n) => toSegment(p, i.pts[n]!, b) <= i.width / 2 + slop);
    return Math.hypot(p.x - i.x, p.y - i.y) <= 1.2 + slop;
}

/** How far a stall is from the school gate in a straight line, to the nearest five metres; null without a gate. */
export function fromGate(doc: MapDoc, s: Pt): number | null {
    const gate = doc.items.find(i => i.t === 'mark' && i.kind === 'gate') as Mark | undefined;
    return gate ? Math.round(Math.hypot(s.x - gate.x, s.y - gate.y) / 5) * 5 : null;
}

// ── laying stalls ────────────────────────────────────────────────────────

export interface RowOptions {
    w: number;
    h: number;
    gap: number;
}
/**
 * The pitches a drag from `a` to `b` lays: as many as fit, side by side, the
 * first centred on `a`. Their fronts are on the right of the way the hand
 * went, so a row dragged east faces south, and one dragged west faces north.
 */
export function layRow(a: Pt, b: Pt, { w, h, gap }: RowOptions): Box[] {
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const deg = len < 0.01 ? 0 : Math.atan2(b.y - a.y, b.x - a.x) / RAD;
    const count = 1 + Math.floor(len / (w + gap) + 1e-6);
    const step = turn({ x: w + gap, y: 0 }, deg);
    return Array.from({ length: count }, (_, i) => ({ x: a.x + step.x * i, y: a.y + step.y * i, w, h, r: ((deg % 360) + 360) % 360 }));
}
export const codeOf = (prefix: string, n: number): string => `${prefix}${String(n).padStart(2, '0')}`;
const splitCode = (code: string): [string, number] => {
    const m = /^(.*?)(\d*)$/.exec(code)!;
    return [m[1]!, m[2] ? Number(m[2]) : 0];
};
/** The next letter no stall uses yet: A, B … Z, AA … */
export function nextPrefix(doc: MapDoc): string {
    const used = new Set(stallsOf(doc).map(s => splitCode(s.code)[0]));
    for (let i = 0; ; i++) {
        const p = i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(64 + Math.floor(i / 26)) + String.fromCharCode(65 + (i % 26));
        if (!used.has(p)) return p;
    }
}
/** The first number free after a prefix: 13 when A12 is the last. */
export const nextNumber = (doc: MapDoc, prefix: string): number =>
    1 + Math.max(0, ...stallsOf(doc).map(s => splitCode(s.code)).filter(([p]) => p === prefix).map(([, n]) => n));
export const byCode = (a: Stall, b: Stall): number => {
    const [p, n] = splitCode(a.code);
    const [q, m] = splitCode(b.code);
    return p === q ? n - m : p < q ? -1 : 1;
};

// ── who stands where ─────────────────────────────────────────────────────

/**
 * Puts a vendor at a stall. Whoever was there changes places with them: they
 * take the stall the vendor came from, or none if the vendor had none.
 */
export function assign(doc: MapDoc, stallId: string, vendor: number | null): MapDoc {
    const target = stallsOf(doc).find(s => s.id === stallId);
    if (!target || target.vendor === vendor) return doc;
    const out = target.vendor;
    return {
        ...doc,
        items: doc.items.map(i => {
            if (i.t !== 'stall') return i;
            if (i.id === stallId) return { ...i, vendor };
            if (vendor !== null && i.vendor === vendor) return { ...i, vendor: out };
            return i;
        }),
    };
}

// ── what comes in from outside ───────────────────────────────────────────

export class MapError extends Error {}
const LIMIT = 3000;
const num = (v: unknown, lo: number, hi: number, what: string): number => {
    if (typeof v !== 'number' || !Number.isFinite(v) || v < lo || v > hi) throw new MapError(`${what} is out of range.`);
    return Math.round(v * 1000) / 1000;
};
const str = (v: unknown, max: number, what: string): string => {
    if (typeof v !== 'string' || v.length > max) throw new MapError(`${what} must be text of at most ${max} characters.`);
    return v;
};
const one = <T extends string>(v: unknown, of: readonly T[], what: string): T => {
    if (!of.includes(v as T)) throw new MapError(`${what} isn’t one of ${of.join(', ')}.`);
    return v as T;
};
/** A map read from a request: checked field by field, anything unknown dropped. Throws MapError. */
export function cleanMap(v: unknown): MapDoc {
    const raw = (v as { items?: unknown } | null)?.items;
    if (!Array.isArray(raw)) throw new MapError('items must be a list.');
    if (raw.length > LIMIT) throw new MapError(`A map holds at most ${LIMIT} things.`);
    const ids = new Set<string>();
    const vendors = new Set<number>();
    const items = raw.map((r: Record<string, unknown>): Item => {
        const id = str(r?.id, 40, 'id');
        if (!id || ids.has(id)) throw new MapError('Every item needs an id of its own.');
        ids.add(id);
        const pt = () => ({ x: num(r.x, -5000, 5000, 'x'), y: num(r.y, -5000, 5000, 'y') });
        const box = () => ({ ...pt(), w: num(r.w, 0.2, 5000, 'w'), h: num(r.h, 0.2, 5000, 'h'), r: num(r.r, -3600, 3600, 'r') });
        switch (r.t) {
            case 'stall': {
                const vendor = r.vendor === null || r.vendor === undefined ? null : num(r.vendor, 1, 2 ** 40, 'vendor');
                if (vendor !== null) {
                    if (!Number.isInteger(vendor) || vendors.has(vendor)) throw new MapError('A vendor stands at one stall at a time.');
                    vendors.add(vendor);
                }
                return { id, t: 'stall', ...box(), code: str(r.code, 12, 'code'), vendor };
            }
            case 'area':
                return { id, t: 'area', ...box(), kind: one(r.kind, AREA_KINDS, 'kind'), name: str(r.name ?? '', 40, 'name') };
            case 'mark':
                return { id, t: 'mark', ...pt(), kind: one(r.kind, MARK_KINDS, 'kind'), name: str(r.name ?? '', 40, 'name') };
            case 'text':
                return { id, t: 'text', ...pt(), text: str(r.text, 60, 'text') };
            case 'road': {
                if (!Array.isArray(r.pts) || r.pts.length < 2 || r.pts.length > 200) throw new MapError('A road runs through 2 to 200 points.');
                const pts = r.pts.map((p: Record<string, unknown>) => ({ x: num(p?.x, -5000, 5000, 'x'), y: num(p?.y, -5000, 5000, 'y') }));
                return { id, t: 'road', pts, width: num(r.width, 0.5, 200, 'width'), name: str(r.name ?? '', 40, 'name') };
            }
            default:
                throw new MapError('That isn’t something a map holds.');
        }
    });
    return { v: 1, items };
}
