// What's chosen, and what can be done with it.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Trash } from '../../components/icons';
import { KindMark } from '../../components/KindMark.tsx';
import { Roll } from '../../components/RollText.tsx';
import { currentInputMode } from '../../lib/inputMode.ts';
import { kindOf } from '../../shared/kinds.ts';
import { codeOf, isStall, MARK_NAMES, type Area, type Item, type Mark, type Road, type Stall } from '../../shared/map.ts';
import { hoursText } from '../../shared/time.ts';
import type { Desk, Size } from './desk.ts';
import { boxAround } from './grips.ts';
import { Chips, Fold, GlyphButton, GlyphChoice, Island, NumberField, TextField } from './parts.tsx';
import { numbered, offered, rowGap, runsBack, runsDown, spaced, taken } from './rows.ts';
import { cm, degrees, pick, put, restack, sameCodes, spin } from './shape.ts';
import { away } from './snap.ts';
import { AREAS, MARKS } from './Tools.tsx';
import { useWatched } from './watch.ts';
import { codeSpan } from './words.ts';

/** The one value they all have, or null. */
const shared = <T,>(all: readonly T[]): T | null => (all.length && all.every(v => v === all[0]) ? all[0]! : null);

function Panel({ title, actions, children }: { title: ReactNode; actions?: ReactNode; children?: ReactNode }) {
    return (
        <>
            <header className="flex min-h-9 items-center justify-between gap-3">
                <h2 className="text-sm font-semibold">{title}</h2>
                {actions && <div className="-me-2 flex items-center">{actions}</div>}
            </header>
            {children && <div className="ed-panel">{children}</div>}
        </>
    );
}
const CopyAndDelete = ({ desk }: { desk: Desk }) => (
    <>
        <GlyphButton glyph="duplicate" label="复制" onClick={() => desk.duplicate()} />
        <GlyphButton icon={<Trash size={20} />} label="删除" onClick={() => desk.remove()} />
    </>
);

/** Width, depth and angle, of one or of several. A new angle turns several of them about their middle, as the handle does. */
function Size({ desk, items, depth }: { desk: Desk; items: readonly (Stall | Area)[]; depth: string }) {
    const { doc } = desk.draft;
    const ids = items.map(i => i.id).join();
    const change = (name: string, to: (i: Stall | Area) => Stall | Area, stepped: boolean) => desk.draft.change(put(doc, items.map(to)), { key: stepped ? `${name}:${ids}` : undefined });
    const r = shared(items.map(i => i.r));
    const turnTo = (deg: number, stepped: boolean) => {
        const about = items.length > 1 && r !== null ? boxAround(items)! : null;
        change('r', i => (about ? spin(i, about, away(deg, r!)) : { ...i, r: degrees(deg) }), stepped);
    };
    return (
        <div className="grid grid-cols-3 gap-4">
            <NumberField label="宽" unit="米" value={shared(items.map(i => i.w))} onChange={(w, s) => change('w', i => ({ ...i, w: cm(w) }), s)} />
            <NumberField label={depth} unit="米" value={shared(items.map(i => i.h))} onChange={(h, s) => change('h', i => ({ ...i, h: cm(h) }), s)} />
            <NumberField label="角度" unit="°" turns step={1} value={r} onChange={turnTo} />
        </div>
    );
}

function OneStall({ desk, stall }: { desk: Desk; stall: Stall }) {
    const { doc } = desk.draft;
    const vendor = stall.vendor === null ? undefined : desk.vendor(stall.vendor);
    const twice = stall.code !== '' && sameCodes(doc).has(stall.code);
    return (
        <Panel title="摊位" actions={<CopyAndDelete desk={desk} />}>
            <TextField
                label="编号"
                max={12}
                value={stall.code}
                wrong={twice ? `还有别的摊位也叫 ${stall.code}。` : undefined}
                onChange={code => desk.draft.change(put(doc, [{ ...stall, code }]), { key: `code:${stall.id}` })}
            />
            <Size desk={desk} items={[stall]} depth="深" />
            <div className="ed-field">
                <span className="field-label">摊主</span>
                <div className="mt-2 flex min-h-7 items-center gap-2.5 text-sm">
                    {vendor ? (
                        <>
                            <KindMark kind={vendor.kind} size={28} />
                            <span className="truncate">{vendor.name}</span>
                        </>
                    ) : (
                        <span className="text-[var(--text-muted)]">还没有分配</span>
                    )}
                </div>
            </div>
        </Panel>
    );
}

