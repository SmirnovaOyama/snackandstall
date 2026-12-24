import type { AdminReview, AdminReviewPage, Dish, Review, ReviewInput, ReviewPage, ReviewResult } from '../src/shared/api.ts';
import { HttpError, line, prose, whole } from './http.ts';
import { tallies, tallyQueries } from './tally.ts';

interface ReviewRow {
    id: number;
    vendor_id: number;
    visitor: string;
    score: number;
    spent: number | null;
    dishes: string;
    name: string;
    body: string;
    hidden: number;
    sample: number;
    created_at: number;
    updated_at: number;
}
const PAGE = 20;
const SPENT = 100_000;

const toReview = ({ visitor, ...r }: ReviewRow, reader: string | null): Review => ({
    id: r.id,
    vendorId: r.vendor_id,
    score: r.score,
    spent: r.spent,
    dishes: JSON.parse(r.dishes) as string[],
    name: r.name,
    body: r.body,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    mine: visitor === reader,
    sample: Boolean(r.sample),
});
/** One row more than a page is read, to tell whether another page follows. */
const paged = <R extends ReviewRow>(rows: R[]): { rows: R[]; next: number | null } => ({
    rows: rows.slice(0, PAGE),
    next: rows.length > PAGE ? rows[PAGE - 1]!.id : null,
});

/** A review read from a request, checked field by field. */
export function readReview(b: Record<string, unknown>): ReviewInput {
    if (!whole(b.score, 2, 10)) throw new HttpError(400, '请先打分。', 'score');
    const spent = b.spent ?? null;
    if (spent !== null && !whole(spent, 0, SPENT)) throw new HttpError(400, `花费要在 0 到 ${SPENT / 100} 元之间。`, 'spent');
    const dishes = b.dishes ?? [];
    if (!Array.isArray(dishes) || dishes.length > 100) throw new HttpError(400, '推荐的菜品无法读取。', 'dishes');
    return {
        score: b.score,
        spent,
        dishes: [...new Set(dishes.filter(d => typeof d === 'string'))],
        name: line(b.name, 'name', '名字', 16),
        body: prose(b.body, 'body', '评价', 500),
    };
}

/** A vendor readers can see, or a refusal: nothing is said about the ones not on the published map. */
async function onStreet(db: D1Database, vendor: number): Promise<{ dishes: Dish[] }> {
    const row = await db
        .prepare(
            `SELECT dishes FROM vendors WHERE id = ?1 AND EXISTS
             (SELECT 1 FROM map, json_each(map.published, '$.items') i WHERE i.value ->> 'vendor' = ?1)`,
        )
        .bind(vendor)
        .first<{ dishes: string }>();
    if (!row) throw new HttpError(404, '没有找到这个摊位，可能已经不在地图上了。');
    return { dishes: JSON.parse(row.dishes) as Dish[] };
}

/** Newest first. The reader's own review comes with the first page, wherever it stands, even one the admin has hidden. */
export async function reviewPage(db: D1Database, vendor: number, before: number | null, reader: string | null): Promise<ReviewPage> {
    await onStreet(db, vendor);
    const [list, own] = await db.batch([
        db
            .prepare('SELECT * FROM reviews WHERE vendor_id = ? AND hidden = 0 AND id < ? ORDER BY id DESC LIMIT ?')
            .bind(vendor, before ?? Number.MAX_SAFE_INTEGER, PAGE + 1),
        db.prepare('SELECT * FROM reviews WHERE vendor_id = ? AND visitor = ?').bind(vendor, before === null ? (reader ?? '') : ''),
    ]);
    const { rows, next } = paged(list!.results as ReviewRow[]);
    const mine = own!.results[0] as ReviewRow | undefined;
    return { reviews: rows.map(r => toReview(r, reader)), mine: mine ? toReview(mine, reader) : null, next };
}

/** Writes this visitor's review, or changes the one they wrote; a hidden one stays hidden. */
export async function saveReview(db: D1Database, vendor: number, visitor: string, r: ReviewInput, now: number): Promise<ReviewResult> {
    const known = new Set((await onStreet(db, vendor)).dishes.map(d => d.id));
    const [saved, scores, liked] = await db.batch([
        db
            .prepare(
                `INSERT INTO reviews (vendor_id, visitor, score, spent, dishes, name, body, created_at, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8)
                 ON CONFLICT (vendor_id, visitor) DO UPDATE SET score = excluded.score, spent = excluded.spent, dishes = excluded.dishes,
                 name = excluded.name, body = excluded.body, updated_at = excluded.updated_at
                 RETURNING *`,
            )
            .bind(vendor, visitor, r.score, r.spent, JSON.stringify(r.dishes.filter(d => known.has(d))), r.name, r.body, now),
        ...tallyQueries(db, vendor),
    ]);
    return { review: toReview(saved!.results[0] as ReviewRow, visitor), tally: tallies(scores!, liked!)(vendor) };
}

export async function deleteReview(db: D1Database, vendor: number, visitor: string | null): Promise<ReviewResult> {
    await onStreet(db, vendor);
    const [, scores, liked] = await db.batch([
        db.prepare('DELETE FROM reviews WHERE vendor_id = ? AND visitor = ?').bind(vendor, visitor ?? ''),
        ...tallyQueries(db, vendor),
    ]);
    return { review: null, tally: tallies(scores!, liked!)(vendor) };
}

// ── for the admin ────────────────────────────────────────────────────────

export async function allReviews(db: D1Database, before: number | null): Promise<AdminReviewPage> {
    const { results } = await db
        .prepare(
            `SELECT r.*, v.name AS vendor_name FROM reviews r JOIN vendors v ON v.id = r.vendor_id
             WHERE r.id < ? ORDER BY r.id DESC LIMIT ?`,
        )
        .bind(before ?? Number.MAX_SAFE_INTEGER, PAGE + 1)
        .all<ReviewRow & { vendor_name: string }>();
    const { rows, next } = paged(results);
    return {
        reviews: rows.map((r): AdminReview => {
            const { mine: _, ...review } = toReview(r, null);
            return { ...review, vendorName: r.vendor_name, hidden: Boolean(r.hidden) };
        }),
        next,
    };
}

export async function hideReview(db: D1Database, id: number, hidden: unknown): Promise<{ id: number; hidden: boolean }> {
    if (typeof hidden !== 'boolean') throw new HttpError(400, '请说明是隐藏还是恢复。', 'hidden');
    const row = await db.prepare('UPDATE reviews SET hidden = ? WHERE id = ? RETURNING id').bind(hidden ? 1 : 0, id).first();
    if (!row) throw new HttpError(404, '没有找到这条评价，可能已经删除了。');
    return { id, hidden };
}
