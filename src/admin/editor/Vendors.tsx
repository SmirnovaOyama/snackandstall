// The list to assign from: who has no stall yet, then who has one and which.
import { useContext, useEffect, useRef } from 'react';
import { KindMark } from '../../components/KindMark.tsx';
import { Roll } from '../../components/RollText.tsx';
import { SearchField } from '../../components/SearchField.tsx';
import { go } from '../../lib/router.ts';
import type { AdminVendor } from '../../shared/api.ts';
import type { Stall } from '../../shared/map.ts';
import type { Desk, Size } from './desk.ts';
import { Fold, FoldList, Ghost, Island } from './parts.tsx';
import { pressRow, wasDragged } from './rowdrag.ts';
import { Many } from './Tools.tsx';
import { useWatched } from './watch.ts';

function VendorRow({ desk, vendor, stall }: { desk: Desk; vendor: AdminVendor; stall?: Stall }) {
    const ghost = useContext(Ghost);
    const { id } = vendor;
    return (
        <button
            type="button"
            className="ed-vendor"
            aria-pressed={!ghost && desk.holding === id}
            data-away={(!ghost && desk.flights.away(id)) || undefined}
            onPointerDown={e => pressRow(desk, id, e.nativeEvent)}
            onClick={() => {
                if (!wasDragged()) desk.pickVendor(id);
            }}
            onPointerEnter={e => {
                if (e.pointerType === 'mouse' && stall) desk.point(stall.id);
            }}
            onPointerLeave={() => desk.point(null)}
        >
            <span
                className="ed-lead"
                ref={el => {
                    if (ghost || !el) return;
                    desk.leads.set(id, el);
                    return () => {
                        if (desk.leads.get(id) === el) desk.leads.delete(id);
                    };
                }}
            >
                <KindMark kind={vendor.kind} size={28} />
                <span className="truncate">{vendor.name}</span>
            </span>
            {stall && (
                <span className="tabular shrink-0 text-xs text-[var(--text-muted)]">
                    <Roll text={stall.code} />
                </span>
            )}
        </button>
    );
}

const Heading = ({ name, count }: { name: string; count: number }) => (
    <h3 className="group-heading tabular flex gap-2 px-3 pt-4 pb-1.5">
        {name} <Roll text={count} />
    </h3>
);

export function Vendors({ desk, open: assigning, size }: { desk: Desk; open: boolean; size: Size }) {
    useWatched(desk.draft);
    useWatched(desk.flights);
    const search = useRef<HTMLInputElement>(null);
    const scroller = useRef<HTMLDivElement>(null);
    const { free, placed } = desk.listed();
    const { holding, asking, carry, query, searches } = desk;
    const waiting = desk.waiting();
    // On a phone the inspector takes this place, unless it's here that the next step is.
    const open = assigning && (size !== 'narrow' || carry !== null || waiting !== null || !desk.chosenStalls().length);

    useEffect(() => {
        if (searches) search.current?.focus();
    }, [searches]);
    // Someone picked up by a finger: from here on it carries them, and the list stays where it is.
    useEffect(() => {
        const el = scroller.current;
        const still = (e: TouchEvent) => {
            if (desk.carry && e.cancelable) e.preventDefault();
        };
        el?.addEventListener('touchmove', still, { passive: false });
        return () => el?.removeEventListener('touchmove', still);
    }, [desk, open]);

    const held = holding === null ? undefined : desk.vendor(holding);
    const hint = carry?.from
        ? '放回名单里，摊位就空出来。'
        : held
          ? `点一个摊位，把“${held.name}”安排过去。`
          : waiting && asking
            ? `点一个摊主，换到 ${waiting.code}。`
            : waiting && size === 'narrow'
              ? `点一个摊主，安排到 ${waiting.code}。`
              : null;

    return (
        <Island
            open={open}
            className="ed-vendors"
            role="region"
            aria-label="摊主名单"
            data-takes={carry?.back || undefined}
            ref={el => {
                desk.list = el;
            }}
        >
            <div className="px-4 pt-2">
                <SearchField ref={search} value={query} onChange={q => desk.find(q)} placeholder="搜索摊主或编号" label="搜索摊主" />
                <Fold open={hint !== null}>
                    <p className="field-hint pb-1" role="status">
                        {hint}
                    </p>
                </Fold>
                <div className="ed-for-touch pt-3">
                    <Many desk={desk} />
                </div>
            </div>
            <div ref={scroller} className="ed-scroll">
                {desk.vendors.length === 0 ? (
                    <div className="flex flex-col items-start gap-3 px-3 py-4">
                        <p className="text-sm text-[var(--text-muted)]">还没有摊主。</p>
                        <button type="button" className="btn-secondary btn-sm tap-target" onClick={() => go('/admin/vendors')}>
                            去添加
                        </button>
                    </div>
                ) : query.trim() && !free.length && !placed.length ? (
                    <p className="px-3 py-4 text-sm text-[var(--text-muted)]">没有找到“{query.trim()}”。</p>
                ) : (
                    // What a search leaves is there at once: only assigning makes rows come and go.
                    <div key={query}>
                        <Heading name="未分配" count={free.length} />
                        <FoldList rows={free.map(v => ({ key: v.id, node: <VendorRow desk={desk} vendor={v} /> }))} />
                        {!free.length && !query && <p className="px-3 pb-2 text-sm text-[var(--text-muted)]">每个摊主都有摊位了。</p>}
                        <Heading name="已分配" count={placed.length} />
                        <FoldList rows={placed.map(p => ({ key: p.vendor.id, node: <VendorRow desk={desk} vendor={p.vendor} stall={p.stall} /> }))} />
                    </div>
                )}
            </div>
        </Island>
    );
}
