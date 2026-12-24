import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Roll } from '../components/RollText.tsx';
import Tick from '../components/Tick.tsx';
import { api } from '../lib/api.ts';
import { useKept } from '../lib/spring.ts';
import type { Dish, Review, ReviewResult, StreetVendor, Tally } from '../shared/api.ts';
import { dateText, points, yuan } from './format.ts';
import { clamp, scrollGlide } from './hand.ts';
import { draftOf, ReviewForm, type Draft } from './ReviewForm.tsx';
import { sentence } from './useStreet.ts';

/** A review in the list, and what has just happened to it here. */
interface Entry {
    /** Another one when it moves to the top, so that it comes in there anew. */
    key: string;
    review: Review;
    /** Goes up each time it's written, to be marked again. */
    fresh: number;
    gone: boolean;
}
const entry = (review: Review): Entry => ({ key: String(review.id), review, fresh: 0, gone: false });
/** What was typed and not sent yet, by stall: it's still there after a look at the list. */
const drafts = new Map<number, Draft>();
/** How long a review just written stays marked, and a fold takes. */
const MARKED = 2400;
const FOLD = 560;

export function Reviews({
    vendor,
    scroller,
    busy: held,
    onWrite,
    onTally,
}: {
    vendor: StreetVendor;
    scroller: RefObject<HTMLElement | null>;
    /** Set while the form is open. */
    busy: RefObject<boolean>;
    /** The form is opening, and needs room. */
    onWrite: () => void;
    onTally: (t: Tally) => void;
}) {
    const [list, setList] = useState<Entry[] | null>(null);
    const [mine, setMine] = useState<Review | null>(null);
    const [next, setNext] = useState<number | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const [writing, setWriting] = useState(false);
    const [draft, setDraft] = useState<Draft>(() => draftOf(null));
    const formThere = useKept(writing);
    const section = useRef<HTMLElement>(null);
    const button = useRef<HTMLButtonElement>(null);
    const form = useRef<HTMLDivElement>(null);
    const { id } = vendor;

    const load = useCallback(
        (before?: number) => {
            let off = false;
            setError(null);
            setBusy(true);
            api.reviews(id, before)
                .then(
                    page => {
                        if (off) return;
                        const more = page.reviews.map(entry);
                        // One written since, at the top already, isn't listed twice.
                        setList(was => (before && was ? [...was, ...more.filter(m => !was.some(w => w.review.id === m.review.id))] : more));
                        setNext(page.next);
                        if (before) return;
                        setMine(page.mine);
                        setDraft(drafts.get(id) ?? draftOf(page.mine));
                    },
                    e => !off && setError(sentence(e)),
                )
                .finally(() => !off && setBusy(false));
            return () => void (off = true);
        },
        [id],
    );
    useEffect(() => load(), [load]);

    // Esc folds the form first, and is then the page's again.
    useEffect(() => {
        held.current = writing;
        if (!writing) return;
        const key = (e: KeyboardEvent) => {
            if (e.key !== 'Escape' || e.defaultPrevented) return;
            e.preventDefault();
            setWriting(false);
            button.current?.focus({ preventScroll: true });
        };
        window.addEventListener('keydown', key, true);
        return () => {
            held.current = false;
            window.removeEventListener('keydown', key, true);
        };
    }, [writing, held]);

    // As it opens, as much of it as there is room for comes into sight, and never more than its own heading goes up.
    useLayoutEffect(() => {
        const box = scroller.current;
        if (!writing || !box) return;
        const y = (el: Element) => el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
        const ends = y(form.current!) + form.current!.firstElementChild!.scrollHeight + 12;
        const most = y(section.current!) + 16;
        if (most > box.scrollTop) scrollGlide(box, clamp(ends - box.clientHeight, box.scrollTop, most));
    }, [writing, scroller]);

    /** The form folds away; what stands over the list is brought back into sight, if the form had pushed it out. */
    const fold = () => {
        setWriting(false);
        const box = scroller.current;
        if (box && section.current && section.current.offsetTop < box.scrollTop) scrollGlide(box, section.current.offsetTop);
        button.current?.focus({ preventScroll: true });
    };
    const saved = ({ review, tally }: ReviewResult) => {
        onTally(tally);
        if (!review) return;
        setMine(review);
        drafts.delete(id);
        setDraft(draftOf(review));
        setList(list => {
            const was = list ?? [];
            const at = was.findIndex(e => e.review.id === review.id);
            const fresh = (was[at]?.fresh ?? 0) + 1;
            if (at === 0) return [{ ...was[0]!, review, fresh }, ...was.slice(1)];
            return [{ key: `${review.id}-${review.updatedAt}`, review, fresh, gone: false }, ...was.filter(e => e.review.id !== review.id)];
        });
        fold();
    };
    const deleted = ({ tally }: ReviewResult) => {
        onTally(tally);
        const gone = mine?.id;
        setMine(null);
        drafts.delete(id);
        setDraft(draftOf(null));
        setList(was => was && was.map(e => (e.review.id === gone ? { ...e, gone: true } : e)));
        window.setTimeout(() => setList(was => was && was.filter(e => !e.gone)), FOLD);
        fold();
    };

    return (
        <section ref={section} className="pt-7">
            <div className="flex min-h-9 items-center justify-between gap-4">
                <h2 className="part-title">评价</h2>
                {list && (
                    <button
                        ref={button}
                        type="button"
                        className={`m-appear tap-target ${writing ? 'btn-secondary' : 'btn-tonal'}`}
                        aria-expanded={writing}
                        aria-controls="review-form"
                        onClick={() => {
                            if (!writing) onWrite();
                            setWriting(!writing);
                        }}
                    >
                        {writing ? '收起' : mine ? '修改我的评价' : '写评价'}
                    </button>
                )}
            </div>
            <div ref={form} id="review-form" className="disclosure disclosure-bleed" data-open={writing} inert={!writing}>
                <div className="disclosure-inner">
                    {formThere && (
                        <ReviewForm
                            vendor={id}
                            dishes={vendor.dishes}
                            mine={mine}
                            draft={draft}
                            onDraft={d => {
                                drafts.set(id, d);
                                setDraft(d);
                            }}
                            onSaved={saved}
                            onDeleted={deleted}
                        />
                    )}
                </div>
            </div>
            {list ? (
                <div className="settings-section mt-2">
                    {list.map(e => (
                        <ReviewRow key={e.key} entry={e} dishes={vendor.dishes} />
                    ))}
                </div>
            ) : (
                !error && <ReviewsWaiting />
            )}
            {list?.length === 0 && <p className="m-appear py-4 text-sm text-muted">还没有评价。</p>}
            {error && (
                <p className="m-appear py-4 text-sm text-muted" role="alert">
                    {error}
                    <button type="button" className="link-button ms-2" onClick={() => load(list && next ? next : undefined)}>
                        重试
                    </button>
                </p>
            )}
            {next !== null && !error && (
                <button type="button" className="btn-secondary mt-3 w-full" disabled={busy} onClick={() => load(next)}>
                    更多评价
                </button>
            )}
        </section>
    );
}

