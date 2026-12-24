import { useEffect, useMemo, useRef, useState, type MouseEvent, type RefObject } from 'react';
import { KindMark } from '../components/KindMark.tsx';
import { Roll } from '../components/RollText.tsx';
import { listKeys, SearchField } from '../components/SearchField.tsx';
import Segmented from '../components/Segmented.tsx';
import type { Street } from '../shared/api.ts';
import { KINDS, type KindId } from '../shared/kinds.ts';
import { clock, type Hours, type Moment } from '../shared/time.ts';
import { about, nextOpen, points, yuan } from './format.ts';
import { scrollGlide } from './hand.ts';
import { Kinds } from './Kinds.tsx';
import { Pane } from './Pane.tsx';
import { TimeRail } from './TimeRail.tsx';
import { useFlip } from './useFlip.ts';
import type { Asked, Place, Row, Sort } from './useStreet.ts';

export interface ListProps {
    street: Street;
    places: readonly Place[];
    rows: readonly Row[];
    /** The hours of the stalls asked for. */
    hours: readonly Hours[];
    asked: Asked;
    onAsk: (asked: Asked) => void;
    /** The name of the school gate on the map; null without one. */
    gate: string | null;
    span: [number, number];
    moment: Moment;
    now: number;
    /** The minute looked at; null follows the clock. */
    at: number | null;
    onAt: (at: number | null) => void;
    /** The stall holder pointed at, here or on the map. */
    pointed: { id: number; on: 'list' | 'map' } | null;
    onPoint: (id: number | null) => void;
    onOpen: (id: number) => void;
    enter: string;
    /** The stall whose page was shut to come back here. */
    from: number | null;
    top: RefObject<number>;
}

/** While the hour runs under a finger the rows only change their looks. They go to their places when it has rested this long, or is let go. */
const SETTLED = 200;
function useOrder(rows: readonly Row[], at: number | null, held: boolean): readonly Row[] {
    const [rested, setRested] = useState(at);
    useEffect(() => {
        if (!held) return;
        const t = window.setTimeout(() => setRested(at), SETTLED);
        return () => clearTimeout(t);
    }, [at, held]);
    const order = useRef<readonly number[]>([]);
    if (!held || rested === at || !order.current.length) {
        order.current = rows.map(r => r.vendor.id);
        return rows;
    }
    const by = new Map(rows.map(r => [r.vendor.id, r]));
    return order.current.flatMap(id => by.get(id) ?? []);
}

