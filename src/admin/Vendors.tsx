// 摊主: everyone who has a stall or is waiting for one. Adding one, adding a
// table of them, and changing one all unfold in place.
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ChevronDown } from '../components/icons';
import { KindMark } from '../components/KindMark.tsx';
import { SearchField } from '../components/SearchField.tsx';
import Tick from '../components/Tick.tsx';
import { Roll } from '../components/RollText.tsx';
import { api } from '../lib/api.ts';
import { reducedMotion, useKept } from '../lib/spring.ts';
import type { AdminVendor } from '../shared/api.ts';
import { kindOf } from '../shared/kinds.ts';
import { byCode, stallByVendor, type Stall } from '../shared/map.ts';
import { daysText, hoursText } from '../shared/time.ts';
import { BulkAdd } from './BulkAdd.tsx';
import { forms, table } from './fields.ts';
import { bring, Failed, Head, rowBleed, useLoad, Waiting } from './parts.tsx';
import { VendorForm } from './VendorForm.tsx';

const load = async () => {
    const [vendors, map] = await Promise.all([api.vendors(), api.map()]);
    // What was being changed of someone who is gone by now has nowhere to be saved.
    for (const id of forms.keys()) if (id !== 'new' && !vendors.some(v => v.id === id)) forms.delete(id);
    return { vendors, stalls: stallByVendor(map.draft) };
};
const NONE: ReadonlySet<number> = new Set();
const FOLD = 560;
/** How long a row that was just saved stays marked. */
const MARK = 1800;

