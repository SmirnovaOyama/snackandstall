import { useContext, useEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Expand, Minus, Plus } from '../../components/icons';
import { KindMark } from '../../components/KindMark.tsx';
import { Roll } from '../../components/RollText.tsx';
import Segmented from '../../components/Segmented.tsx';
import { useElementSize } from '../../hooks/useElementSize.ts';
import { MapCanvas } from '../../map/MapCanvas.tsx';
import type { Insets } from '../../map/types.ts';
import { SignedIn } from '../parts.tsx';
import { theDesk, type Desk, type Mode, type Size } from './desk.ts';
import './editor.css';
import { Inspector } from './Inspector.tsx';
import { GlyphButton, Island } from './parts.tsx';
import { Status } from './Status.tsx';
import { Tools } from './Tools.tsx';
import { Vendors } from './Vendors.tsx';
import { useWatched } from './watch.ts';

const MODES = [
    { id: 'draw', label: '画地图' },
    { id: 'assign', label: '分配摊位' },
] as const;

const sizeOf = (width: number): Size => (width && width < 640 ? 'narrow' : width && width < 1000 ? 'middle' : 'wide');
/** What the islands cover. The room for the inspector is kept whether it's open or not: the map mustn't shift each time something is chosen. */
function insetsOf(size: Size, mode: Mode, height: number): Insets {
    if (size === 'wide') return { top: 76, left: mode === 'draw' ? 240 : 304, right: 344, bottom: 12 };
    if (size === 'middle') return mode === 'draw' ? { top: 76, left: 12, right: 12, bottom: 92 } : { top: 76, left: 280, right: 12, bottom: 12 };
    return { top: 128, left: 12, right: 12, bottom: mode === 'draw' ? 280 : Math.round(height * 0.42) + 24 };
}

/** Beside the hand while it draws: how many, how big. */
function HandLabel({ desk }: { desk: Desk }) {
    const { label } = desk;
    useWatched(label);
    const last = useRef('');
    if (label.text !== null) last.current = label.text;
    return (
        <div ref={label.on} className="ed-label tabular" data-on={label.text !== null} aria-hidden="true">
            <Roll key={label.turn} text={last.current} follow />
        </div>
    );
}

/** Whoever is on their way between the list and the map. In the window, over everything. */
function Carried({ desk }: { desk: Desk }) {
    const { flights } = desk;
    useWatched(flights);
    return createPortal(
        flights.chips.map(chip => {
            const vendor = desk.vendor(chip.vendor);
            return (
                vendor && (
                    <div key={chip.key} ref={el => flights.show(chip, el)} className="ed-chip" data-phase={chip.phase} aria-hidden="true">
                        <KindMark kind={vendor.kind} size={28} />
                        <span>{vendor.name}</span>
                    </div>
                )
            );
        }),
        document.body,
    );
}

/** Nothing on the map yet: how to begin. The map can be drawn on right through it. */
function Empty({ desk }: { desk: Desk }) {
    useWatched(desk.draft);
    useWatched(desk.save);
    if (desk.ready !== 'ready' || desk.draft.doc.items.length) return null;
    const { errand, trouble } = desk;
    return (
        <div className="ed-middle m-appear">
            <h2 className="text-xl font-semibold tracking-[-0.015em]">地图还是空的</h2>
            {desk.mode === 'draw' ? (
                <>
                    <p className="text-sm text-[var(--text-muted)]">选“摊位”，在地图上按住拖动，就能画出一排。</p>
                    <div className="flex gap-2 pt-2">
                        <button type="button" className="btn-tonal tap-target" onClick={() => desk.use('stall')}>
                            画摊位
                        </button>
                        {/* The server puts it only where nothing has been published yet. */}
                        {desk.save.facts.publishedAt === null && (
                            <button type="button" className="btn-secondary tap-target" disabled={errand !== null} onClick={() => void desk.addSample()}>
                                放入示例
                            </button>
                        )}
                    </div>
                </>
            ) : (
                <>
                    <p className="text-sm text-[var(--text-muted)]">先画出摊位，再分配摊主。</p>
                    <div className="pt-2">
                        <button type="button" className="btn-tonal tap-target" onClick={() => desk.setMode('draw')}>
                            画地图
                        </button>
                    </div>
                </>
            )}
            {trouble?.of === 'sample' && (
                <p className="field-hint is-error" role="alert">
                    {trouble.why}
                </p>
            )}
        </div>
    );
}