/** Everyone on the street: looked for, narrowed down, at an hour, in an order. */
export function StallList({ street, places, rows: sorted, hours, asked, onAsk, gate, span, moment, now, at, onAt, pointed, onPoint, onOpen, enter, from, top }: ListProps) {
    const body = useRef<HTMLDivElement>(null);
    const list = useRef<HTMLDivElement>(null);
    const field = useRef<HTMLInputElement>(null);
    const [held, setHeld] = useState(false);
    const rows = useOrder(sorted, at, held);
    // The row the arrow keys are on; while something is being typed, the first one.
    const [marked, setMarked] = useState(-1);
    const ask = (next: Partial<Asked>) => {
        onAsk({ ...asked, ...next });
        setMarked(next.query?.trim() ? 0 : -1);
    };

    const kinds = useMemo(() => KINDS.filter(k => places.some(p => p.vendor.kind === k.id)), [places]);
    const open = rows.filter(r => r.open).length;
    useFlip(list, rows.map(r => r.vendor.id).join());

    // What's pointed at on the map, or reached by the arrow keys, is brought into sight.
    const seek = pointed?.on === 'map' ? pointed.id : marked >= 0 ? rows[marked]?.vendor.id : undefined;
    useEffect(() => {
        const box = body.current;
        const row = seek === undefined ? null : list.current?.querySelector<HTMLElement>(`:scope > [data-row="${seek}"]`);
        if (!box || !row) return;
        const y = list.current!.offsetTop + row.offsetTop;
        const room = 56;
        if (y < box.scrollTop + room) scrollGlide(box, y - room);
        else if (y + row.offsetHeight > box.scrollTop + box.clientHeight - room) scrollGlide(box, y + row.offsetHeight - box.clientHeight + room);
    }, [seek]);
    useEffect(() => {
        if (marked >= 0) onPoint(rows[marked]?.vendor.id ?? null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [marked]);

    // The page that had the focus is gone: it goes back to the row that page was opened from.
    useEffect(() => {
        if (from !== null && document.activeElement === document.body) list.current?.querySelector<HTMLElement>(`:scope > [data-row="${from}"]`)?.focus({ preventScroll: true });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const toggle = (kind: KindId) => {
        const next = new Set(asked.kinds);
        if (!next.delete(kind)) next.add(kind);
        ask({ kinds: next });
    };
    const sorts: { id: Sort; label: string }[] = [
        { id: 'score', label: '评分' },
        { id: 'spent', label: '人均' },
        ...(gate ? [{ id: 'far' as const, label: `离${gate}近` }] : []),
    ];

    return (
        <Pane
            enter={enter}
            top={top}
            body={body}
            head={
                <>
                    <div className="flex items-center gap-2.5">
                        <h1 className="page-title min-w-0 truncate">{street.title}</h1>
                        {street.sample && <span className="tag">示例数据</span>}
                    </div>
                    <p className="mt-0.5 text-sm text-muted tabular">
                        <Roll text={`${rows.length} 个摊位，${at === null ? '现在' : `${clock(at)} `}开着 ${open} 个`} follow />
                    </p>
                    <div className="mt-2">
                        <SearchField
                            ref={field}
                            value={asked.query}
                            onChange={query => ask({ query })}
                            placeholder="搜索摊位、菜品或编号"
                            label="搜索摊位、菜品或编号"
                            listId="stalls"
                            activeId={marked >= 0 && rows[marked] ? `stall-${rows[marked].vendor.id}` : undefined}
                            onKeyDown={e =>
                                listKeys(e, rows.length, marked, setMarked, n => {
                                    const row = rows[n < 0 && asked.query.trim() ? 0 : n];
                                    if (row) onOpen(row.vendor.id);
                                })
                            }
                        />
                    </div>
                    <Kinds kinds={kinds} on={asked.kinds} onToggle={toggle} />
                </>
            }
        >
            <TimeRail span={span} hours={hours} day={moment.day} at={at} now={now} open={open} onAt={onAt} onHold={setHeld} />
            <Segmented className="mt-3 mb-2" aria-label="排序" options={sorts} value={asked.sort} onChange={sort => ask({ sort })} />
            {rows.length === 0 && (
                <p className="m-appear py-6 text-sm text-muted">
                    没有找到符合的摊位。
                    <button type="button" className="link-button ms-2" onClick={() => ask({ query: '', kinds: new Set() })}>
                        清除条件
                    </button>
                </p>
            )}
            <div ref={list} id="stalls" className="settings-section stalls" onPointerLeave={() => onPoint(null)}>
                {rows.map((r, i) => (
                    <StallRow key={r.vendor.id} row={r} moment={moment} lit={pointed?.id === r.vendor.id || marked === i} onPoint={onPoint} onOpen={onOpen} />
                ))}
            </div>
        </Pane>
    );
}

function StallRow({ row, moment, lit, onPoint, onOpen }: { row: Row; moment: Moment; lit: boolean; onPoint: (id: number | null) => void; onOpen: (id: number) => void }) {
    const { vendor: v, stall, open, found } = row;
    const dishes = v.dishes.filter(d => found.includes(d.id));
    const click = (e: MouseEvent) => {
        // A new tab or window is the browser's business.
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
        e.preventDefault();
        onOpen(v.id);
    };
    return (
        <a
            id={`stall-${v.id}`}
            data-row={v.id}
            data-lit={lit || undefined}
            data-shut={!open || undefined}
            className="stall-row row-bleed"
            href={`/v/${v.id}`}
            draggable={false}
            onClick={click}
            onPointerEnter={e => e.pointerType === 'mouse' && onPoint(v.id)}
        >
            <KindMark kind={v.kind} />
            <span className="min-w-0 flex-1">
                <span className="stall-name">{v.name}</span>
                <span className="stall-facts tabular">
                    <span>{stall.code}</span>
                    {dishes.length > 0
                        ? dishes.slice(0, 2).map(d => <span key={d.id}>{d.price === null ? d.name : `${d.name} ${yuan(d.price)} 元`}</span>)
                        : v.spent !== null && <span>人均 {about(v.spent)} 元</span>}
                    {!open && <span>{nextOpen(v, moment)}</span>}
                </span>
            </span>
            {v.score !== null && (
                <span className="shrink-0 text-end tabular">
                    <span className="stall-score">{points(v.score)}</span>
                    <span className="block text-xs text-muted">{v.count} 条</span>
                </span>
            )}
        </a>
    );
}
