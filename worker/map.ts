// The map: one row holding the draft the admin draws on and the copy readers see.
// Both are kept as cleanMap wrote them, so two maps are the same when their text is.
import type { AdminMap } from '../src/shared/api.ts';
import { cleanMap, EMPTY_MAP, MapError, stallsOf, type MapDoc } from '../src/shared/map.ts';
import { HttpError } from './http.ts';

export interface MapRow {
    draft: string;
    rev: number;
    saved_at: number | null;
    published: string | null;
    published_at: number | null;
    sample: string | null;
}
export const EMPTY = JSON.stringify(EMPTY_MAP);

const toAdminMap = (r: MapRow): AdminMap => ({
    draft: JSON.parse(r.draft) as MapDoc,
    rev: r.rev,
    savedAt: r.saved_at,
    publishedAt: r.published_at,
    changed: r.draft !== (r.published ?? EMPTY),
});

const readRow = async (db: D1Database): Promise<MapRow> => (await db.prepare('SELECT * FROM map WHERE id = 1').first<MapRow>())!;
export const readMap = async (db: D1Database): Promise<AdminMap> => toAdminMap(await readRow(db));

const conflict = () => new HttpError(409, '地图已经在别处改过，请载入最新的地图。');

/** Saves the draft, if nobody has changed the map since `rev` was read and everyone on it still exists. */
export async function saveMap(db: D1Database, draft: unknown, rev: number, now: number): Promise<AdminMap> {
    let doc: MapDoc;
    try {
        doc = cleanMap(draft);
    } catch (e) {
        if (!(e instanceof MapError)) throw e;
        console.warn('A map was refused:', e.message);
        throw new HttpError(400, '地图里有无法识别的内容，没有保存。', 'draft');
    }
    const text = JSON.stringify(doc);
    const saved = await db
        .prepare(
            `UPDATE map SET draft = ?1, rev = rev + 1, saved_at = ?2
             WHERE id = 1 AND rev = ?3 AND NOT EXISTS (SELECT 1 FROM json_each(?4) v WHERE v.value NOT IN (SELECT id FROM vendors))
             RETURNING *`,
        )
        .bind(text, now, rev, JSON.stringify(stallsOf(doc).flatMap(s => s.vendor ?? [])))
        .first<MapRow>();
    if (saved) return toAdminMap(saved);
    const row = await readRow(db);
    if (row.rev === rev) throw new HttpError(409, '地图上有已经删除的摊主，请载入最新的地图。');
    // The same map sent again, because the answer to the first time was lost on the way.
    if (row.rev === rev + 1 && row.draft === text) return toAdminMap(row);
    throw conflict();
}

/** Readers see the draft from now on. An empty map takes the street down again. */
export async function publishMap(db: D1Database, rev: number, now: number): Promise<AdminMap> {
    const row = await db
        .prepare(
            `UPDATE map SET published = NULLIF(draft, ?1), published_at = CASE WHEN draft = ?1 THEN NULL ELSE ?2 END, rev = rev + 1
             WHERE id = 1 AND rev = ?3 RETURNING *`,
        )
        .bind(EMPTY, now, rev)
        .first<MapRow>();
    if (!row) throw conflict();
    return toAdminMap(row);
}

/** The draft becomes what readers see. */
export async function revertMap(db: D1Database, rev: number, now: number): Promise<AdminMap> {
    const row = await db
        .prepare('UPDATE map SET draft = published, rev = rev + 1, saved_at = ? WHERE id = 1 AND rev = ? AND published IS NOT NULL RETURNING *')
        .bind(now, rev)
        .first<MapRow>();
    if (row) return toAdminMap(row);
    if ((await readRow(db)).published === null) throw new HttpError(400, '地图还没有发布过，没有可以恢复的版本。');
    throw conflict();
}

// ── who stands on it ─────────────────────────────────────────────────────

/** The map as text, with these vendors' stalls left empty. */
const without = (text: string, gone: ReadonlySet<number>): string => {
    const doc = JSON.parse(text) as MapDoc;
    if (!stallsOf(doc).some(s => s.vendor !== null && gone.has(s.vendor))) return text;
    return JSON.stringify({ ...doc, items: doc.items.map(i => (i.t === 'stall' && i.vendor !== null && gone.has(i.vendor) ? { ...i, vendor: null } : i)) });
};
/** The drawing alone, with nobody on it. */
export const bare = (text: string): string => without(text, new Set(stallsOf(JSON.parse(text) as MapDoc).flatMap(s => s.vendor ?? [])));

/** Changes both copies at once, starting over when someone saved in between. */
async function rewrite(db: D1Database, change: (r: MapRow) => Pick<MapRow, 'draft' | 'published' | 'sample'>): Promise<void> {
    for (let tries = 0; tries < 5; tries++) {
        const row = await readRow(db);
        const to = change(row);
        if (to.draft === row.draft && to.published === row.published && to.sample === row.sample) return;
        const done = await db
            .prepare(
                `UPDATE map SET draft = ?1, published = ?2, published_at = CASE WHEN ?2 IS NULL THEN NULL ELSE published_at END, sample = ?3, rev = rev + 1
                 WHERE id = 1 AND rev = ?4 RETURNING rev`,
            )
            .bind(to.draft, to.published, to.sample, row.rev)
            .first();
        if (done) return;
    }
    throw conflict();
}
/** Empties these vendors' stalls on the draft and on the published map. */
export const takeOffMap = (db: D1Database, gone: ReadonlySet<number>): Promise<void> =>
    rewrite(db, r => ({ draft: without(r.draft, gone), published: r.published && without(r.published, gone), sample: r.sample }));
/** The same for the made-up vendors; a map that is still the made-up one, with nobody else on it, goes too. */
export const takeSampleOffMap = (db: D1Database, gone: ReadonlySet<number>): Promise<void> =>
    rewrite(db, r => {
        const draft = without(r.draft, gone);
        const published = r.published && without(r.published, gone);
        return { draft: draft === r.sample ? EMPTY : draft, published: published === r.sample ? null : published, sample: null };
    });
