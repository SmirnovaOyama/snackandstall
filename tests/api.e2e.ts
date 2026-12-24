// The API from end to end, against a running copy of its own:
//
//   PORT=4181 node --test tests/api.e2e.ts
//
// It empties that copy, works on it, and leaves the made-up street there, so it
// won't run on 4180, where the everyday copy lives. Takes one sign-in and all of
// a minute's reviews: wait a minute before running it again.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, test } from 'node:test';
import type { AdminMap, AdminReviewPage, AdminSettings, AdminVendor, ReviewPage, ReviewResult, Session, Street, VendorInput } from '../src/shared/api.ts';
import { EMPTY_MAP, stallsOf, type MapDoc, type Stall } from '../src/shared/map.ts';
import { sampleStreet } from '../src/shared/sample.ts';

const port = Number(process.env.PORT);
if (!port || port === 4180) throw new Error('Set PORT to a copy that may be emptied, not 4180.');
const base = `http://127.0.0.1:${port}`;
const password = /^ADMIN_PASSWORD\s*=\s*["']?(.*?)["']?\s*$/m.exec(readFileSync(new URL('../.dev.vars', import.meta.url), 'utf8'))?.[1] ?? '';

interface Answer<T> {
    status: number;
    body: T & { error?: string; field?: string };
    raw: string;
    setCookie: string[];
    headers: Headers;
}
/** Someone with a cookie jar. */
class Person {
    jar = new Map<string, string>();
    async call<T = Record<string, unknown>>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<Answer<T>> {
        const cookie = [...this.jar].map(([k, v]) => `${k}=${v}`).join('; ');
        const res = await fetch(base + path, {
            method,
            headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(cookie ? { cookie } : {}), ...headers },
            body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
        });
        const setCookie = res.headers.getSetCookie();
        for (const c of setCookie) {
            const [, name, value] = /^([^=]+)=([^;]*)/.exec(c)!;
            if (value) this.jar.set(name!, value);
            else this.jar.delete(name!);
        }
        const raw = await res.text();
        return { status: res.status, body: JSON.parse(raw) as Answer<T>['body'], raw, setCookie, headers: res.headers };
    }
}
const admin = new Person();
const stranger = new Person();

/** Refused with this status, about this field, in a sentence a reader understands. */
function refused(a: Answer<unknown>, status: number, field?: string): void {
    assert.equal(a.status, status, a.raw.slice(0, 200));
    assert.equal(a.body.field, field, a.raw);
    assert.match(a.body.error ?? '', /^[^A-Za-z!！·]*[\u4e00-\u9fff][^A-Za-z!！·]*。$/, 'a plain Chinese sentence');
}
const fine = <T>(a: Answer<T>, status = 200): T => {
    assert.equal(a.status, status, a.raw.slice(0, 300));
    assert.equal(a.headers.get('cache-control'), 'no-store');
    return a.body;
};

const vendor = (more: Partial<VendorInput> = {}): VendorInput => ({
    name: '测试摊',
    kind: 'grill',
    intro: '',
    dishes: [
        { id: 'one', name: '甲', price: 500 },
        { id: 'two', name: '乙', price: null },
    ],
    opens: 1020,
    closes: 1500,
    days: 127,
    contact: 'SECRET-CONTACT',
    note: 'SECRET-NOTE',
    ...more,
});
const stall = (id: string, vendorId: number | null, x = 0): Stall => ({ id, t: 'stall', x, y: 0, w: 3, h: 3, r: 0, code: id, vendor: vendorId });
const mapOf = (...items: MapDoc['items']): MapDoc => ({ v: 1, items });
const review = (more: Record<string, unknown> = {}) => ({ score: 9, spent: 1200, dishes: ['one'], name: '', body: '', ...more });
const street = async () => fine(await stranger.call<Street>('GET', '/api/street'));

let rev = 0;
let first: AdminVendor;
let second: AdminVendor;

before(async () => {
    const res = await fetch(`${base}/api/street`).catch(() => null);
    if (!res) throw new Error(`Nothing answers on ${base}.`);
});

