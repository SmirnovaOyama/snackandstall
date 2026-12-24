// 评价: everything visitors wrote, newest first. A hidden one stays in the list,
// stepped back, and can be brought back.
import { useState } from 'react';
import { api } from '../lib/api.ts';
import type { AdminReview } from '../shared/api.ts';
import { TIME_ZONE } from '../shared/time.ts';
import { Failed, Head, useLoad, useSlow, useWords, Waiting } from './parts.tsx';

const part = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('zh-CN', { timeZone: TIME_ZONE, ...o });
const DAY_OF = part({ year: 'numeric', month: 'numeric', day: 'numeric' });
const YEAR = part({ year: 'numeric' });
const THIS_YEAR = part({ month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const OTHER_YEAR = part({ year: 'numeric', month: 'long', day: 'numeric' });
const CLOCK = part({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
/** 今天 20:41, 12月23日 20:41, 2025年12月23日: by the street's clock. */
function when(t: number): string {
    const now = Date.now();
    if (DAY_OF.format(t) === DAY_OF.format(now)) return `今天 ${CLOCK.format(t)}`;
    return (YEAR.format(t) === YEAR.format(now) ? THIS_YEAR : OTHER_YEAR).format(t);
}

function Row({ r, onHidden }: { r: AdminReview; onHidden: (id: number, hidden: boolean) => void }) {
    const words = useWords();
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    async function turn() {
        if (busy) return;
        const to = !r.hidden;
        // It steps back at once; if the Worker refuses, it comes forward again.
        onHidden(r.id, to);
        setBusy(true);
        setError('');
        try {
            await api.hideReview(r.id, to);
        } catch (e) {
            onHidden(r.id, !to);
            setError(words(e));
        }
        setBusy(false);
    }
    return (
        <article className="py-4">
            <div className="flex items-start gap-4">
                <div className="admin-review flex min-w-0 flex-1 gap-4" data-hidden={r.hidden}>
                    <span className="w-9 shrink-0 text-xl leading-6 font-light tabular" role="img" aria-label={`评分 ${(r.score / 2).toFixed(1)}`}>
                        {(r.score / 2).toFixed(1)}
                    </span>
                    <div className="min-w-0 flex-1">
                        <div className="flex items-baseline gap-1.5">
                            <h2 className="text-sm leading-6 font-medium [overflow-wrap:anywhere]">{r.vendorName}</h2>
                            {r.sample && <span className="shrink-0 text-xs text-[var(--text-muted)]">示例</span>}
                        </div>
                        <p className="flex flex-wrap gap-x-3 text-xs text-[var(--text-muted)] tabular">
                            <time dateTime={new Date(r.createdAt).toISOString()}>{when(r.createdAt)}</time>
                            <span className="[overflow-wrap:anywhere]">{r.name || '匿名'}</span>
                            {r.spent !== null && <span>花费 {r.spent / 100} 元</span>}
                            {r.hidden && <span>已隐藏</span>}
                        </p>
                        {r.body && <p className="mt-2 text-sm whitespace-pre-line [overflow-wrap:anywhere]">{r.body}</p>}
                    </div>
                </div>
                <button type="button" className="btn-ghost tap-target -me-2.5 -mt-1 shrink-0" aria-label={`${r.hidden ? '恢复' : '隐藏'}这条评价`} onClick={turn}>
                    {r.hidden ? '恢复' : '隐藏'}
                </button>
            </div>
            {error && (
                <p className="field-hint is-error m-appear ps-13" role="alert">
                    {error}
                </p>
            )}
        </article>
    );
}

export default function Reviews() {
    const words = useWords();
    const { data, setData, error, again } = useLoad(() => api.allReviews());
    const [busy, setBusy] = useState(false);
    const slow = useSlow(busy);
    const [stuck, setStuck] = useState('');

    const hidden = (id: number, to: boolean) => setData(d => d && { ...d, reviews: d.reviews.map(r => (r.id === id ? { ...r, hidden: to } : r)) });
    async function more() {
        if (busy || !data?.next) return;
        setBusy(true);
        setStuck('');
        try {
            const page = await api.allReviews(data.next);
            setData(d => d && { reviews: [...d.reviews, ...page.reviews.filter(r => !d.reviews.some(x => x.id === r.id))], next: page.next });
        } catch (e) {
            setStuck(words(e));
        }
        setBusy(false);
    }

    return (
        <>
            <Head title="评价" />
            {error && <Failed words={error} again={again} />}
            {!data && !error && <Waiting />}
            {data && !data.reviews.length && <p className="border-t-(length:--hairline) border-[var(--border)] py-6 text-sm text-[var(--text-muted)]">还没有评价。</p>}
            {data && data.reviews.length > 0 && (
                <>
                    <div className="settings-section -mt-4">
                        {data.reviews.map(r => (
                            <Row key={r.id} r={r} onHidden={hidden} />
                        ))}
                    </div>
                    {data.next !== null && (
                        <div className="border-t-(length:--hairline) border-[var(--border)] pt-5">
                            <button type="button" className="btn-secondary tap-target" disabled={busy} onClick={more}>
                                {slow ? '正在载入' : '再显示 20 条'}
                            </button>
                            {stuck && (
                                <p className="field-hint is-error m-appear" role="alert">
                                    {stuck}
                                </p>
                            )}
                        </div>
                    )}
                </>
            )}
        </>
    );
}
