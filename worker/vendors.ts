import type { AdminVendor, Dish, Vendor, VendorInput } from '../src/shared/api.ts';
import { KIND_IDS, type KindId } from '../src/shared/kinds.ts';
import { uid } from '../src/shared/map.ts';
import { DAY } from '../src/shared/time.ts';
import { HttpError, line, prose, whole } from './http.ts';
import { takeOffMap } from './map.ts';

export interface VendorRow {
    id: number;
    name: string;
    kind: string;
    intro: string;
    dishes: string;
    opens: number;
    closes: number;
    days: number;
    contact: string;
    note: string;
    sample: number;
    updated_at: number;
}

/** What anyone may see of a vendor. */
export const toVendor = (r: VendorRow): Vendor => ({
    id: r.id,
    name: r.name,
    kind: r.kind as KindId,
    intro: r.intro,
    dishes: JSON.parse(r.dishes) as Dish[],
    opens: r.opens,
    closes: r.closes,
    days: r.days,
    sample: Boolean(r.sample),
});
const toAdminVendor = (r: VendorRow & { count: number; score: number | null }): AdminVendor => ({
    ...toVendor(r),
    contact: r.contact,
    note: r.note,
    updatedAt: r.updated_at,
    count: r.count,
    score: r.score,
});

// ── what comes in ────────────────────────────────────────────────────────

const DISHES = 30;
const PRICE = 1_000_000;

function readDishes(v: unknown): Dish[] {
    if (!Array.isArray(v ?? [])) throw new HttpError(400, '菜品无法读取。', 'dishes');
    const taken = new Set<string>();
    const dishes = ((v ?? []) as (Record<string, unknown> | null)[]).flatMap(d => {
        const name = line(d?.name, 'dishes', '菜品的名称', 20);
        const price = d?.price ?? null;
        // The empty row a form ends with.
        if (!name && price === null) return [];
        if (!name) throw new HttpError(400, '有一个菜品没有名称。', 'dishes');
        if (price !== null && !whole(price, 0, PRICE)) throw new HttpError(400, `“${name}”的价格要在 0 到 ${PRICE / 100} 元之间。`, 'dishes');
        const id = typeof d?.id === 'string' && /^[\w-]{1,40}$/.test(d.id) && !taken.has(d.id) ? d.id : uid();
        taken.add(id);
        return [{ id, name, price }];
    });
    if (dishes.length > DISHES) throw new HttpError(400, `菜品最多 ${DISHES} 个。`, 'dishes');
    return dishes;
}

/** A vendor read from a request, checked field by field. */
export function readVendor(b: Record<string, unknown>): VendorInput {
    const name = line(b.name, 'name', '名称', 20);
    if (!name) throw new HttpError(400, '请填写名称。', 'name');
    if (!KIND_IDS.includes(b.kind as KindId)) throw new HttpError(400, '请选择种类。', 'kind');
    if (!whole(b.opens, 0, DAY - 1)) throw new HttpError(400, '请填写开摊时间，从 00:00 到 23:59。', 'opens');
    if (!whole(b.closes, 0, 2 * DAY)) throw new HttpError(400, '请填写收摊时间。', 'closes');
    if (b.closes <= b.opens) throw new HttpError(400, '收摊时间要晚于开摊时间。', 'closes');
    if (b.closes > b.opens + DAY) throw new HttpError(400, '一次出摊不能超过 24 小时。', 'closes');
    if (!whole(b.days, 0, 127)) throw new HttpError(400, '请选择出摊的日子。', 'days');
    return {
        name,
        kind: b.kind as KindId,
        intro: prose(b.intro, 'intro', '介绍', 200),
        dishes: readDishes(b.dishes),
        opens: b.opens,
        closes: b.closes,
        days: b.days,
        contact: line(b.contact, 'contact', '联系方式', 60),
        note: prose(b.note, 'note', '备注', 500),
    };
}
/** Several at once; a refusal says which of them it's about. */
export function readVendors(v: unknown): VendorInput[] {
    if (!Array.isArray(v) || !v.length) throw new HttpError(400, '没有要添加的摊主。', 'vendors');
    if (v.length > 300) throw new HttpError(400, '一次最多添加 300 个摊主。', 'vendors');
    return v.map((one: Record<string, unknown> | null, i) => {
        try {
            return readVendor(one ?? {});
        } catch (e) {
            if (e instanceof HttpError && v.length > 1) throw new HttpError(e.status, `第 ${i + 1} 个摊主：${e.message}`, e.field);
            throw e;
        }
    });
}

// ── reading and writing ──────────────────────────────────────────────────

const WITH_SCORE = `SELECT v.*, COUNT(r.id) AS count, AVG(r.score) / 2.0 AS score
    FROM vendors v LEFT JOIN reviews r ON r.vendor_id = v.id AND r.hidden = 0`;

/** Everyone, in the order they were added. */
export async function listVendors(db: D1Database): Promise<AdminVendor[]> {
    const { results } = await db.prepare(`${WITH_SCORE} GROUP BY v.id ORDER BY v.id`).all<Parameters<typeof toAdminVendor>[0]>();
    return results.map(toAdminVendor);
}

/** One statement for any number of vendors. Their ids go up in the order given. */
export const insertVendors = (db: D1Database, vendors: readonly VendorInput[], now: number, sample = false): D1PreparedStatement =>
    db
        .prepare(
            `INSERT INTO vendors (name, kind, intro, dishes, opens, closes, days, contact, note, sample, created_at, updated_at)
             SELECT v.value ->> 'name', v.value ->> 'kind', v.value ->> 'intro', v.value -> 'dishes', v.value ->> 'opens', v.value ->> 'closes',
                    v.value ->> 'days', v.value ->> 'contact', v.value ->> 'note', ?2, ?3, ?3
             FROM json_each(?1) v ORDER BY v.key
             RETURNING *`,
        )
        .bind(JSON.stringify(vendors), sample ? 1 : 0, now);

/** Answers with the ones added, in the order given. */
export async function addVendors(db: D1Database, vendors: readonly VendorInput[], now: number): Promise<AdminVendor[]> {
    const { results } = await insertVendors(db, vendors, now).all<VendorRow>();
    return results.sort((a, b) => a.id - b.id).map(r => toAdminVendor({ ...r, count: 0, score: null }));
}

export async function saveVendor(db: D1Database, id: number, v: VendorInput, now: number): Promise<AdminVendor> {
    const [, read] = await db.batch([
        db
            .prepare(
                `UPDATE vendors SET name = ?, kind = ?, intro = ?, dishes = ?, opens = ?, closes = ?, days = ?, contact = ?, note = ?, updated_at = ?
                 WHERE id = ?`,
            )
            .bind(v.name, v.kind, v.intro, JSON.stringify(v.dishes), v.opens, v.closes, v.days, v.contact, v.note, now, id),
        db.prepare(`${WITH_SCORE} WHERE v.id = ? GROUP BY v.id`).bind(id),
    ]);
    const row = read!.results[0] as Parameters<typeof toAdminVendor>[0] | undefined;
    if (!row) throw new HttpError(404, '没有找到这个摊主，可能已经删除了。');
    return toAdminVendor(row);
}

/** Their reviews go with them. Once they are gone no save can name them, so taking them off the map can follow. */
export async function deleteVendor(db: D1Database, id: number): Promise<void> {
    const gone = await db.prepare('DELETE FROM vendors WHERE id = ? RETURNING id').bind(id).first();
    if (!gone) throw new HttpError(404, '没有找到这个摊主，可能已经删除了。');
    await takeOffMap(db, new Set([id]));
}
