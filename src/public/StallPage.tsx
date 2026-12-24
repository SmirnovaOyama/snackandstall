import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { ChevronLeft } from '../components/icons';
import { KindMark } from '../components/KindMark.tsx';
import { Odometer } from '../components/Odometer.tsx';
import { Roll } from '../components/RollText.tsx';
import type { Tally } from '../shared/api.ts';
import { clock, daysText, hoursText, openAt, type Moment } from '../shared/time.ts';
import { about, yuan } from './format.ts';
import { Pane } from './Pane.tsx';
import { Reviews } from './Reviews.tsx';
import type { Place } from './useStreet.ts';

/** One stall: what it's scored, where and when it is, what it sells, and what was written of it. */
export function StallPage({
    place: { vendor: v, stall, far },
    gate,
    moment,
    live,
    enter,
    writing,
    onWrite,
    onBack,
    onTally,
}: {
    place: Place;
    gate: string | null;
    /** The moment the map shows, and whether that is the present. */
    moment: Moment;
    live: boolean;
    enter: string;
    /** Set while a review is being written. */
    writing: RefObject<boolean>;
    onWrite: () => void;
    onBack: () => void;
    onTally: (vendor: number, t: Tally) => void;
}) {
    const body = useRef<HTMLDivElement>(null);
    const open = openAt(v, moment);
    return (
        <Pane enter={enter} body={body} head={<BackTitle title={v.name} came={enter !== ''} onBack={onBack} end={<KindMark kind={v.kind} />} />}>
            {v.intro && <p className="pb-4 text-sm whitespace-pre-line">{v.intro}</p>}
            <div className="flex items-end justify-between gap-6 pb-5">
                {v.score === null ? (
                    <p className="text-sm text-muted">还没有评分</p>
                ) : (
                    <>
                        <div className="m-appear">
                            <span className="reading">
                                <Odometer value={v.score} decimals={1} places={2} bounce />
                            </span>
                            <p className="mt-2 text-xs text-muted tabular">
                                <Roll text={`${v.count} 条评价`} />
                            </p>
                        </div>
                        <Spread spread={v.spread} />
                    </>
                )}
            </div>
            <dl className="settings-section facts tabular">
                <Fact name="摊位">{stall.code}</Fact>
                <Fact name="营业时间">
                    <span className={open ? '' : 'text-muted'}>{live ? (open ? '营业中' : '未营业') : `${clock(moment.minute)} ${open ? '营业' : '未营业'}`}</span>
                    <span>
                        {daysText(v.days)} {hoursText(v)}
                    </span>
                </Fact>
                {v.spent !== null && (
                    <Fact name="人均">
                        <Roll text={`${about(v.spent)} 元`} />
                    </Fact>
                )}
                {far !== null && <Fact name={`距${gate}`}>约 {far} 米</Fact>}
            </dl>
            {v.dishes.length > 0 && (
                <section className="pt-7">
                    <h2 className="part-title">菜品</h2>
                    <ul className="settings-section mt-1 tabular">
                        {v.dishes.map(d => (
                            <li key={d.id} className="flex min-h-11 items-center gap-3 text-sm">
                                <span className="min-w-0 flex-1">{d.name}</span>
                                {v.liked[d.id] ? (
                                    <span className="shrink-0 text-xs text-muted">
                                        <Roll text={`${v.liked[d.id]} 人推荐`} />
                                    </span>
                                ) : null}
                                {d.price !== null && <span className="w-14 shrink-0 text-end">{yuan(d.price)} 元</span>}
                            </li>
                        ))}
                    </ul>
                </section>
            )}
            <Reviews vendor={v} scroller={body} busy={writing} onWrite={onWrite} onTally={t => onTally(v.id, t)} />
        </Pane>
    );
}

/** The head of a page beside the list: the way back, and its name. `came`: it was come to from there, and not by a link. */
export function BackTitle({ title, came, onBack, end }: { title: string; came: boolean; onBack: () => void; end?: ReactNode }) {
    const button = useRef<HTMLButtonElement>(null);
    // The row that was pressed is gone, and the focus with it: it goes to the way back.
    useEffect(() => {
        if (came && document.activeElement === document.body) button.current?.focus({ preventScroll: true });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    return (
        <div className="flex min-h-11 items-center gap-1">
            <button ref={button} type="button" className="round-button -ms-3" aria-label="返回" onClick={onBack}>
                <ChevronLeft size={24} />
            </button>
            <h1 className="part-title min-w-0 flex-1 truncate">{title}</h1>
            {end}
        </div>
    );
}

function Fact({ name, children }: { name: string; children: ReactNode }) {
    return (
        <div>
            <dt>{name}</dt>
            <dd>{children}</dd>
        </div>
    );
}

/** How the scores lie, from 1 to 5 by halves: a tick to each, as tall as the number who gave it. */
function Spread({ spread }: { spread: readonly number[] }) {
    const most = Math.max(1, ...spread);
    const said = spread.flatMap((n, i) => (n ? [`${(i / 2 + 1).toFixed(1)} 分 ${n} 人`] : []));
    return (
        <div className="spread" role="img" aria-label={said.join('，')}>
            <div className="spread-row">
                {spread.map((n, i) => (
                    <span key={i} data-on={n > 0 || undefined} style={{ height: n ? 5 + 31 * (n / most) : 3 }} />
                ))}
            </div>
            <div className="mt-2 flex justify-between text-xs text-muted tabular">
                <span>1</span>
                <span>5</span>
            </div>
        </div>
    );
}
