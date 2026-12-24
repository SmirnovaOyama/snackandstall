// A made-up street, to see the page before there are real stalls: the ground
// across the road from a school gate, 56 pitches on it, 46 of them taken by
// vendors who are only called what they sell. It comes out the same every time.
//
// The gate is at (0, 0); the campus lies south of it, the road and the stalls north.
import type { Dish } from './api.ts';
import type { KindId } from './kinds.ts';
import { cleanMap, codeOf, layRow, MARK_NAMES, type Area, type AreaKind, type Box, type Item, type MapDoc, type MarkKind } from './map.ts';
import type { Hours } from './time.ts';

export interface SampleVendor extends Hours {
    name: string;
    kind: KindId;
    intro: string;
    dishes: Dish[];
    contact: string;
    note: string;
}
/** Score, spending and dishes only: nobody's words are made up. */
export interface SampleReview {
    /** Which vendor, counted from 1, as on the map. */
    vendor: number;
    /** In halves, 2 to 10. */
    score: number;
    spent: number | null;
    dishes: string[];
    /** When it was written: so many days ago, at this minute of the street's day. */
    daysAgo: number;
    minute: number;
}
export interface SampleStreet {
    map: MapDoc;
    vendors: SampleVendor[];
    reviews: SampleReview[];
}

// ── who sells what ───────────────────────────────────────────────────────

const t = (h: number, m = 0): number => h * 60 + m;
const DAILY = 127;
const WEEKDAYS = 31;
const WEEKEND = 96;
const NOT_MONDAY = 126;

