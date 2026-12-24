// Opening hours. A time of day is minutes since midnight; a stall that shuts
// after midnight closes past 1440 (01:00 is 1500).

/** The street's own clock, wherever the reader is. */
export const TIME_ZONE = 'Asia/Shanghai';
export const DAY = 1440;

export interface Hours {
    opens: number;
    closes: number;
    /** The days it comes out, one bit each: Monday is 1, Sunday 64. */
    days: number;
}
/** A moment in the street's week: minutes since midnight, and the day, Monday 0 to Sunday 6. */
export interface Moment {
    minute: number;
    day: number;
}

export function now(at = new Date()): Moment {
    const parts = new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(at);
    const get = (type: string) => parts.find(p => p.type === type)?.value ?? '';
    return { minute: Number(get('hour')) * 60 + Number(get('minute')), day: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(get('weekday')) };
}

const comesOut = (h: Hours, day: number): boolean => Boolean(h.days & (1 << (((day % 7) + 7) % 7)));
/** Open at a moment, counting last night's hours that ran past midnight. `minute` may itself run past 1440. */
export const openAt = (h: Hours, { minute, day }: Moment): boolean =>
    (comesOut(h, day) && minute >= h.opens && minute < h.closes) || (comesOut(h, day - 1) && minute + DAY >= h.opens && minute + DAY < h.closes);

/** 19:30; past midnight it starts again from 00:00. */
export const clock = (minute: number): string => {
    const m = ((Math.round(minute) % DAY) + DAY) % DAY;
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
/** 17:00–01:00. */
export const hoursText = (h: Hours): string => `${clock(h.opens)}–${clock(h.closes)}`;
const DAY_NAMES = ['一', '二', '三', '四', '五', '六', '日'];
/** 每天, 周一至周五, 周六、周日. */
export function daysText(days: number): string {
    const on = DAY_NAMES.map((_, i) => i).filter(i => days & (1 << i));
    if (on.length === 7) return '每天';
    if (!on.length) return '不出摊';
    const run = on.length > 2 && on.every((d, i) => i === 0 || d === on[i - 1]! + 1);
    return run ? `周${DAY_NAMES[on[0]!]}至周${DAY_NAMES[on[on.length - 1]!]}` : on.map(d => `周${DAY_NAMES[d]}`).join('、');
}
/** Reads 17:00, 17点半, 1700 or 9 as minutes; null for anything else. */
export function readClock(s: string): number | null {
    const m = /^\s*(\d{1,2})\s*(?:[:：点.]\s*(\d{1,2}|半)?|(\d{2}))?\s*分?\s*$/.exec(s);
    if (!m) return null;
    const h = Number(m[1]);
    const min = m[2] === '半' ? 30 : Number(m[2] ?? m[3] ?? 0);
    return h <= 24 && min < 60 ? h * 60 + min : null;
}