/** New numbers for several stalls, in the order one walks past them. */
function Renumber({ desk, stalls }: { desk: Desk; stalls: readonly Stall[] }) {
    const [open, setOpen] = useState(false);
    return (
        <div className="ed-more">
            <button type="button" className="ed-fold-button" aria-expanded={open} onClick={() => setOpen(o => !o)}>
                <span className="flex-1">重新编号</span>
                <ChevronDown size={18} className={`chev text-[var(--text-muted)] ${open ? 'rotate-180' : ''}`} />
            </button>
            <Fold open={open}>
                <RenumberForm desk={desk} stalls={stalls} done={() => setOpen(false)} />
            </Fold>
        </div>
    );
}
function RenumberForm({ desk, stalls, done }: { desk: Desk; stalls: readonly Stall[]; done: () => void }) {
    const [{ prefix, first }, setStart] = useState(() => offered(stalls));
    const [back, setBack] = useState(() => runsBack(stalls));
    const { doc } = desk.draft;
    const fresh = numbered(stalls, prefix, first, back);
    const clash = taken(doc, fresh);
    const down = runsDown(stalls);
    return (
        <div className="ed-panel pb-1">
            <div className="grid grid-cols-2 gap-4">
                <TextField label="前缀" max={8} value={prefix} onChange={p => setStart(s => ({ ...s, prefix: p.trim() }))} />
                <NumberField label="起始号" whole step={1} min={1} max={9999} value={first} onChange={n => setStart(s => ({ ...s, first: n }))} />
            </div>
            <Chips
                label="方向"
                options={[
                    { id: 'on', name: down ? '从上往下' : '从左往右' },
                    { id: 'back', name: down ? '从下往上' : '从右往左' },
                ]}
                value={back ? 'back' : 'on'}
                onChange={v => setBack(v === 'back')}
            />
            <div className="flex items-center justify-between gap-3">
                <p className={`text-xs tabular ${clash.length ? 'text-[var(--danger)]' : 'text-[var(--text-muted)]'}`}>
                    {clash.length ? `${clash[0]} 已经用在别的摊位上。` : <Roll text={codeSpan([codeOf(prefix, first), codeOf(prefix, first + stalls.length - 1)])} />}
                </p>
                <button
                    type="button"
                    className="btn-tonal btn-sm tap-target shrink-0"
                    onClick={() => {
                        desk.draft.change(put(doc, fresh));
                        done();
                    }}
                >
                    编号
                </button>
            </div>
        </div>
    );
}

function SomeStalls({ desk, stalls }: { desk: Desk; stalls: readonly Stall[] }) {
    const { doc } = desk.draft;
    const row = rowGap(stalls);
    const ids = desk.draft.chosen.join();
    return (
        <Panel title={<Roll text={`${stalls.length} 个摊位`} />} actions={<CopyAndDelete desk={desk} />}>
            <Size desk={desk} items={stalls} depth="深" />
            {row && (
                <div className="grid grid-cols-3 items-end gap-4">
                    <NumberField label="间距" unit="米" min={-50} max={50} value={row.gap} onChange={(gap, s) => desk.draft.change(put(doc, spaced(stalls, gap)), { key: s ? `gap:${ids}` : undefined })} />
                    <button type="button" className="btn-secondary btn-sm tap-target mb-1 justify-self-start" onClick={() => desk.draft.change(put(doc, spaced(stalls)))}>
                        排整齐
                    </button>
                </div>
            )}
            <Renumber desk={desk} stalls={stalls} key={ids} />
        </Panel>
    );
}