/** Where the admin draws the map and gives each stall its holder. Fills whatever it's put in. */
export default function Editor() {
    const desk = theDesk();
    useWatched(desk);
    const [root, setRoot] = useState<HTMLDivElement | null>(null);
    const ground = useRef<HTMLDivElement>(null);
    const { width, height } = useElementSize(root);
    const { mode, ready } = desk;
    const size = sizeOf(width);
    const insets = insetsOf(size, mode, height);

    // Signed out in the middle: the way in is shown over the editor, and what wasn't saved goes out once back in.
    const { expired, since } = useContext(SignedIn);
    useEffect(() => {
        desk.onExpired = expired;
        return () => {
            desk.onExpired = null;
        };
    }, [desk, expired]);
    useEffect(() => {
        void desk.load();
    }, [desk, since]);

    useEffect(() => {
        desk.size = size;
        if (width) desk.setInsets(insets);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [desk, size, width, insets.top, insets.right, insets.bottom, insets.left]);

    useEffect(() => {
        const take = (e: KeyboardEvent, was: boolean) => {
            if (!was) return;
            e.preventDefault();
            e.stopPropagation();
        };
        const down = (e: KeyboardEvent) => {
            if (e.key === 'Tab') ground.current!.dataset.tabbed = '';
            take(e, desk.key(e));
        };
        const up = (e: KeyboardEvent) => take(e, desk.keyUp(e));
        const leaving = (e: BeforeUnloadEvent) => {
            if (!desk.save.unsaved) return;
            void desk.save.flush();
            e.preventDefault();
        };
        const seen = () => {
            if (document.visibilityState === 'hidden' && desk.save.state === 'saving') void desk.save.flush();
        };
        const online = () => {
            if (desk.save.state === 'failed') void desk.save.flush();
        };
        const blur = () => desk.hold(false);
        window.addEventListener('keydown', down, true);
        window.addEventListener('keyup', up, true);
        window.addEventListener('beforeunload', leaving);
        document.addEventListener('visibilitychange', seen);
        window.addEventListener('online', online);
        window.addEventListener('blur', blur);
        return () => {
            window.removeEventListener('keydown', down, true);
            window.removeEventListener('keyup', up, true);
            window.removeEventListener('beforeunload', leaving);
            document.removeEventListener('visibilitychange', seen);
            window.removeEventListener('online', online);
            window.removeEventListener('blur', blur);
            void desk.save.flush();
        };
    }, [desk]);

    return (
        <div
            ref={setRoot}
            className="ed"
            data-size={size}
            data-mode={mode}
            data-carrying={desk.carry !== null || undefined}
            style={{ '--l': `${insets.left}px`, '--r': `${insets.right}px`, '--t': `${insets.top}px`, '--b': `${insets.bottom}px` } as CSSProperties}
        >
            <div ref={ground} className="ed-map" onPointerDownCapture={e => delete e.currentTarget.dataset.tabbed} onPointerLeave={() => desk.leave()}>
                <MapCanvas
                    label="地图"
                    onReady={stage => {
                        desk.attach(stage, ground.current!);
                        return () => desk.detach(stage);
                    }}
                />
            </div>
            {ready === 'failed' && (
                <div className="ed-middle m-appear" role="alert">
                    <p className="text-sm">{desk.why}</p>
                    <button type="button" className="btn-secondary tap-target" onClick={() => void desk.load()}>
                        重试
                    </button>
                </div>
            )}
            {ready === 'ready' && (
                <>
                    <Empty desk={desk} />
                    <Island className="ed-modes">
                        <Segmented options={MODES} value={mode} onChange={m => desk.setMode(m)} aria-label="模式" />
                    </Island>
                    <Tools desk={desk} open={mode === 'draw'} size={size} />
                    <Vendors desk={desk} open={mode === 'assign'} size={size} />
                    <div className="ed-side">
                        <Status desk={desk} />
                        <Inspector desk={desk} size={size} />
                    </div>
                    <Island className="ed-zoom" role="group" aria-label="缩放">
                        <GlyphButton icon={<Minus size={20} />} label="缩小" onClick={() => desk.stage.zoomBy(0.5)} />
                        <GlyphButton icon={<Plus size={20} />} label="放大" onClick={() => desk.stage.zoomBy(2)} />
                        <GlyphButton icon={<Expand size={20} />} label="看全图" onClick={() => desk.fit()} />
                    </Island>
                    <HandLabel desk={desk} />
                    <Carried desk={desk} />
                </>
            )}
        </div>
    );
}
