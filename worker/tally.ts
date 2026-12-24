// What the reviews add up to: two queries, whether for one vendor or for all of them.
import type { Tally } from '../src/shared/api.ts';

interface ScoreRow {
    vendor_id: number;
    score: number;
    n: number;
    /** How many said what they spent, and the sum of it. */
    paid: number;
    spent: number | null;
}
interface LikedRow {
    vendor_id: number;
    dish: string;
    n: number;
}

/** The two statements to put in a batch; hand their results to `tallies`. */
export function tallyQueries(db: D1Database, vendor?: number): [D1PreparedStatement, D1PreparedStatement] {
    const only = vendor === undefined ? '' : ' AND r.vendor_id = ?';
    const bound = (s: D1PreparedStatement) => (vendor === undefined ? s : s.bind(vendor));
    return [
        bound(
            db.prepare(
                `SELECT r.vendor_id, r.score, COUNT(*) AS n, COUNT(r.spent) AS paid, SUM(r.spent) AS spent
                 FROM reviews r WHERE r.hidden = 0${only} GROUP BY r.vendor_id, r.score`,
            ),
        ),
        bound(
            db.prepare(
                `SELECT r.vendor_id, d.value AS dish, COUNT(*) AS n
                 FROM reviews r, json_each(r.dishes) d WHERE r.hidden = 0${only} GROUP BY r.vendor_id, d.value`,
            ),
        ),
    ];
}

const none = (): Tally => ({ score: null, count: 0, spread: Array<number>(9).fill(0), spent: null, liked: {} });

/** Reads a vendor's tally out of the two results; one without reviews gets an empty one. */
export function tallies(scores: D1Result, liked: D1Result): (vendor: number) => Tally {
    const all = new Map<number, { tally: Tally; sum: number; paid: number; spent: number }>();
    for (const r of scores.results as ScoreRow[]) {
        const t = all.get(r.vendor_id) ?? { tally: none(), sum: 0, paid: 0, spent: 0 };
        all.set(r.vendor_id, t);
        t.tally.spread[r.score - 2] = r.n;
        t.tally.count += r.n;
        t.sum += r.score * r.n;
        t.paid += r.paid;
        t.spent += r.spent ?? 0;
    }
    for (const t of all.values()) {
        t.tally.score = t.sum / t.tally.count / 2;
        t.tally.spent = t.paid ? Math.round(t.spent / t.paid) : null;
    }
    for (const r of liked.results as LikedRow[]) {
        const t = all.get(r.vendor_id);
        if (t) t.tally.liked[r.dish] = r.n;
    }
    return vendor => all.get(vendor)?.tally ?? none();
}
