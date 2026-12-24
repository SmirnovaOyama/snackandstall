import assert from 'node:assert/strict';
import { test } from 'node:test';
import { KIND_IDS } from '../src/shared/kinds.ts';
import { cleanMap, corners, fromLocal, hits, stallsOf, toLocal, type Area, type Box, type Item, type Mark, type Pt, type Road } from '../src/shared/map.ts';
import { sampleStreet } from '../src/shared/sample.ts';
import { DAY, openAt } from '../src/shared/time.ts';

const { map, vendors, reviews } = sampleStreet();
const stalls = stallsOf(map);
const of = <T extends Item>(t: T['t']) => map.items.filter(i => i.t === t) as T[];
const areas = of<Area>('area');
const roads = of<Road>('road');
const marks = of<Mark>('mark');
const lot = areas.find(a => a.kind === 'ground')!;
/** What nobody walks through. */
const solid = (kinds = ['building', 'green']) => [...stalls, ...areas.filter(a => kinds.includes(a.kind))];
const mean = (ns: number[]) => ns.reduce((a, b) => a + b, 0) / ns.length;

/** How far apart two boxes are, along whichever of their sides parts them best; below zero they overlap. */
function gap(a: Box, b: Box): number {
    const ways = [a.r, a.r + 90, b.r, b.r + 90].map(deg => ({ x: Math.cos((deg * Math.PI) / 180), y: Math.sin((deg * Math.PI) / 180) }));
    return Math.max(
        ...ways.map(w => {
            const [p, q] = [a, b].map(box => corners(box).map(c => c.x * w.x + c.y * w.y)) as [number[], number[]];
            return Math.max(Math.min(...p) - Math.max(...q), Math.min(...q) - Math.max(...p));
        }),
    );
}
/** From a point to the nearest edge of a box; zero inside it. */
const away = (b: Box, p: Pt): number => {
    const q = toLocal(b, p);
    return Math.hypot(Math.max(0, Math.abs(q.x) - b.w / 2), Math.max(0, Math.abs(q.y) - b.h / 2));
};

test('it is a sound map, the same every time', () => {
    assert.deepEqual(cleanMap(JSON.parse(JSON.stringify(map))), map);
    assert.deepEqual(sampleStreet(), { map, vendors, reviews });
    assert.equal(stalls.length, 56);
    assert.equal(new Set(stalls.map(s => s.code)).size, stalls.length, 'every number is used once');
    assert.ok(marks.some(m => m.kind === 'gate' && m.x === 0 && m.y === 0));
    assert.deepEqual(roads.flatMap(r => r.name || []), []);
});

test('everyone has a stall of their own', () => {
    const standing = stalls.flatMap(s => s.vendor ?? []).sort((a, b) => a - b);
    assert.deepEqual(standing, vendors.map((_, i) => i + 1));
    assert.equal(vendors.length, 46);
    assert.equal(new Set(vendors.map(v => v.name)).size, vendors.length);
});

test('vendors sell something of every kind, at sensible prices and hours', () => {
    assert.deepEqual(new Set(vendors.map(v => v.kind)), new Set(KIND_IDS));
    for (const v of vendors) {
        assert.ok(v.name.length <= 20 && v.dishes.length >= 2 && v.dishes.length <= 5, v.name);
        assert.ok(v.dishes.every(d => d.name && d.name.length <= 20 && Number.isInteger(d.price) && d.price! >= 100 && d.price! <= 3000), v.name);
        assert.ok(v.opens >= 0 && v.opens < DAY && v.closes > v.opens && v.closes <= v.opens + DAY, v.name);
        assert.ok(v.days > 0 && v.days <= 127, v.name);
        assert.equal(v.intro + v.contact + v.note, '', 'nothing is written on their behalf');
    }
});

test('something is open from breakfast to one at night', () => {
    const open = (hour: number, day = 2) => vendors.filter(v => openAt(v, { minute: hour * 60, day })).length;
    assert.ok(open(7.5) >= 7 && open(7.5) <= 14, `breakfast: ${open(7.5)}`);
    assert.ok(open(12.5) >= 20, `noon: ${open(12.5)}`);
    assert.ok(open(20) >= 30, `evening: ${open(20)}`);
    assert.ok(open(24.5) >= 3 && open(24.5) <= 10, `after midnight: ${open(24.5)}`);
    assert.equal(open(4), 0);
});