/** Name, kind, hours, days, what most people spend in yuan, then dishes with their prices in yuan. */
type Entry = [name: string, kind: KindId, opens: number, closes: number, days: number, spend: number, dishes: Record<string, number>];
const VENDORS: Entry[] = [
    ['羊肉串', 'grill', t(17), t(25), DAILY, 32, { 羊肉串: 4, 烤羊排: 28, 烤羊腰: 10, 烤馕: 6 }],
    ['烤面筋', 'grill', t(16), t(23), DAILY, 9, { 烤面筋: 3, 烤肠: 3, 烤豆皮: 3 }],
    ['烤生蚝', 'grill', t(18), t(25, 30), NOT_MONDAY, 38, { 蒜蓉生蚝: 6, 蒜蓉扇贝: 7, 粉丝娃娃菜: 12 }],
    ['铁板鱿鱼', 'grill', t(16, 30), t(24), DAILY, 17, { 铁板鱿鱼: 10, 鱿鱼须: 8, 铁板豆腐: 8 }],
    ['烤鸡翅', 'grill', t(17), t(24, 30), DAILY, 20, { 蜜汁鸡翅: 8, 香辣鸡翅: 8, 烤鸡爪: 6 }],

    ['臭豆腐', 'fried', t(15), t(23, 30), DAILY, 11, { 臭豆腐: 10, 大份臭豆腐: 15 }],
    ['炸鸡排', 'fried', t(11), t(22, 30), DAILY, 16, { 原味鸡排: 13, 香辣鸡排: 13, 鸡米花: 10, 薯条: 8 }],
    ['炸串', 'fried', t(17), t(24, 30), DAILY, 18, { 炸里脊: 4, 炸年糕: 3, 炸藕片: 2, 炸香肠: 3, 炸豆腐: 2 }],
    ['炸鲜奶', 'fried', t(16), t(22, 30), NOT_MONDAY, 11, { 炸鲜奶: 10, 炸香蕉: 8 }],
    ['狼牙土豆', 'fried', t(11), t(22), DAILY, 9, { 狼牙土豆: 8, 锅巴土豆: 10 }],

    ['煎饼果子', 'wrap', t(6, 30), t(10, 30), DAILY, 10, { 煎饼果子: 8, 加鸡蛋: 2, 加里脊: 4 }],
    ['鸡蛋灌饼', 'wrap', t(6, 30), t(10, 30), DAILY, 8, { 鸡蛋灌饼: 7, 烤肠灌饼: 9, 里脊灌饼: 10 }],
    ['手抓饼', 'wrap', t(7), t(21), DAILY, 9, { 原味手抓饼: 6, 鸡蛋手抓饼: 8, 培根手抓饼: 10 }],
    ['肉夹馍', 'wrap', t(10, 30), t(20, 30), DAILY, 13, { 腊汁肉夹馍: 10, 青椒肉夹馍: 11, 小米粥: 3 }],
    ['烤冷面', 'wrap', t(10, 30), t(23), DAILY, 10, { 鸡蛋烤冷面: 8, 烤肠烤冷面: 10, 里脊烤冷面: 12 }],
    ['锅盔', 'wrap', t(10), t(20), WEEKDAYS, 9, { 鲜肉锅盔: 9, 梅干菜锅盔: 8, 红糖锅盔: 7 }],

    ['炒粉', 'noodle', t(17), t(25), DAILY, 13, { 鸡蛋炒粉: 10, 牛肉炒粉: 15, 炒面: 10 }],
    ['螺蛳粉', 'noodle', t(10, 30), t(22, 30), DAILY, 17, { 螺蛳粉: 13, 炸蛋: 3, 卤鸭脚: 5 }],
    ['酸辣粉', 'noodle', t(10, 30), t(21, 30), DAILY, 12, { 酸辣粉: 10, 肥肠粉: 15 }],
    ['热干面', 'noodle', t(6, 30), t(13, 30), DAILY, 9, { 热干面: 7, 牛肉热干面: 14, 豆皮: 8 }],
    ['凉皮', 'noodle', t(10, 30), t(20), DAILY, 10, { 凉皮: 9, 擀面皮: 10, 麻酱凉皮: 10 }],

    ['蛋炒饭', 'rice', t(10, 30), t(22), DAILY, 13, { 蛋炒饭: 10, 扬州炒饭: 14, 牛肉炒饭: 16 }],
    ['煲仔饭', 'rice', t(10, 30), t(21), DAILY, 20, { 腊味煲仔饭: 20, 滑鸡煲仔饭: 18, 排骨煲仔饭: 20 }],
    ['卤肉饭', 'rice', t(10, 30), t(20), WEEKDAYS, 17, { 卤肉饭: 15, 鸡腿饭: 17, 卤蛋: 2 }],
    ['饭团', 'rice', t(6, 30), t(10, 30), DAILY, 9, { 肉松饭团: 8, 咸蛋黄饭团: 9, 紫米饭团: 8 }],

    ['关东煮', 'boil', t(15), t(23, 30), DAILY, 14, { 鱼丸: 2, 白萝卜: 1.5, 海带结: 1.5, 魔芋丝: 2, 竹轮: 2.5 }],
    ['麻辣烫', 'boil', t(16, 30), t(24, 30), DAILY, 21, { 荤菜串: 2, 素菜串: 1, 宽粉: 4, 方便面: 3 }],
    ['小笼包', 'boil', t(6, 30), t(10, 30), DAILY, 13, { 鲜肉小笼包: 10, 虾仁小笼包: 16, 紫菜汤: 3 }],
    ['肠粉', 'boil', t(6, 30), t(12), NOT_MONDAY, 10, { 鸡蛋肠粉: 8, 鲜肉肠粉: 10, 虾仁肠粉: 13 }],
    ['煮玉米', 'boil', t(7), t(19), DAILY, 7, { 甜玉米: 5, 糯玉米: 5, 茶叶蛋: 2 }],

    ['柠檬茶', 'drink', t(10, 30), t(23), DAILY, 12, { 手打柠檬茶: 12, 柠檬水: 6, 百香果柠檬茶: 14 }],
    ['奶茶', 'drink', t(10), t(23), DAILY, 12, { 珍珠奶茶: 10, 芋圆奶茶: 13, 红豆奶茶: 12 }],
    ['豆浆', 'drink', t(6, 30), t(10, 30), DAILY, 6, { 豆浆: 3, 黑豆浆: 4, 油条: 3 }],
    ['酸梅汤', 'drink', t(11), t(22), DAILY, 6, { 酸梅汤: 6, 绿豆汤: 5, 银耳汤: 7 }],
    ['鲜榨果汁', 'drink', t(10, 30), t(22, 30), DAILY, 14, { 西瓜汁: 12, 橙汁: 15, 芒果汁: 14 }],

    ['冰粉', 'sweet', t(12), t(23), DAILY, 9, { 红糖冰粉: 8, 水果冰粉: 10, 醪糟冰粉: 10 }],
    ['双皮奶', 'sweet', t(12), t(22), DAILY, 12, { 原味双皮奶: 10, 红豆双皮奶: 12, 姜撞奶: 12 }],
    ['糖葫芦', 'sweet', t(11), t(21, 30), DAILY, 10, { 山楂糖葫芦: 6, 草莓糖葫芦: 12, 葡萄糖葫芦: 10 }],
    ['红豆饼', 'sweet', t(13), t(21), WEEKEND, 9, { 红豆饼: 4, 奶油饼: 4, 芋泥饼: 5 }],

    ['水果捞', 'fruit', t(11), t(22, 30), DAILY, 16, { 酸奶水果捞: 15, 椰奶水果捞: 15 }],
    ['鲜切水果', 'fruit', t(10), t(21, 30), DAILY, 10, { 西瓜: 6, 哈密瓜: 8, 菠萝: 6, 水果拼盒: 12 }],
    ['甘蔗汁', 'fruit', t(11), t(21), NOT_MONDAY, 8, { 甘蔗汁: 8, 甘蔗段: 5 }],

    ['章鱼小丸子', 'other', t(15), t(22, 30), DAILY, 12, { 原味小丸子: 10, 芝士小丸子: 13 }],
    ['烤红薯', 'other', t(15), t(22), DAILY, 9, { 烤红薯: 8, 烤紫薯: 8, 烤梨: 10 }],
    ['糖炒栗子', 'other', t(14), t(21, 30), DAILY, 17, { 糖炒栗子: 15, 炒花生: 8 }],
    ['爆米花', 'other', t(17), t(22, 30), WEEKEND, 9, { 原味爆米花: 8, 焦糖爆米花: 10 }],
];