const Row = memo(function Row({
    v,
    code,
    fresh,
    gone,
    onSaved,
    onGone,
}: {
    v: AdminVendor;
    code: string | undefined;
    /** Just added or saved: washed, with a tick, for a moment. */
    fresh: boolean;
    /** Deleted, and folding away. */
    gone: boolean;
    onSaved: (v: AdminVendor) => void;
    onGone: (id: number) => void;
}) {
    const [open, setOpen] = useState(() => forms.has(v.id));
    const [dirty, setDirty] = useState(open);
    const shown = useKept(open);
    const head = useRef<HTMLButtonElement>(null);
    const panel = useId();
    const fold = () => {
        setOpen(false);
        head.current?.focus({ preventScroll: true });
        bring(head.current);
    };
    return (
        <div className="disclosure disclosure-bleed admin-row" data-open={!gone} inert={gone} style={{ '--divider-inset': '3rem' } as CSSProperties}>
            <div className="disclosure-inner">
                <button
                    ref={head}
                    type="button"
                    className={`${rowBleed} row-wash flex items-center gap-4 py-3 text-start`}
                    style={fresh ? { backgroundColor: 'var(--accent-subtle)' } : undefined}
                    aria-expanded={open}
                    aria-controls={panel}
                    onClick={() => {
                        setOpen(!open);
                        bring(head.current, open ? 0 : 420);
                    }}
                >
                    <KindMark kind={v.kind} />
                    <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5 text-sm font-medium">
                            <span className="truncate">{v.name}</span>
                            {v.sample && <span className="shrink-0 text-xs font-normal text-[var(--text-muted)]">示例</span>}
                            <Tick on={fresh} />
                        </span>
                        <span className="mt-0.5 flex flex-wrap gap-x-3 text-xs text-[var(--text-muted)] tabular">
                            <span>{code ?? '未分配'}</span>
                            <span>{hoursText(v)}</span>
                            {v.days !== 127 && <span>{daysText(v.days)}</span>}
                            {dirty && !open && <span className="tone-warning">有没保存的修改</span>}
                        </span>
                    </span>
                    <span className="shrink-0 text-end tabular">
                        {v.score === null ? (
                            <span className="text-xs text-[var(--text-muted)]">没有评价</span>
                        ) : (
                            <>
                                <span className="block text-sm font-medium">{v.score.toFixed(1)}</span>
                                <span className="mt-0.5 block text-xs text-[var(--text-muted)]">{v.count} 条</span>
                            </>
                        )}
                    </span>
                    <ChevronDown size={18} className={`chev shrink-0 text-[var(--text-muted)] ${open ? 'rotate-180' : ''}`} />
                </button>
                <div id={panel} className="disclosure disclosure-bleed" data-open={open} inert={!open}>
                    <div className="disclosure-inner">
                        {shown && (
                            <VendorForm
                                vendor={v}
                                code={code}
                                onDirty={setDirty}
                                onClose={fold}
                                onSaved={saved => {
                                    fold();
                                    onSaved(saved);
                                }}
                                onDeleted={() => onGone(v.id)}
                            />
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
});

export default function Vendors() {
    const { data, setData, error, again } = useLoad(load);
    const [q, setQ] = useState('');
    const [adding, setAdding] = useState<'one' | 'many' | null>(() => (forms.has('new') ? 'one' : table.text ? 'many' : null));
    const one = useKept(adding === 'one');
    const many = useKept(adding === 'many');
    const [fresh, setFresh] = useState(NONE);
    const [gone, setGone] = useState(NONE);
    const top = useRef<HTMLElement>(null);
    const later = useRef(new Set<ReturnType<typeof setTimeout>>());
    useEffect(() => () => later.current.forEach(clearTimeout), []);
    const after = (ms: number, then: () => void) => {
        const t = setTimeout(() => {
            later.current.delete(t);
            then();
        }, ms);
        later.current.add(t);
    };

    const mark = (ids: readonly number[]) => {
        setFresh(new Set(ids));
        after(MARK, () => setFresh(f => (ids.every(i => f.has(i)) ? NONE : f)));
    };
    const saved = useCallback((v: AdminVendor) => {
        setData(d => d && { ...d, vendors: d.vendors.map(x => (x.id === v.id ? v : x)) });
        mark([v.id]);
    }, []);
    const added = (vs: readonly AdminVendor[]) => {
        setData(d => d && { ...d, vendors: [...d.vendors, ...vs] });
        setQ('');
        mark(vs.map(v => v.id));
    };
    const remove = useCallback((id: number) => {
        setGone(g => new Set(g).add(id));
        after(reducedMotion() ? 0 : FOLD, () => {
            setData(d => d && { ...d, vendors: d.vendors.filter(v => v.id !== id) });
            setGone(g => new Set([...g].filter(x => x !== id)));
        });
    }, []);

    /** Those without a stall first, the newest at the top; then by the stall's number. */
    const order = useMemo(() => {
        if (!data) return [];
        const at = (v: AdminVendor): Stall | undefined => data.stalls.get(v.id);
        return [...data.vendors].sort((a, b) => {
            const [s, t] = [at(a), at(b)];
            return s && t ? byCode(s, t) : s ? 1 : t ? -1 : b.id - a.id;
        });
    }, [data]);
    const needle = q.trim().toLowerCase();
    const found = useMemo(() => {
        if (!needle || !data) return order;
        const has = (s: string | undefined) => s?.toLowerCase().includes(needle);
        return order.filter(v => has(v.name) || has(data.stalls.get(v.id)?.code) || has(kindOf(v.kind).name) || v.dishes.some(d => has(d.name)));
    }, [order, needle, data]);

    const here = order.filter(v => !gone.has(v.id));
    const without = here.filter(v => !data?.stalls.has(v.id)).length;
    const toggle = (what: 'one' | 'many') => {
        setAdding(a => (a === what ? null : what));
        bring(top.current);
    };
    const close = () => {
        setAdding(null);
        bring(top.current);
    };

    return (
        <>
            <Head
                at={top}
                title="摊主"
                actions={
                    data && (
                        <>
                            <button type="button" className="btn-primary tap-target" aria-expanded={adding === 'one'} onClick={() => toggle('one')}>
                                添加摊主
                            </button>
                            <button type="button" className="btn-secondary tap-target" aria-expanded={adding === 'many'} onClick={() => toggle('many')}>
                                批量添加
                            </button>
                        </>
                    )
                }
            >
                {data && <Roll text={here.length ? `${here.length} 个摊主${without ? `，${without} 个还没有摊位` : ''}` : '还没有摊主'} />}
            </Head>
            {error && <Failed words={error} again={again} />}
            {!data && !error && <Waiting />}
            {data && (
                <>
                    <div className="disclosure disclosure-bleed" data-open={adding === 'one'} inert={adding !== 'one'}>
                        <div className="disclosure-inner">
                            {one && (
                                <div className="admin-new">
                                    <VendorForm
                                        vendor={null}
                                        onClose={close}
                                        onSaved={v => {
                                            close();
                                            added([v]);
                                        }}
                                    />
                                </div>
                            )}
                        </div>
                    </div>
                    <div className="disclosure disclosure-bleed" data-open={adding === 'many'} inert={adding !== 'many'}>
                        <div className="disclosure-inner">
                            {many && (
                                <div className="admin-new">
                                    <BulkAdd names={new Set(data.vendors.map(v => v.name))} onAdded={added} onClose={close} />
                                </div>
                            )}
                        </div>
                    </div>
                    {data.vendors.length > 0 && (
                        <>
                            <SearchField value={q} onChange={setQ} label="搜索摊主" placeholder="搜索名称、菜品或摊位号" />
                            {found.length > 0 ? (
                                <div className="settings-section mt-2">
                                    {found.map(v => (
                                        <Row key={v.id} v={v} code={data.stalls.get(v.id)?.code} fresh={fresh.has(v.id)} gone={gone.has(v.id)} onSaved={saved} onGone={remove} />
                                    ))}
                                </div>
                            ) : (
                                <p className="py-6 text-sm text-[var(--text-muted)]">没有找到“{q.trim()}”。</p>
                            )}
                        </>
                    )}
                </>
            )}
        </>
    );
}