test('reviews have scores but nobody’s words', () => {
    vendors.forEach((v, i) => {
        const own = reviews.filter(r => r.vendor === i + 1);
        assert.ok(own.length >= 4 && own.length <= 30, `${v.name}: ${own.length}`);
        const score = mean(own.map(r => r.score)) / 2;
        assert.ok(score >= 3.2 && score <= 4.8, `${v.name}: ${score}`);
        const dishes = new Set(v.dishes.map(d => d.id));
        for (const r of own) {
            assert.ok(Number.isInteger(r.score) && r.score >= 2 && r.score <= 10);
            assert.ok(r.spent === null || (Number.isInteger(r.spent) && r.spent > 0 && r.spent <= 100_000));
            assert.ok(r.dishes.every(d => dishes.has(d)));
            assert.ok(r.daysAgo >= 1 && r.minute >= v.opens);
            assert.ok(!('body' in r) && !('name' in r));
        }
    });
    assert.ok(new Set(reviews.map(r => r.score)).size >= 7, 'the scores are spread out');
});

test('nothing stands on anything else', () => {
    stalls.forEach((a, i) => {
        for (const b of stalls.slice(i + 1)) assert.ok(gap(a, b) > 0.45, `${a.code} and ${b.code}: ${gap(a, b).toFixed(2)} m`);
        for (const b of areas) {
            if (b.kind === 'campus') assert.ok(gap(a, b) > 6, `${a.code} is off the campus`);
            else if (b !== lot) assert.ok(gap(a, b) > 0.9, `${a.code} and ${b.id}: ${gap(a, b).toFixed(2)} m`);
        }
        assert.ok(corners(a).every(c => hits(lot, c, -0.4)), `${a.code} is inside the lot`);
        assert.ok(corners(a).every(c => roads.every(r => !hits(r, c, 1.5))), `${a.code} is off the road`);
        for (const m of marks) assert.ok(away(a, m) > 0.9, `${a.code} and ${m.id}: ${away(a, m).toFixed(2)} m`);
    });
    marks.forEach((a, i) => {
        for (const b of marks.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 3, `${a.id} and ${b.id}`);
        assert.ok(a.kind === 'gate' || roads.every(r => !hits(r, a, 0.9)), `${a.id} is off the road`);
    });
    for (const r of roads)
        r.pts.slice(1).forEach((to, n) => {
            const from = r.pts[n]!;
            for (let k = 0; k <= 1; k += 0.005) {
                const p = { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
                for (const a of areas) assert.ok(a.kind === 'campus' || away(a, p) > r.width / 2 + 0.4, `${a.id} is off ${r.id}`);
            }
        });
    areas.forEach((a, i) => {
        for (const b of areas.slice(i + 1)) {
            const inside = corners(b).every(c => hits(a, c));
            assert.ok(inside || gap(a, b) >= 0.5, `${a.id} and ${b.id}: one inside the other, or apart`);
        }
    });
});

test('there is room to queue before every stall', () => {
    for (const s of stalls)
        for (let depth = 0.25; depth <= 3; depth += 0.25)
            for (const x of [-1.2, 0, 1.2]) {
                const p = fromLocal(s, { x, y: s.h / 2 + depth });
                const what = solid().find(b => b !== s && hits(b, p));
                assert.ok(!what, `${what?.id} is ${depth} m before ${s.code}`);
            }
});

test('from the gate one can walk to every stall, two abreast', () => {
    // Steps of a quarter of a metre; a place counts when nothing solid is within 0.9 m of it.
    const STEP = 0.25;
    const [x0, x1, y0, y1] = [-36, 36, -54, 0];
    const free = (p: Pt) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1 && solid().every(b => away(b, p) >= 0.9);
    const key = (i: number, j: number) => i * 10_000 + j;
    const reached = new Set([key(0, 0)]);
    const todo: [number, number][] = [[0, 0]];
    for (let next = todo.pop(); next; next = todo.pop()) {
        const [i, j] = next;
        for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]] as [number, number][]) {
            if (reached.has(key(a, b)) || !free({ x: a * STEP, y: b * STEP })) continue;
            reached.add(key(a, b));
            todo.push([a, b]);
        }
    }
    const canStand = (p: Pt) => reached.has(key(Math.round(p.x / STEP), Math.round(p.y / STEP)));
    for (const s of stalls) assert.ok(canStand(fromLocal(s, { x: 0, y: s.h / 2 + 1.2 })), `no way to ${s.code}`);
    const seats = areas.find(a => a.kind === 'seats')!;
    assert.ok(canStand(seats), 'nor to the seats');
    // Straight ahead of the gate, through the middle of the rows to the far one, a way five metres wide.
    for (let y = 0; y >= -47; y -= STEP) for (const b of solid()) assert.ok(away(b, { x: 0, y }) >= Math.min(2.5, y + 48), `${b.id} stands in the way at y = ${y}`);
});
