import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
    assign,
    byCode,
    cleanMap,
    codeOf,
    fromGate,
    hits,
    layRow,
    MapError,
    nextNumber,
    nextPrefix,
    stallByVendor,
    stallsOf,
    type MapDoc,
    type Stall,
} from '../src/shared/map.ts';

const SIZE = { w: 3, h: 3, gap: 0.5 };
const stall = (id: string, vendor: number | null = null, more: Partial<Stall> = {}): Stall => ({ id, t: 'stall', x: 0, y: 0, w: 3, h: 3, r: 0, code: id, vendor, ...more });
const doc = (...items: MapDoc['items']): MapDoc => ({ v: 1, items });
const whoStandsWhere = (d: MapDoc) => Object.fromEntries(stallsOf(d).map(s => [s.id, s.vendor]));

test('a drag lays as many pitches as fit, side by side, the first under the press', () => {
    const row = layRow({ x: 10, y: 5 }, { x: 20.4, y: 5 }, SIZE);
    assert.deepEqual(row.map(b => b.x), [10, 13.5, 17]);
    assert.equal(layRow({ x: 10, y: 5 }, { x: 20.5, y: 5 }, SIZE).length, 4, 'the next one comes as soon as there is room for it');
    assert.deepEqual(layRow({ x: 1, y: 2 }, { x: 1, y: 2 }, SIZE), [{ x: 1, y: 2, w: 3, h: 3, r: 0 }], 'a click lays one');
});

test('a row faces the right of the way the hand went', () => {
    const facing = (dx: number, dy: number) => Math.round(layRow({ x: 0, y: 0 }, { x: dx, y: dy }, SIZE)[0]!.r);
    assert.equal(facing(10, 0), 0, 'east: south');
    assert.equal(facing(0, 10), 90, 'south: west');
    assert.equal(facing(-10, 0), 180, 'west: north');
    assert.equal(facing(0, -10), 270, 'north: east');
    const [a, b] = layRow({ x: 0, y: 0 }, { x: 10, y: 10 }, SIZE);
    assert.ok(Math.abs(Math.hypot(b!.x - a!.x, b!.y - a!.y) - 3.5) < 1e-9, 'a slanting row keeps its spacing');
});

test('numbers go on from the last one, and rows from the last letter', () => {
    assert.equal(codeOf('A', 7), 'A07');
    assert.equal(codeOf('A', 112), 'A112');
    const d = doc(stall('1', null, { code: 'A02' }), stall('2', null, { code: 'A12' }), stall('3', null, { code: 'B1' }), stall('4', null, { code: '7' }));
    assert.equal(nextNumber(d, 'A'), 13);
    assert.equal(nextNumber(d, 'B'), 2);
    assert.equal(nextNumber(d, 'C'), 1);
    assert.equal(nextPrefix(d), 'C');
    assert.equal(nextPrefix(doc()), 'A');
    const full = doc(...Array.from({ length: 26 }, (_, i) => stall(`${i}`, null, { code: `${String.fromCharCode(65 + i)}01` })));
    assert.equal(nextPrefix(full), 'AA');
    assert.deepEqual([...stallsOf(d)].sort(byCode).map(s => s.code), ['7', 'A02', 'A12', 'B1']);
});

test('a vendor takes a stall, moves, changes places, and leaves', () => {
    const d = doc(stall('a', 1), stall('b', 2), stall('c'));
    assert.deepEqual(whoStandsWhere(assign(d, 'c', 3)), { a: 1, b: 2, c: 3 }, 'one without a stall');
    assert.deepEqual(whoStandsWhere(assign(d, 'c', 1)), { a: null, b: 2, c: 1 }, 'to an empty stall');
    assert.deepEqual(whoStandsWhere(assign(d, 'b', 1)), { a: 2, b: 1, c: null }, 'to a taken one: they swap');
    assert.deepEqual(whoStandsWhere(assign(d, 'b', 3)), { a: 1, b: 3, c: null }, 'someone new takes over');
    assert.deepEqual(whoStandsWhere(assign(d, 'a', null)), { a: null, b: 2, c: null }, 'emptied');
    assert.equal(assign(d, 'a', 1), d, 'nothing changes, so it is the same map');
    assert.equal(assign(d, 'nowhere', 1), d);
    assert.deepEqual(whoStandsWhere(d), { a: 1, b: 2, c: null }, 'the map it was given stays as it was');
    assert.equal(stallByVendor(d).get(2)?.id, 'b');
});