// ── the ground ───────────────────────────────────────────────────────────

const PITCH = { w: 3, h: 3, gap: 0.5 };
const STEP = PITCH.w + PITCH.gap;
/** Pitches side by side from the first one's centre, `deg` clockwise from east; their fronts are on the right of that way. */
const run = (x: number, y: number, deg: number, count: number): Box[] => {
    const a = (deg * Math.PI) / 180;
    const len = STEP * (count - 1);
    return layRow({ x, y }, { x: x + Math.cos(a) * len, y: y + Math.sin(a) * len }, PITCH);
};
/** A row facing south, and one facing north, both counted from the west. */
const south = (x: number, y: number, count: number) => run(x, y, 0, count);
const north = (x: number, y: number, count: number) => run(x + STEP * (count - 1), y, 180, count).reverse();

/** Each row's pitches, and who stands on them in order of their numbers; a dash is an empty pitch. */
const ROWS: [prefix: string, pitches: Box[], who: string][] = [
    // Two aisles 6.5 m wide, a row on either side of each, and a way through the middle in line with the gate.
    ['A', south(-27, -49.5, 15), '羊肉串 酸梅汤 臭豆腐 炒粉 – 铁板鱿鱼 柠檬茶 炸串 烤生蚝 冰粉 炸鸡排 – 烤鸡翅 狼牙土豆 烤面筋'],
    ['B', [...north(-14.5, -40, 4), ...north(4, -40, 6)], '奶茶 烤冷面 – 螺蛳粉 章鱼小丸子 肉夹馍 水果捞 酸辣粉 – 锅盔'],
    ['C', [...south(-14.5, -34, 4), ...south(4, -34, 6)], '麻辣烫 蛋炒饭 鲜切水果 凉皮 煲仔饭 关东煮 – 卤肉饭 肠粉 –'],
    ['D', [...north(-12, -24.5, 3), ...north(5, -24.5, 6)], '小笼包 热干面 – 炸鲜奶 鲜榨果汁 鸡蛋灌饼 – 双皮奶 爆米花'],
    // Along the east side, facing back over the street.
    ['E', run(31, -46, 90, 7), '糖葫芦 糖炒栗子 – 红豆饼 甘蔗汁 煮玉米 –'],
    // Turned to meet whoever comes in at the west corner.
    ['F', run(-30.7, -32, 28, 5), '煎饼果子 烤红薯 豆浆 手抓饼 饭团'],
];

const area = (id: string, kind: AreaKind, name: string, x0: number, y0: number, x1: number, y1: number): Area => ({
    id,
    t: 'area',
    kind,
    name,
    x: (x0 + x1) / 2,
    y: (y0 + y1) / 2,
    w: x1 - x0,
    h: y1 - y0,
    r: 0,
});
const mark = (id: string, kind: MarkKind, x: number, y: number, name = MARK_NAMES[kind]): Item => ({ id, t: 'mark', kind, name, x, y });

const label = (id: string, x: number, y: number, text: string): Item => ({ id, t: 'text', x, y, text });
const road = (id: string, width: number, name: string, ...pts: [x: number, y: number][]): Item => ({ id, t: 'road', pts: pts.map(([x, y]) => ({ x, y })), width, name });