function OneArea({ desk, area }: { desk: Desk; area: Area }) {
    const { doc } = desk.draft;
    return (
        <Panel title="区域" actions={<CopyAndDelete desk={desk} />}>
            <Chips label="种类" options={AREAS} value={area.kind} onChange={kind => desk.draft.change(put(doc, [{ ...area, kind }]))} />
            <TextField label="名称" max={40} value={area.name} placeholder="可以不填" onChange={name => desk.draft.change(put(doc, [{ ...area, name }]), { key: `name:${area.id}` })} />
            <Size desk={desk} items={[area]} depth="长" />
            <div className="flex gap-2">
                <button type="button" className="btn-secondary btn-sm tap-target" onClick={() => desk.draft.change(restack(doc, area.id, 'over'))}>
                    移到上层
                </button>
                <button type="button" className="btn-secondary btn-sm tap-target" onClick={() => desk.draft.change(restack(doc, area.id, 'under'))}>
                    移到下层
                </button>
            </div>
        </Panel>
    );
}
function OneRoad({ desk, road }: { desk: Desk; road: Road }) {
    const { doc } = desk.draft;
    return (
        <Panel title="道路" actions={<CopyAndDelete desk={desk} />}>
            <TextField label="路名" max={40} value={road.name} placeholder="可以不填" onChange={name => desk.draft.change(put(doc, [{ ...road, name }]), { key: `name:${road.id}` })} />
            <div className="grid grid-cols-3 gap-4">
                <NumberField label="路宽" unit="米" max={200} value={road.width} onChange={(width, s) => desk.draft.change(put(doc, [{ ...road, width }]), { key: s ? `width:${road.id}` : undefined })} />
            </div>
            <p className="field-hint">拖动圆点改变路线，拖动小圆点加一个弯。拖到相邻的点上，两个点会合成一个。</p>
        </Panel>
    );
}
function OneMark({ desk, mark }: { desk: Desk; mark: Mark }) {
    const { doc } = desk.draft;
    return (
        <Panel title="设施" actions={<CopyAndDelete desk={desk} />}>
            <GlyphChoice label="种类" options={MARKS} value={mark.kind} onChange={kind => desk.draft.change(put(doc, [{ ...mark, kind }]))} />
            <TextField label="名称" max={40} value={mark.name} placeholder={MARK_NAMES[mark.kind]} onChange={name => desk.draft.change(put(doc, [{ ...mark, name }]), { key: `name:${mark.id}` })} />
        </Panel>
    );
}

function Drawing({ desk, items }: { desk: Desk; items: readonly Item[] }): ReactNode {
    const { doc } = desk.draft;
    const one = items.length === 1 ? items[0]! : null;
    if (one?.t === 'stall') return <OneStall desk={desk} stall={one} />;
    if (one?.t === 'area') return <OneArea desk={desk} area={one} />;
    if (one?.t === 'road') return <OneRoad desk={desk} road={one} />;
    if (one?.t === 'mark') return <OneMark desk={desk} mark={one} />;
    if (one?.t === 'text') {
        return (
            <Panel title="文字" actions={<CopyAndDelete desk={desk} />}>
                <TextField label="内容" max={60} value={one.text} onChange={text => desk.draft.change(put(doc, [{ ...one, text }]), { key: `text:${one.id}` })} />
            </Panel>
        );
    }
    const stalls = items.filter(isStall);
    if (stalls.length === items.length) return <SomeStalls desk={desk} stalls={stalls} />;
    return <Panel title={<Roll text={`${items.length} 个对象`} />} actions={<CopyAndDelete desk={desk} />} />;
}

// ── assigning ────────────────────────────────────────────────────────────

