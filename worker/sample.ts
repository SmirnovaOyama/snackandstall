// Puts the made-up street in, and takes it out again.
import { cleanMap } from '../src/shared/map.ts';
import { sampleStreet } from '../src/shared/sample.ts';
import { DAY } from '../src/shared/time.ts';
import { HttpError } from './http.ts';
import { bare, EMPTY, takeSampleOffMap, type MapRow } from './map.ts';
import { insertVendors, type VendorRow } from './vendors.ts';

const MINUTE = 60_000;
/** The street's midnight that began the day `now` falls on. Its clock is eight hours ahead all year. */
const midnight = (now: number): number => Math.floor((now / MINUTE + 480) / DAY) * DAY * MINUTE - 480 * MINUTE;

/** Only onto an empty map, and published at once. */
export async function addSample(db: D1Database, now: number): Promise<void> {
    const row = (await db.prepare('SELECT * FROM map WHERE id = 1').first<MapRow>())!;
    if (row.draft !== EMPTY) throw new HttpError(409, '地图上已经有内容，示例只能放进空的地图。');
    if (row.published !== null) throw new HttpError(409, '网页上还有发布过的地图，示例只能放进空的地图。');

    const street = sampleStreet();
    const [, added] = await db.batch([
        // Any left from before, when their map was cleared by hand.
        db.prepare('DELETE FROM vendors WHERE sample = 1'),
        insertVendors(db, street.vendors, now, true),
    ]);
    const ids = (added!.results as VendorRow[]).map(v => v.id).sort((a, b) => a - b);
    // The sample numbers its vendors from 1; here they get the ids they were given.
    const doc = cleanMap({ items: street.map.items.map(i => (i.t === 'stall' && i.vendor !== null ? { ...i, vendor: ids[i.vendor - 1] } : i)) });
    const reviews = street.reviews
        .map((r, n) => ({
            vendor: ids[r.vendor - 1],
            visitor: `sample-${n}`,
            score: r.score,
            spent: r.spent,
            dishes: r.dishes,
            at: Math.min(midnight(now) + (r.minute - r.daysAgo * DAY) * MINUTE, now),
        }))
        .sort((a, b) => a.at - b.at);
    const text = JSON.stringify(doc);
    await db.batch([
        db
            .prepare(
                `INSERT INTO reviews (vendor_id, visitor, score, spent, dishes, sample, created_at, updated_at)
                 SELECT r.value ->> 'vendor', r.value ->> 'visitor', r.value ->> 'score', r.value ->> 'spent', r.value -> 'dishes', 1, r.value ->> 'at', r.value ->> 'at'
                 FROM json_each(?) r ORDER BY r.key`,
            )
            .bind(JSON.stringify(reviews)),
        db
            .prepare('UPDATE map SET draft = ?1, published = ?1, sample = ?2, saved_at = ?3, published_at = ?3, rev = rev + 1 WHERE id = 1')
            .bind(text, bare(text), now),
    ]);
}

/** Every made-up vendor with their reviews, off the map too; and the map itself, if it is still the made-up one. */
export async function clearSample(db: D1Database): Promise<void> {
    const [gone] = await db.batch([db.prepare('DELETE FROM vendors WHERE sample = 1 RETURNING id'), db.prepare('DELETE FROM reviews WHERE sample = 1')]);
    await takeSampleOffMap(db, new Set((gone!.results as { id: number }[]).map(v => v.id)));
}