function ReviewRow({ entry: { review: r, fresh, gone }, dishes }: { entry: Entry; dishes: readonly Dish[] }) {
    const row = useRef<HTMLDivElement>(null);
    // A new one opens its own place in the list: shut as it is put in, and open from the next frame on.
    const [open, setOpen] = useState(!fresh);
    useLayoutEffect(() => {
        row.current!.getBoundingClientRect();
        setOpen(true);
    }, []);
    const [lit, setLit] = useState(fresh > 0);
    const [ticked, setTicked] = useState(false);
    useEffect(() => {
        if (!fresh) return;
        setLit(true);
        const draw = window.setTimeout(() => setTicked(true), 240);
        const rest = window.setTimeout(() => {
            setLit(false);
            setTicked(false);
        }, MARKED);
        return () => {
            clearTimeout(draw);
            clearTimeout(rest);
        };
    }, [fresh]);

    const liked = r.dishes.flatMap(id => dishes.find(d => d.id === id)?.name ?? []);
    return (
        <div ref={row} className="disclosure disclosure-bleed" data-open={open && !gone}>
            <div className="disclosure-inner">
                <article className="review row-bleed row-wash" data-lit={lit || undefined}>
                    <span className="review-score tabular">{fresh ? <Roll text={points(r.score / 2)} /> : points(r.score / 2)}</span>
                    <div className="min-w-0 flex-1">
                        <p className="flex items-center gap-2 text-sm">
                            <span className="min-w-0 truncate font-medium">{r.name || '匿名'}</span>
                            {r.sample && <span className="tag">示例</span>}
                            {r.mine && <span className="tag">我的评价</span>}
                            <Tick on={ticked} size={18} />
                            <time className="ms-auto shrink-0 text-xs text-muted tabular" dateTime={new Date(r.createdAt).toISOString()}>
                                {dateText(r.createdAt)}
                            </time>
                        </p>
                        {(r.spent !== null || liked.length > 0) && (
                            <p className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-muted tabular">
                                {r.spent !== null && <span>人均 {yuan(r.spent)} 元</span>}
                                {liked.length > 0 && <span>推荐 {liked.join('、')}</span>}
                            </p>
                        )}
                        {r.body && <p className="mt-1.5 text-sm break-words whitespace-pre-line">{r.body}</p>}
                    </div>
                </article>
            </div>
        </div>
    );
}

function ReviewsWaiting() {
    return (
        <div className="settings-section mt-2" aria-hidden="true">
            {[0, 1, 2].map(i => (
                <div key={i} className="flex gap-3 py-3.5">
                    <span className="blank h-4 w-7" />
                    <span className="flex-1">
                        <span className="blank h-4 w-16" />
                        <span className="blank mt-2 h-3 w-40" />
                    </span>
                </div>
            ))}
        </div>
    );
}
