// What the public page opens with, and the settings behind it.
import type { AdminSettings, Street } from '../src/shared/api.ts';
import { EMPTY_MAP, stallByVendor, type MapDoc } from '../src/shared/map.ts';
import { HttpError, line } from './http.ts';
import { bare, type MapRow } from './map.ts';
import { tallies, tallyQueries } from './tally.ts';
import { toVendor, type VendorRow } from './vendors.ts';

const TITLE = '小吃摊';

/** The published map and the vendors who stand on it, with what their reviews add up to: one batch. */
export async function readStreet(db: D1Database): Promise<Street> {
    const [settings, map, vendors, scores, liked] = await db.batch([
        db.prepare("SELECT value FROM settings WHERE key = 'title'"),
        db.prepare('SELECT published, published_at, sample FROM map WHERE id = 1'),
        db.prepare('SELECT * FROM vendors ORDER BY id'),
        ...tallyQueries(db),
    ]);
    const { published, published_at, sample } = map!.results[0] as Pick<MapRow, 'published' | 'published_at' | 'sample'>;
    const doc = published === null ? EMPTY_MAP : (JSON.parse(published) as MapDoc);
    const standing = stallByVendor(doc);
    const tallyOf = tallies(scores!, liked!);
    const shown = (vendors!.results as VendorRow[]).filter(v => standing.has(v.id)).map(v => ({ ...toVendor(v), ...tallyOf(v.id) }));
    return {
        title: (settings!.results[0] as { value: string } | undefined)?.value ?? TITLE,
        sample: shown.some(v => v.sample) || (published !== null && sample !== null && bare(published) === sample),
        publishedAt: published_at,
        map: doc,
        vendors: shown,
    };
}

export async function readSettings(db: D1Database): Promise<AdminSettings> {
    const row = await db
        .prepare(
            `SELECT (SELECT value FROM settings WHERE key = 'title') AS title,
                    (SELECT COUNT(*) FROM vendors WHERE sample = 1) AS vendors,
                    (SELECT COUNT(*) FROM reviews WHERE sample = 1) AS reviews`,
        )
        .first<{ title: string | null; vendors: number; reviews: number }>();
    return { title: row!.title ?? TITLE, sampleVendors: row!.vendors, sampleReviews: row!.reviews };
}

export async function saveSettings(db: D1Database, b: Record<string, unknown>): Promise<AdminSettings> {
    const title = line(b.title, 'title', '标题', 20);
    if (!title) throw new HttpError(400, '请填写标题。', 'title');
    await db.prepare("INSERT INTO settings (key, value) VALUES ('title', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value").bind(title).run();
    return readSettings(db);
}