const ground = (): Item[] => [
    // Both streets run on far past the stalls, off the edge of the picture; the drive leaves the road through the gate.
    road('road', 12, '', [-300, -12], [300, -12]),
    road('side-street', 6, '', [-37.5, -12], [-37.5, -300]),
    road('drive', 6, '', [0, -12], [0, 9.5]),
    road('path', 3, '', [-29.5, 11.5], [29.5, 11.5]),

    area('campus', 'campus', '校园', -34.5, 0, 34.5, 16),
    area('lawn-1', 'green', '', -31, 3, -11.5, 8.5),
    area('lawn-2', 'green', '', 11.5, 3, 31, 8.5),
    area('lot', 'ground', '', -33.3, -54, 34.5, -19.2),
    // Hedges behind the row by the road; one walks in where they stop.
    area('hedge-1', 'green', '', -13.5, -22, -4.5, -20.4),
    area('hedge-2', 'green', '', 4.5, -22, 24, -20.4),
    area('seats', 'seats', '座位区', -31.8, -44, -18.5, -36),
    area('toilets', 'building', '', 27, -53.5, 34, -49.5),
    label('way-in-1', 0, -21.4, '入口'),
    label('way-in-2', -23.5, -21.4, '入口'),

    mark('gate', 'gate', 0, 0, '校门'),
    mark('toilet', 'toilet', 30.5, -51.5),
    mark('sink-1', 'sink', 25.2, -51.8),
    mark('sink-2', 'sink', -30.7, -46.6),
    // Between the backs of two rows, where nobody walks.
    mark('bin-1', 'bin', -14.6, -37),
    mark('power-1', 'power', -7.5, -37),
    mark('bin-2', 'bin', 3.9, -37),
    mark('power-2', 'power', 14.5, -37),
    mark('power-3', 'power', -2.5, -52.6),
    mark('bin-3', 'bin', 26.8, -22),
    mark('bike-1', 'bike', -30.8, -22),
    mark('bike-2', 'bike', -13, -3),
    mark('bus', 'bus', 20, -3),
];

// ── what the reviews say ─────────────────────────────────────────────────

/** Always the same numbers in the same order (mulberry32). */
const seeded = (seed: number) => (): number => {
    seed = (seed + 0x6d2b79f5) | 0;
    let n = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    n = (n + Math.imul(n ^ (n >>> 7), 61 | n)) ^ n;
    return ((n ^ (n >>> 14)) >>> 0) / 2 ** 32;
};

function reviewsOf([, , opens, closes, , spend]: Entry, dishes: readonly Dish[], vendor: number): SampleReview[] {
    // A seed of its own, so a change to one vendor leaves the others' reviews alone.
    const next = seeded(vendor * 7919);
    const count = 4 + Math.floor(next() ** 1.6 * 27);
    // Most stalls are good, a few aren't: between 3.3 and 4.7, in halves.
    const target = 2 * (3.3 + 1.4 * next() ** 0.75);
    const scores = Array.from({ length: count }, () => {
        const spread = (next() + next() + next() - 1.5) * 2.6;
        const sour = next() < 0.06 ? -3 : 0;
        return Math.max(2, Math.min(10, Math.round(target + spread + sour)));
    });
    // Chance alone could put a small stall anywhere; half a point at a time brings the mean back near its target.
    for (let i = 0; i < 200; i++) {
        const off = scores.reduce((a, b) => a + b, 0) / count - target;
        if (Math.abs(off) <= 0.3) break;
        const n = Math.floor(next() * count);
        scores[n] = Math.max(2, Math.min(10, scores[n]! - Math.sign(off)));
    }
    return scores.map(score => ({
        vendor,
        score,
        spent: next() < 0.75 ? Math.max(1, Math.round(spend * (0.65 + 0.8 * next()))) * 100 : null,
        // The first dish is what they're known for. Nobody recommends anything after a bad meal.
        dishes: score < 6 ? [] : dishes.filter((_, i) => next() < 0.62 / (1 + 0.7 * i)).map(d => d.id),
        daysAgo: 1 + Math.floor(next() ** 1.4 * 44),
        minute: Math.round(opens + 10 + next() * (closes - opens)),
    }));
}

export function sampleStreet(): SampleStreet {
    const vendors = VENDORS.map(
        ([name, kind, opens, closes, days, , dishes]): SampleVendor => ({
            name,
            kind,
            intro: '',
            dishes: Object.entries(dishes).map(([dish, yuan], i) => ({ id: `d${i + 1}`, name: dish, price: Math.round(yuan * 100) })),
            opens,
            closes,
            days,
            contact: '',
            note: '',
        }),
    );
    const numbers = new Map(vendors.map((v, i) => [v.name, i + 1]));
    const stalls = ROWS.flatMap(([prefix, pitches, who]) => {
        const names = who.split(' ');
        return pitches.map((box, i): Item => {
            const code = codeOf(prefix, i + 1);
            return { id: code, t: 'stall', ...box, code, vendor: numbers.get(names[i]!) ?? null };
        });
    });
    return {
        map: cleanMap({ items: [...ground(), ...stalls] }),
        vendors,
        reviews: VENDORS.flatMap((v, i) => reviewsOf(v, vendors[i]!.dishes, i + 1)),
    };
}
