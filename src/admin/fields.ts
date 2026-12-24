// A vendor as it's typed: reading the form and the pasted table, and keeping
// what isn't saved yet while the tabs change.
import type { AdminVendor, VendorInput } from '../shared/api.ts';
import { KINDS, type KindId } from '../shared/kinds.ts';
import { uid } from '../shared/map.ts';
import { clock, DAY, readClock, type Hours } from '../shared/time.ts';

export const LIMITS = { name: 20, intro: 200, contact: 60, note: 500, dish: 20, dishes: 30 } as const;
const EVERY_DAY = 127;

export interface DishRow {
    id: string;
    name: string;
    price: string;
    /** Taken out, and still folding away on the page. */
    gone?: true;
}
export interface Fields {
    name: string;
    kind: KindId | null;
    opens: string;
    closes: string;
    days: number;
    dishes: DishRow[];
    intro: string;
    contact: string;
    note: string;
}
export type Wrong = Partial<Record<Exclude<keyof Fields, 'dishes'>, string>> & { dishes?: { id: string; at: 'name' | 'price'; words: string } };

// ── reading ──────────────────────────────────────────────────────────────

/** Full-width digits and marks made plain, as a Chinese keyboard types them. */
const plain = (s: string): string => s.normalize('NFKC').replace(/。/g, '.').trim();
/** A time of day as typed, in minutes; a spreadsheet's 17:00:00 too. Null when it can't be read. */
export function readTime(s: string): number | null {
    const m = readClock(plain(s).replace(/^(\d{1,2}:\d{2}):\d{2}$/, '$1'));
    return m === null ? null : m % DAY;
}
/** Both times, closing after midnight when it comes at or before opening. */
export function readHours(opens: string, closes: string): Pick<Hours, 'opens' | 'closes'> | null {
    const a = readTime(opens);
    const b = readTime(closes);
    return a === null || b === null ? null : { opens: a, closes: b > a ? b : b + DAY };
}
/** 12, 12.5 or 12元 in fen; null for nothing, undefined for something else. */
export function readPrice(s: string): number | null | undefined {
    const t = plain(s).replace(/^¥\s*/, '').replace(/\s*[元块]$/, '');
    if (!t) return null;
    return /^\d{1,4}(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : undefined;
}

export const newDish = (): DishRow => ({ id: uid(), name: '', price: '' });
export const blank = (): Fields => ({ name: '', kind: null, opens: '', closes: '', days: EVERY_DAY, dishes: [newDish()], intro: '', contact: '', note: '' });
export const fieldsOf = (v: AdminVendor): Fields => ({
    name: v.name,
    kind: v.kind,
    opens: clock(v.opens),
    closes: clock(v.closes),
    days: v.days,
    dishes: v.dishes.map(d => ({ id: d.id, name: d.name, price: d.price === null ? '' : String(d.price / 100) })),
    intro: v.intro,
    contact: v.contact,
    note: v.note,
});
const filled = (d: DishRow): boolean => !d.gone && Boolean(d.name.trim() || d.price.trim());
/** Whether two forms would save the same thing; dishes left blank don't count. */
export const same = (a: Fields, b: Fields): boolean => {
    const key = (f: Fields) => JSON.stringify([f.name.trim(), f.kind, f.opens, f.closes, f.days, f.dishes.filter(filled).map(d => [d.id, d.name.trim(), d.price.trim()]), f.intro.trim(), f.contact.trim(), f.note.trim()]);
    return key(a) === key(b);
};

export const NO_TIME = '请写成“17:00”或“5点半”。';
/** The form as the Worker takes it, or what's wrong with it, field by field. */
export function read(f: Fields): VendorInput | { wrong: Wrong } {
    const wrong: Wrong = {};
    if (!f.name.trim()) wrong.name = '请填写名称。';
    if (!f.kind) wrong.kind = '请选择种类。';
    if (readTime(f.opens) === null) wrong.opens = f.opens.trim() ? NO_TIME : '请填写开始营业的时间。';
    if (readTime(f.closes) === null) wrong.closes = f.closes.trim() ? NO_TIME : '请填写收摊的时间。';
    const dishes = f.dishes.filter(filled);
    for (const d of dishes) {
        if (wrong.dishes) break;
        if (!d.name.trim()) wrong.dishes = { id: d.id, at: 'name', words: '请填写菜品名称。' };
        else if (readPrice(d.price) === undefined) wrong.dishes = { id: d.id, at: 'price', words: '价格请填数字，例如 12 或 12.5。' };
    }
    const hours = readHours(f.opens, f.closes);
    if (Object.keys(wrong).length || !hours || !f.kind) return { wrong };
    return {
        name: f.name.trim(),
        kind: f.kind,
        ...hours,
        days: f.days,
        dishes: dishes.map(d => ({ id: d.id, name: d.name.trim(), price: readPrice(d.price) ?? null })),
        intro: f.intro.trim(),
        contact: f.contact.trim(),
        note: f.note.trim(),
    };
}

// ── a pasted table ───────────────────────────────────────────────────────

/** One line of it, as pasted: the vendor it says, or why it can't be read. */
export type Line = { n: number; text: string } & ({ vendor: VendorInput; unread: string } | { vendor: null; wrong: string });

const kindNamed = (s: string): KindId | undefined => KINDS.find(k => k.name === s)?.id;
const CUTS = [/\t/, /[,，;；]/, /[\s,，;；]+/];

function readLine(text: string): { vendor: VendorInput; unread: string } | { vendor: null; wrong: string } {
    const no = (wrong: string) => ({ vendor: null, wrong });
    const rows = CUTS.map(cut => text.trim().split(cut).map(c => c.trim().replace(/^"(.*)"$/, '$1').trim()));
    const cells = rows.find(r => r.some((c, i) => i > 0 && kindNamed(c)));
    if (!cells) {
        const [first, second] = (rows.find(r => r.length > 1) ?? rows[0]!).filter(Boolean);
        if (first && kindNamed(first)) return no('缺少名称。');
        if (!second) return no('缺少种类和营业时间。');
        return no(readTime(second) === null ? `没有“${second}”这个种类。` : '缺少种类。');
    }
    const at = cells.findIndex((c, i) => i > 0 && kindNamed(c));
    const name = cells.slice(0, at).filter(Boolean).join(' ');
    if (!name) return no('缺少名称。');
    if (name.length > LIMITS.name) return no(`名称超过 ${LIMITS.name} 个字。`);
    // 17:00 23:00, 17:00-23:00 and 17:00 到 次日 01:00 all say the same kind of thing.
    const [from, to, ...rest] = cells
        .slice(at + 1)
        .join(' ')
        .split(/[\s\-–—−~～至到]+/)
        .map(t => t.replace(/^(次日|第二天|当天)/, ''))
        .filter(Boolean);
    if (!from) return no('缺少营业时间。');
    if (readTime(from) === null) return no(`“${from}”不是时间。`);
    if (!to) return no('缺少收摊时间。');
    if (readTime(to) === null) return no(`“${to}”不是时间。`);
    return {
        vendor: { name, kind: kindNamed(cells[at]!)!, ...readHours(from, to)!, days: EVERY_DAY, intro: '', dishes: [], contact: '', note: '' },
        unread: rest.join(' '),
    };
}
/** Reads what was copied out of a spreadsheet, a vendor to a line. Blank lines and a row of headings are passed over. */
export function readTable(text: string): Line[] {
    const lines = text.split(/\r\n?|\n/).map((t, i) => ({ n: i + 1, text: t })).filter(l => l.text.trim());
    const headed = lines[0] && /名称|名字|种类/.test(lines[0].text) && !readLine(lines[0].text).vendor;
    return (headed ? lines.slice(1) : lines).map(l => ({ ...l, ...readLine(l.text) }));
}

// ── kept until it's saved ────────────────────────────────────────────────

/** Forms with changes, by the vendor's id; `new` is the one being added. */
export const forms = new Map<number | 'new', Fields>();
/** The table being pasted. */
export const table = { text: '' };

export const unsaved = (): boolean => forms.size > 0 || table.text.trim() !== '';
export function forget(): void {
    forms.clear();
    table.text = '';
}