test('nothing in the back office opens without signing in', async () => {
    const closed: [string, string, unknown?][] = [
        ['GET', '/api/admin/map'],
        ['PUT', '/api/admin/map', { draft: EMPTY_MAP, rev: 1 }],
        ['POST', '/api/admin/map/publish', { rev: 1 }],
        ['POST', '/api/admin/map/revert', { rev: 1 }],
        ['GET', '/api/admin/vendors'],
        ['POST', '/api/admin/vendors', { vendors: [vendor()] }],
        ['PUT', '/api/admin/vendors/1', vendor()],
        ['DELETE', '/api/admin/vendors/1'],
        ['GET', '/api/admin/reviews'],
        ['PUT', '/api/admin/reviews/1', { hidden: true }],
        ['GET', '/api/admin/settings'],
        ['PUT', '/api/admin/settings', { title: '改名' }],
        ['POST', '/api/admin/sample'],
        ['DELETE', '/api/admin/sample'],
        ['GET', '/api/admin/nothing-here'],
    ];
    for (const [method, path, body] of closed) refused(await stranger.call(method, path, body), 401);

    const forger = new Person();
    const later = Date.now() + 1e9;
    for (const forged of [`${later}.`, `${later}.AAAA`, `${later}.${'A'.repeat(43)}`, `${later}.%%%`, 'x.y', '']) {
        forger.jar.set('gate_session', forged);
        refused(await forger.call('GET', '/api/admin/map'), 401);
    }
});