test('a point finds a turned stall by its own sides', () => {
    const s = stall('a', null, { x: 10, y: 10, w: 6, h: 2, r: 90 });
    assert.ok(hits(s, { x: 10, y: 12.9 }));
    assert.ok(!hits(s, { x: 12.9, y: 10 }));
    assert.ok(hits(s, { x: 12.9, y: 10 }, 2));
});

test('the way from the gate, to the nearest five metres', () => {
    const gate = { id: 'g', t: 'mark', kind: 'gate', name: '', x: 0, y: 0 } as const;
    assert.equal(fromGate(doc(gate), { x: 30, y: -40 }), 50);
    assert.equal(fromGate(doc(gate), { x: 0, y: -47 }), 45);
    assert.equal(fromGate(doc(), { x: 30, y: -40 }), null);
});

test('a map from outside is read field by field, and reading it twice changes nothing', () => {
    const read = cleanMap({
        v: 9,
        items: [
            { ...stall('a', 4), x: 1.23456, secret: 'x' },
            { id: 'r', t: 'road', width: 12, pts: [{ x: 0, y: 0, z: 1 }, { x: 5, y: 0 }] },
            { id: 'g', t: 'mark', kind: 'gate', x: 0, y: 0 },
            { id: 'l', t: 'area', kind: 'ground', x: 0, y: 0, w: 10, h: 10, r: 0, name: '空地' },
            { id: 't', t: 'text', x: 0, y: 0, text: '入口' },
        ],
    });
    assert.equal(read.v, 1);
    assert.equal((read.items[0] as Stall).x, 1.235);
    assert.ok(!('secret' in read.items[0]!));
    assert.deepEqual(read.items[1], { id: 'r', t: 'road', pts: [{ x: 0, y: 0 }, { x: 5, y: 0 }], width: 12, name: '' });
    assert.equal(JSON.stringify(cleanMap(JSON.parse(JSON.stringify(read)))), JSON.stringify(read));
});

test('a map that makes no sense is refused', () => {
    const refused = (what: string, ...items: unknown[]) => assert.throws(() => cleanMap({ items }), MapError, what);
    assert.throws(() => cleanMap(null), MapError);
    assert.throws(() => cleanMap({ items: 'none' }), MapError);
    assert.throws(() => cleanMap({ items: Array.from({ length: 3001 }, (_, i) => stall(`${i}`)) }), MapError);
    refused('two things with one id', stall('a'), stall('a'));
    refused('no id', stall(''));
    refused('one vendor at two stalls', stall('a', 1), stall('b', 1));
    refused('half a vendor', stall('a', 1.5));
    refused('nowhere', { ...stall('a'), x: Number.NaN });
    refused('too far', { ...stall('a'), y: 5001 });
    refused('text for a number', { ...stall('a'), x: '3' });
    refused('no width', { ...stall('a'), w: 0 });
    refused('a long number', { ...stall('a'), code: 'A'.repeat(13) });
    refused('an unknown thing', { id: 'x', t: 'dragon' });
    refused('an unknown mark', { id: 'x', t: 'mark', kind: 'dragon', x: 0, y: 0 });
    refused('an unknown area', { id: 'x', t: 'area', kind: 'dragon', x: 0, y: 0, w: 1, h: 1, r: 0 });
    refused('a road of one point', { id: 'x', t: 'road', width: 3, pts: [{ x: 0, y: 0 }] });
    refused('nothing at all', null);
});
