// How the draft stands: one step back or on, whether it's saved, putting it
// back to what readers see, and publishing it. What needs a word unfolds below.
import { useState } from 'react';
import { Roll } from '../../components/RollText.tsx';
import Tick from '../../components/Tick.tsx';
import type { Desk } from './desk.ts';
import { Fold, GlyphButton, Island } from './parts.tsx';
import { useWatched } from './watch.ts';

function line(desk: Desk): string {
    const { save, errand } = desk;
    if (save.state === 'stale' || save.state === 'failed') return '没有保存';
    if (errand === 'publish') return '正在发布';
    if (errand === 'revert') return '正在恢复';
    if (errand) return '正在载入';
    if (save.state === 'saving') return '正在保存';
    return desk.fresh ? '已发布' : save.facts.savedAt === null ? '' : '已保存';
}

export function Status({ desk }: { desk: Desk }) {
    useWatched(desk.draft);
    useWatched(desk.save);
    const [asked, setAsked] = useState(false);
    const { save, draft, errand, trouble } = desk;
    const stuck = save.state === 'stale' || save.state === 'failed';
    const publishable = save.changed && save.state !== 'stale' && !errand;
    const revertable = publishable && save.facts.publishedAt !== null;
    const words = trouble && trouble.of !== 'sample' && !stuck ? trouble.why : null;
    const text = line(desk);
    return (
        <Island className="ed-status" role="region" aria-label="草稿">
            <div className="flex items-center">
                <GlyphButton glyph="undo" label="撤销" disabled={!draft.canUndo} onClick={() => desk.undo()} />
                <GlyphButton glyph="redo" label="重做" disabled={!draft.canRedo} onClick={() => desk.redo()} />
                <p className={`flex min-w-0 flex-1 items-center gap-1 ps-2 text-xs ${stuck ? 'text-[var(--danger)]' : 'text-[var(--text-muted)]'}`} role="status">
                    <Roll text={text} />
                    <Tick on={desk.fresh && text === '已发布'} size={15} />
                </p>
                <button type="button" className="btn-ghost tap-target" disabled={!revertable} aria-expanded={asked} onClick={() => setAsked(a => !a)}>
                    放弃修改
                </button>
                <button
                    type="button"
                    className="btn-primary btn-sm tap-target ms-1"
                    disabled={!publishable}
                    onClick={() => {
                        setAsked(false);
                        void desk.publish();
                    }}
                >
                    发布
                </button>
            </div>
            <Fold open={asked && revertable}>
                <div className="ed-ask">
                    <p className="text-sm">草稿会变回已经发布的地图。</p>
                    <div className="flex justify-end gap-2">
                        <button type="button" className="btn-secondary btn-sm tap-target" onClick={() => setAsked(false)}>
                            取消
                        </button>
                        <button
                            type="button"
                            className="btn-danger btn-sm tap-target"
                            onClick={() => {
                                setAsked(false);
                                void desk.revert();
                            }}
                        >
                            放弃修改
                        </button>
                    </div>
                </div>
            </Fold>
            <Fold open={save.state === 'stale'}>
                <div className="ed-ask" role="alert">
                    <p className="text-sm">{save.why}</p>
                    <p className="field-hint">在这里做的、还没保存的修改不会保留。</p>
                    <button type="button" className="btn-primary btn-sm tap-target self-end" disabled={errand !== null} onClick={() => void desk.latest()}>
                        载入最新的地图
                    </button>
                </div>
            </Fold>
            <Fold open={save.state === 'failed'}>
                <div className="ed-ask" role="alert">
                    <p className="text-sm">{save.why}</p>
                    <button type="button" className="btn-secondary btn-sm tap-target self-end" onClick={() => void save.flush()}>
                        重试
                    </button>
                </div>
            </Fold>
            <Fold open={words !== null}>
                <div className="ed-ask" role="alert">
                    <p className="text-sm">{words}</p>
                </div>
            </Fold>
        </Island>
    );
}