test('the password opens it, and only from this site', async () => {
    assert.deepEqual(fine(await admin.call<Session>('GET', '/api/admin/session')), { signedIn: false, configured: true });
    refused(await admin.call('POST', '/api/admin/session', { password: 'not it' }), 401, 'password');
    refused(await admin.call('POST', '/api/admin/session', { password }, { origin: 'https://elsewhere.example' }), 403);

    const a = await admin.call<Session>('POST', '/api/admin/session', { password }, { origin: base });
    assert.deepEqual(fine(a), { signedIn: true, configured: true });
    assert.match(a.setCookie[0]!, /HttpOnly/);
    assert.match(a.setCookie[0]!, /SameSite=Strict/);
    assert.match(a.setCookie[0]!, /Path=\//);
    assert.deepEqual(fine(await admin.call<Session>('GET', '/api/admin/session')), { signedIn: true, configured: true });

    // The hour in the cookie is signed too.
    const [expires, sig] = admin.jar.get('gate_session')!.split('.');
    const thief = new Person();
    thief.jar.set('gate_session', `${Number(expires) + 1}.${sig}`);
    refused(await thief.call('GET', '/api/admin/map'), 401);
    refused(await admin.call('PUT', '/api/admin/settings', { title: '别处' }, { origin: 'https://elsewhere.example' }), 403);
});

test('begins with nothing: no made-up things, no map', async () => {
    fine(await admin.call('DELETE', '/api/admin/sample'));
    for (const v of fine(await admin.call<AdminVendor[]>('GET', '/api/admin/vendors'))) fine(await admin.call('DELETE', `/api/admin/vendors/${v.id}`));
    rev = fine(await admin.call<AdminMap>('GET', '/api/admin/map')).rev;
    rev = fine(await admin.call<AdminMap>('PUT', '/api/admin/map', { draft: EMPTY_MAP, rev })).rev;
    const m = fine(await admin.call<AdminMap>('POST', '/api/admin/map/publish', { rev }));
    rev = m.rev;
    assert.equal(m.publishedAt, null, 'publishing an empty map takes the street down');
    assert.equal(m.changed, false);
    assert.deepEqual(await street(), { title: '小吃摊', sample: false, publishedAt: null, map: EMPTY_MAP, vendors: [] });
    refused(await admin.call('POST', '/api/admin/map/revert', { rev }), 400);
});

test('vendors are checked, added, changed', async () => {
    const add = (...vendors: unknown[]) => admin.call<AdminVendor[]>('POST', '/api/admin/vendors', { vendors });
    const wrong: [string, Partial<Record<keyof VendorInput, unknown>>][] = [
        ['name', { name: '  ' }],
        ['name', { name: '字'.repeat(21) }],
        ['name', { name: 7 }],
        ['kind', { kind: 'pizza' }],
        ['intro', { intro: '字'.repeat(201) }],
        ['dishes', { dishes: 'all' }],
        ['dishes', { dishes: Array.from({ length: 31 }, (_, i) => ({ id: `${i}`, name: `菜${i}`, price: 1 })) }],
        ['dishes', { dishes: [{ id: 'a', name: '字'.repeat(21), price: 1 }] }],
        ['dishes', { dishes: [{ id: 'a', name: '', price: 100 }] }],
        ['dishes', { dishes: [{ id: 'a', name: '甲', price: -1 }] }],
        ['dishes', { dishes: [{ id: 'a', name: '甲', price: 1.5 }] }],
        ['opens', { opens: 1440 }],
        ['opens', { opens: '17:00' }],
        ['closes', { closes: 1020 }],
        ['closes', { opens: 600, closes: 2041 }],
        ['days', { days: 128 }],
        ['contact', { contact: '1'.repeat(61) }],
        ['note', { note: '字'.repeat(501) }],
    ];
    for (const [field, more] of wrong) refused(await add({ ...vendor(), ...more }), 400, field);
    refused(await add(), 400, 'vendors');
    const third = await add(vendor(), vendor(), vendor({ name: '' }));
    refused(third, 400, 'name');
    assert.match(third.body.error!, /^第 3 个摊主/);
    assert.equal(fine(await admin.call<AdminVendor[]>('GET', '/api/admin/vendors')).length, 0, 'one bad line and none are added');

    [first, second] = fine(await add(vendor({ name: ' 甲\u200b摊\n' }), vendor({ name: '乙摊', kind: 'drink', dishes: [...vendor().dishes, { id: '', name: '', price: null }] })), 201) as [AdminVendor, AdminVendor];
    assert.equal(first.name, '甲摊', 'tidied');
    assert.equal(second.dishes.length, 2, 'an empty row at the end is no dish');
    assert.ok(second.id > first.id && !first.sample && first.count === 0 && first.score === null);

    const changed = fine(await admin.call<AdminVendor>('PUT', `/api/admin/vendors/${first.id}`, vendor({ name: '甲摊', intro: '一行\n\n\n\n两行', dishes: [{ id: 'one', name: '改名', price: 600 }, { id: 'one', name: '新的', price: 1 }] })));
    assert.equal(changed.intro, '一行\n\n两行');
    assert.equal(changed.dishes[0]!.id, 'one', 'a renamed dish keeps its id');
    assert.notEqual(changed.dishes[1]!.id, 'one', 'no two dishes share one');
    first = fine(await admin.call<AdminVendor>('PUT', `/api/admin/vendors/${first.id}`, vendor({ name: '甲摊' })));
    refused(await admin.call('PUT', '/api/admin/vendors/999999', vendor()), 404);
    refused(await admin.call('DELETE', '/api/admin/vendors/999999'), 404);
});

test('the map is saved once at a time, and shown only when published', async () => {
    const save = (draft: unknown, at: unknown) => admin.call<AdminMap>('PUT', '/api/admin/map', { draft, rev: at });
    const old = rev;
    const doc = mapOf(stall('S1', first.id), stall('S2', null, 5), { id: 'g', t: 'mark', kind: 'gate', name: '', x: 0, y: 30 });
    const saved = fine(await save(doc, rev));
    assert.deepEqual(saved.draft, doc);
    assert.equal(saved.rev, old + 1);
    assert.ok(saved.changed && saved.publishedAt === null && saved.savedAt);
    rev = saved.rev;

    refused(await save(mapOf(), old), 409);
    assert.equal(fine(await save(doc, old)).rev, rev, 'the same save again, its answer lost, is no conflict');
    refused(await save(mapOf(stall('S1', 999_999)), rev), 409);
    refused(await save(mapOf(stall('S1', first.id), stall('S2', first.id)), rev), 400, 'draft');
    refused(await save({ items: [{ t: 'dragon' }] }, rev), 400, 'draft');
    refused(await save(doc, 'latest'), 400, 'rev');
    refused(await admin.call('PUT', '/api/admin/map', '{'), 400);
    refused(await admin.call('PUT', '/api/admin/map', '[]'), 400);
    refused(await save({ items: [], padding: 'x'.repeat(700_000) }, rev), 413);
    assert.equal(fine(await admin.call<AdminMap>('GET', '/api/admin/map')).rev, rev, 'none of that changed it');

    assert.equal((await street()).publishedAt, null);
    refused(await stranger.call('GET', `/api/vendors/${first.id}/reviews`), 404);
    refused(await stranger.call('PUT', `/api/vendors/${first.id}/review`, review()), 404);

    refused(await admin.call('POST', '/api/admin/map/publish', { rev: old }), 409);
    const published = fine(await admin.call<AdminMap>('POST', '/api/admin/map/publish', { rev }));
    assert.ok(!published.changed && published.publishedAt);
    rev = published.rev;

    const a = await stranger.call<Street>('GET', '/api/street');
    assert.deepEqual(fine(a).vendors.map(v => v.id), [first.id], 'only who stands on the published map');
    assert.deepEqual(a.body.map, doc);
    assert.equal(a.body.sample, false);
    assert.ok(!a.raw.includes('SECRET'), 'no contact, no note');
    assert.deepEqual(Object.keys(a.body.vendors[0]!).sort(), ['closes', 'count', 'days', 'dishes', 'id', 'intro', 'kind', 'liked', 'name', 'opens', 'sample', 'score', 'spent', 'spread'].sort());

    // A change stays in the draft until it's published, and can be thrown away.
    const draft = fine(await save(mapOf(stall('S1', second.id)), rev));
    assert.ok(draft.changed);
    assert.deepEqual((await street()).map, doc);
    refused(await admin.call('POST', '/api/admin/map/revert', { rev }), 409);
    const back = fine(await admin.call<AdminMap>('POST', '/api/admin/map/revert', { rev: draft.rev }));
    assert.deepEqual(back.draft, doc);
    assert.equal(back.changed, false);
    rev = back.rev;
});

const ann = new Person();
const bob = new Person();
const reviewAt = () => `/api/vendors/${first.id}/review`;
const listAt = () => `/api/vendors/${first.id}/reviews`;

test('a visitor writes one review, changes it, and nobody learns who they are', async () => {
    const wrong: [string, Record<string, unknown>][] = [
        ['score', { score: 1 }],
        ['score', { score: 11 }],
        ['score', { score: 4.5 }],
        ['score', { score: undefined }],
        ['spent', { spent: -1 }],
        ['spent', { spent: 12.5 }],
        ['spent', { spent: 100_001 }],
        ['dishes', { dishes: 'one' }],
        ['name', { name: '字'.repeat(17) }],
        ['body', { body: '字'.repeat(501) }],
    ];
    for (const [field, more] of wrong) refused(await ann.call('PUT', reviewAt(), review(more)), 400, field);
    refused(await ann.call('PUT', reviewAt(), review({ body: 'x'.repeat(20_000) })), 413);
    refused(await ann.call('PUT', reviewAt(), review(), { origin: 'https://elsewhere.example' }), 403);
    assert.equal(ann.jar.size, 0, 'no cookie until there is a review');

    const a = await ann.call<ReviewResult>('PUT', reviewAt(), review({ score: 10, dishes: ['one', 'one', 'gone'], name: ' 小  明 ', body: ' 好吃 \r\n\r\n\r\n\r\n再来 ' }));
    const mine = fine(a).review!;
    assert.match(a.setCookie[0]!, /^gate_visitor=[\w-]{22}; .*HttpOnly.*SameSite=Strict/);
    assert.deepEqual([mine.score, mine.spent, mine.dishes, mine.name, mine.body, mine.mine, mine.sample], [10, 1200, ['one'], '小 明', '好吃\n\n再来', true, false]);
    assert.deepEqual(a.body.tally, { score: 5, count: 1, spread: [0, 0, 0, 0, 0, 0, 0, 0, 1], spent: 1200, liked: { one: 1 } });

    const b = await ann.call<ReviewResult>('PUT', reviewAt(), review({ score: 7, spent: null, dishes: ['two'] }));
    assert.equal(fine(b).review!.id, mine.id, 'the same review, changed');
    assert.equal(b.setCookie.length, 0);
    assert.ok(b.body.review!.updatedAt >= mine.updatedAt && b.body.review!.createdAt === mine.createdAt);
    assert.deepEqual(b.body.tally, { score: 3.5, count: 1, spread: [0, 0, 0, 0, 0, 1, 0, 0, 0], spent: null, liked: { two: 1 } });

    const c = fine(await bob.call<ReviewResult>('PUT', reviewAt(), review({ score: 10, spent: 1000, dishes: ['one', 'two'] })));
    assert.deepEqual(c.tally, { score: 4.25, count: 2, spread: [0, 0, 0, 0, 0, 1, 0, 0, 1], spent: 1000, liked: { one: 1, two: 2 } });
    const { score, count, spread, spent, liked } = (await street()).vendors[0]!;
    assert.deepEqual({ score, count, spread, spent, liked }, c.tally, 'the street says the same');

    const seen = await stranger.call<ReviewPage>('GET', listAt());
    assert.deepEqual(fine(seen).reviews.map(r => [r.score, r.mine]), [[10, false], [7, false]], 'newest first');
    assert.equal(seen.body.mine, null);
    for (const who of [ann, bob]) assert.ok(!seen.raw.includes(who.jar.get('gate_visitor')!));
    const own = fine(await ann.call<ReviewPage>('GET', listAt()));
    assert.deepEqual([own.mine?.id, own.reviews.map(r => r.mine)], [mine.id, [false, true]]);
});

test('a hidden review is out of sight and out of the count', async () => {
    const all = fine(await admin.call<AdminReviewPage>('GET', '/api/admin/reviews'));
    assert.deepEqual(all.reviews.map(r => [r.vendorName, r.score, r.hidden]), [['甲摊', 10, false], ['甲摊', 7, false]]);
    const id = all.reviews[0]!.id;
    refused(await admin.call('PUT', `/api/admin/reviews/${id}`, { hidden: 'yes' }), 400, 'hidden');
    refused(await admin.call('PUT', '/api/admin/reviews/999999', { hidden: true }), 404);
    assert.deepEqual(fine(await admin.call('PUT', `/api/admin/reviews/${id}`, { hidden: true })), { id, hidden: true });

    assert.deepEqual(fine(await stranger.call<ReviewPage>('GET', listAt())).reviews.map(r => r.score), [7]);
    const one = (await street()).vendors[0]!;
    assert.deepEqual([one.count, one.score, one.spent, one.liked], [1, 3.5, null, { two: 1 }]);
    assert.equal(fine(await admin.call<AdminVendor[]>('GET', '/api/admin/vendors'))[0]!.count, 1);
    assert.equal(fine(await bob.call<ReviewPage>('GET', listAt())).mine?.id, id, 'the one who wrote it still has it');
    const again = fine(await bob.call<ReviewResult>('PUT', reviewAt(), review({ score: 8 })));
    assert.equal(again.tally.count, 1, 'changing it does not bring it back');
    fine(await admin.call('PUT', `/api/admin/reviews/${id}`, { hidden: false }));
    assert.equal((await street()).vendors[0]!.count, 2);
});

test('they can delete it, and only their own', async () => {
    assert.equal(fine(await stranger.call<ReviewResult>('DELETE', reviewAt())).tally.count, 2);
    const a = fine(await bob.call<ReviewResult>('DELETE', reviewAt()));
    assert.deepEqual([a.review, a.tally.count, a.tally.score], [null, 1, 3.5]);
    assert.equal(fine(await bob.call<ReviewResult>('DELETE', reviewAt())).tally.count, 1, 'twice does no harm');
    assert.equal(fine(await bob.call<ReviewPage>('GET', listAt())).mine, null);
});

test('a deleted vendor leaves both maps, with their reviews', async () => {
    refused(await admin.call('POST', '/api/admin/sample'), 409);
    assert.deepEqual(fine(await admin.call('DELETE', `/api/admin/vendors/${first.id}`)), { deleted: first.id });
    const m = fine(await admin.call<AdminMap>('GET', '/api/admin/map'));
    assert.ok(stallsOf(m.draft).every(s => s.vendor === null) && !m.changed && m.rev > rev, 'the editor’s next save finds out');
    const s = await street();
    assert.deepEqual([s.vendors, stallsOf(s.map).map(x => x.vendor)], [[], [null, null]]);
    assert.equal(fine(await admin.call<AdminReviewPage>('GET', '/api/admin/reviews')).reviews.length, 0);
    refused(await ann.call('GET', listAt()), 404);
    const next = fine(await admin.call<AdminVendor[]>('POST', '/api/admin/vendors', { vendors: [vendor()] }), 201)[0]!;
    assert.ok(next.id > second.id, 'their id is not given to anyone else');
    fine(await admin.call('DELETE', `/api/admin/vendors/${next.id}`));
    rev = m.rev;
});

test('the page has a title of its own', async () => {
    refused(await admin.call('PUT', '/api/admin/settings', { title: ' ' }), 400, 'title');
    refused(await admin.call('PUT', '/api/admin/settings', { title: '字'.repeat(21) }), 400, 'title');
    assert.equal(fine(await admin.call<AdminSettings>('PUT', '/api/admin/settings', { title: ' 测试标题 ' })).title, '测试标题');
    assert.equal((await street()).title, '测试标题');
    fine(await admin.call('PUT', '/api/admin/settings', { title: '小吃摊' }));
});

const made = sampleStreet();
async function emptyMap(): Promise<void> {
    const { rev: at } = fine(await admin.call<AdminMap>('GET', '/api/admin/map'));
    const m = fine(await admin.call<AdminMap>('PUT', '/api/admin/map', { draft: EMPTY_MAP, rev: at }));
    fine(await admin.call('POST', '/api/admin/map/publish', { rev: m.rev }));
}
const addSample = async () => fine(await admin.call<AdminSettings>('POST', '/api/admin/sample'), 201);

test('the made-up street goes in whole, published and marked', async () => {
    await emptyMap();
    assert.deepEqual(await addSample(), { title: '小吃摊', sampleVendors: 46, sampleReviews: made.reviews.length });
    refused(await admin.call('POST', '/api/admin/sample'), 409);
    const s = await street();
    assert.ok(s.sample && s.publishedAt && s.vendors.length === 46 && s.vendors.every(v => v.sample));
    const names = new Map(s.vendors.map(v => [v.id, v.name]));
    const at = (doc: MapDoc, name: (id: number) => string | undefined) => stallsOf(doc).map(x => [x.code, x.vendor === null ? null : name(x.vendor)]);
    assert.deepEqual(at(s.map, id => names.get(id)), at(made.map, id => made.vendors[id - 1]!.name), 'everyone at their own stall');
    for (const v of s.vendors) assert.equal(v.count, made.reviews.filter(r => made.vendors[r.vendor - 1]!.name === v.name).length, v.name);
    assert.equal(fine(await admin.call<AdminMap>('GET', '/api/admin/map')).changed, false);

    // Twenty at a time, to the end, none twice, newest first.
    const most = s.vendors.reduce((a, b) => (b.count > a.count ? b : a));
    const seen: ReviewPage['reviews'] = [];
    for (let cursor: number | null = 0, pages = 0; cursor !== null && pages < 5; pages++) {
        const page: ReviewPage = fine(await stranger.call<ReviewPage>('GET', `/api/vendors/${most.id}/reviews${cursor ? `?before=${cursor}` : ''}`));
        assert.ok(page.reviews.length === 20 || page.next === null);
        seen.push(...page.reviews);
        cursor = page.next;
    }
    assert.ok(most.count > 20 && seen.length === most.count && new Set(seen.map(r => r.id)).size === most.count);
    assert.deepEqual(seen.map(r => r.createdAt), seen.map(r => r.createdAt).sort((a, b) => b - a));
    assert.ok(seen.every(r => r.sample && !r.body && !r.name && r.createdAt <= Date.now()));
    const page = fine(await admin.call<AdminReviewPage>('GET', '/api/admin/reviews'));
    assert.ok(page.reviews.length === 20 && page.next && page.reviews.every(r => r.sample && r.vendorName));
});

test('taking the made-up things out leaves what is real', async () => {
    // The map as it was put in, though someone changed places on it: it goes.
    let m = fine(await admin.call<AdminMap>('GET', '/api/admin/map'));
    const [a, b] = stallsOf(m.draft).filter(s => s.vendor !== null) as [Stall, Stall];
    const swapped = mapOf(...m.draft.items.map(i => (i.id === a.id ? { ...a, vendor: b.vendor } : i.id === b.id ? { ...b, vendor: a.vendor } : i)));
    fine(await admin.call('PUT', '/api/admin/map', { draft: swapped, rev: m.rev }));
    assert.deepEqual(fine(await admin.call('DELETE', '/api/admin/sample')), { title: '小吃摊', sampleVendors: 0, sampleReviews: 0 });
    m = fine(await admin.call<AdminMap>('GET', '/api/admin/map'));
    assert.deepEqual([m.draft, m.publishedAt, m.changed], [EMPTY_MAP, null, false]);
    assert.deepEqual((await street()).map, EMPTY_MAP);
    assert.equal(fine(await admin.call<AdminVendor[]>('GET', '/api/admin/vendors')).length, 1, 'the real vendor is still there');

    // Someone real stands on it now: the map stays, and so do they.
    await addSample();
    m = fine(await admin.call<AdminMap>('GET', '/api/admin/map'));
    const empty = stallsOf(m.draft).find(s => s.vendor === null)!;
    const real = mapOf(...m.draft.items.map(i => (i.id === empty.id ? { ...empty, vendor: second.id } : i)));
    m = fine(await admin.call<AdminMap>('PUT', '/api/admin/map', { draft: real, rev: m.rev }));
    fine(await admin.call('POST', '/api/admin/map/publish', { rev: m.rev }));
    fine(await admin.call('DELETE', '/api/admin/sample'));
    const s = await street();
    assert.deepEqual([s.sample, s.vendors.map(v => v.id), stallsOf(s.map).length], [false, [second.id], 56]);
    assert.deepEqual(stallsOf(s.map).flatMap(x => x.vendor ?? []), [second.id]);
    fine(await admin.call('DELETE', `/api/admin/vendors/${second.id}`));
    await emptyMap();
    await addSample();
});

test('other addresses say so', async () => {
    refused(await stranger.call('GET', '/api/nothing-here'), 404);
    refused(await stranger.call('GET', '/api/vendors/abc/reviews'), 404);
    refused(await stranger.call('POST', '/api/street'), 404);
    refused(await admin.call('GET', '/api/admin/nothing-here'), 404);
});

test('ten reviews a minute from one address, then a pause', async () => {
    const { id } = (await street()).vendors[0]!;
    let last: Answer<ReviewResult> | undefined;
    for (let i = 0; i < 25 && last?.status !== 429; i++) last = await ann.call<ReviewResult>('PUT', `/api/vendors/${id}/review`, review());
    refused(last!, 429);
    fine(await ann.call('DELETE', `/api/vendors/${id}/review`));
});

test('signing out, and five tries at the password a minute', async () => {
    const out = await admin.call<Session>('DELETE', '/api/admin/session');
    assert.equal(fine(out).signedIn, false);
    assert.match(out.setCookie[0]!, /Max-Age=0/);
    refused(await admin.call('GET', '/api/admin/map'), 401);
    const tries = await Promise.all(Array.from({ length: 12 }, () => new Person().call('POST', '/api/admin/session', { password: 'not it' })));
    assert.ok(tries.some(t => t.status === 429), 'sent all at once, most are turned away');
    assert.ok(tries.every(t => t.status === 401 || t.status === 429));
    refused(tries.find(t => t.status === 429)!, 429, 'password');
});
