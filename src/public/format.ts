// Money, dates and opening times as the page writes them.
import { clock, DAY, TIME_ZONE, type Hours, type Moment } from '../shared/time.ts';

/** A price in fen, as yuan: 3.5, 12. */
export const yuan = (fen: number): string => String(Math.round(fen) / 100);
/** A mean, which is never that exact: whole yuan from ten up, halves of one below. */
export const about = (fen: number): string => String(fen >= 1000 ? Math.round(fen / 100) : Math.round(fen / 50) / 2);
export const points = (score: number): string => score.toFixed(1);

const calendar = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });
const time = new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** 今天 19:30, 昨天 19:30, 12 月 3 日, and with its year once that is past. */
export function dateText(at: number, today = Date.now()): string {
    const day = calendar.format(at);
    if (day === calendar.format(today)) return `今天 ${time.format(at)}`;
    if (day === calendar.format(today - 86_400_000)) return `昨天 ${time.format(at)}`;
    const [y, m, d] = day.split('-').map(Number);
    const short = `${m} 月 ${d} 日`;
    return y === Number(calendar.format(today).slice(0, 4)) ? short : `${y} 年 ${short}`;
}

const WEEK = ['一', '二', '三', '四', '五', '六', '日'];
/** When a stall that is shut opens next: 17:00 开, 明天 06:30 开, 周六 17:00 开. */
export function nextOpen(h: Hours, m: Moment): string {
    const minute = m.minute % DAY;
    const today = m.day + Math.floor(m.minute / DAY);
    for (let ahead = 0; ahead <= 7; ahead++) {
        const day = (today + ahead) % 7;
        if (!(h.days & (1 << day)) || (ahead === 0 && minute >= h.opens)) continue;
        const opens = `${clock(h.opens)} 开`;
        return ahead === 0 ? opens : ahead === 1 ? `明天 ${opens}` : `周${WEEK[day]} ${opens}`;
    }
    return '不出摊';
}