function OneAssigned({ desk, stall }: { desk: Desk; stall: Stall }) {
    const vendor = stall.vendor === null ? undefined : desk.vendor(stall.vendor);
    const asking = desk.asking === stall.id;
    return (
        <Panel title={<Roll text={stall.code || '没有编号的摊位'} />}>
            {vendor ? (
                <>
                    <div className="flex items-center gap-2.5">
                        <KindMark kind={vendor.kind} size={28} />
                        <div className="min-w-0">
                            <div className="truncate text-sm font-medium">{vendor.name}</div>
                            <div className="tabular text-xs text-[var(--text-muted)]">
                                {kindOf(vendor.kind).name} {hoursText(vendor)}
                            </div>
                        </div>
                    </div>
                    <div>
                        <div className="flex gap-2">
                            <button type="button" className={`${asking ? 'btn-tonal' : 'btn-secondary'} btn-sm tap-target`} aria-pressed={asking} onClick={() => desk.ask(stall.id)}>
                                换人
                            </button>
                            <button type="button" className="btn-secondary btn-sm tap-target" onClick={() => desk.vacate([stall.id])}>
                                空出来
                            </button>
                        </div>
                        <Fold open={asking}>
                            <p className="field-hint pt-2">在名单里点一个摊主，就会换到这里。</p>
                        </Fold>
                    </div>
                </>
            ) : (
                <>
                    <p className="text-sm text-[var(--text-muted)]">还没有分配</p>
                    <p className="field-hint">在名单里点一个摊主，就会安排到这里。</p>
                </>
            )}
        </Panel>
    );
}
function SomeAssigned({ desk, stalls }: { desk: Desk; stalls: readonly Stall[] }) {
    const empty = stalls.filter(s => s.vendor === null).length;
    const pairs = desk.pairs().length;
    return (
        <Panel title={<Roll text={`${stalls.length} 个摊位`} />}>
            <p className="tabular text-sm text-[var(--text-muted)]">
                <Roll text={empty ? `其中 ${empty} 个空着` : '都已经分配'} />
            </p>
            {empty > 0 && (
                <div>
                    <button type="button" className="btn-primary tap-target" disabled={!pairs} onClick={() => desk.fill()}>
                        {pairs ? `依次分配 ${pairs} 个摊主` : '依次分配'}
                    </button>
                    <p className="field-hint pt-2">{pairs ? '按编号从小到大，从名单最上面的摊主开始。' : '名单里没有未分配的摊主。'}</p>
                </div>
            )}
            {empty < stalls.length && (
                <button type="button" className="btn-secondary btn-sm tap-target self-start" onClick={() => desk.vacate(stalls.map(s => s.id))}>
                    全部空出来
                </button>
            )}
        </Panel>
    );
}

export function Inspector({ desk, size }: { desk: Desk; size: Size }) {
    useWatched(desk.draft);
    const box = useRef<HTMLDivElement>(null);
    const { doc, chosen } = desk.draft;
    const all = pick(doc, chosen);
    const stalls = all.filter(isStall);
    const drawing = desk.mode === 'draw';
    // A phone has room for the list or for this: the list, while a stall waits for someone.
    const listed = !drawing && size === 'narrow' && desk.waiting() !== null;

    // Asked for by the map (a text just put down, a double click): the cursor goes to the first field.
    const { edits } = desk;
    useEffect(() => {
        if (!edits) return;
        // After a tap the browser still sends a mouse's events to the map, which would take the cursor away again.
        const wait = setTimeout(
            () => {
                const field = box.current?.querySelector<HTMLInputElement>('[data-first]');
                field?.focus();
                field?.select();
            },
            currentInputMode() === 'touch' ? 90 : 0,
        );
        return () => clearTimeout(wait);
    }, [edits]);
    useEffect(() => {
        // Once the island is where it opens.
        const frame = requestAnimationFrame(() => desk.reveal());
        return () => cancelAnimationFrame(frame);
    }, [desk, chosen]);
    // A text with nothing in it can't be seen or found again: once let go of, it goes.
    useEffect(() => desk.dropBlank(), [desk, doc, chosen]);

    return (
        <Island ref={box} open={(drawing ? all : stalls).length > 0 && !desk.carry && !listed} className="ed-inspector" role="region" aria-label="选中的内容">
            {drawing ? <Drawing desk={desk} items={all} /> : stalls.length === 1 ? <OneAssigned desk={desk} stall={stalls[0]!} /> : <SomeAssigned desk={desk} stalls={stalls} />}
        </Island>
    );
}
