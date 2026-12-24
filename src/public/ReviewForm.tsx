import { useId, useState } from 'react';
import { api, Refused } from '../lib/api.ts';
import type { Dish, Review, ReviewResult } from '../shared/api.ts';
import { yuan } from './format.ts';
import { ScoreRail } from './ScoreRail.tsx';
import { sentence } from './useStreet.ts';

/** What is being written, kept by the page so that folding the form away loses nothing. */
export interface Draft {
    score: number | null;
    spent: string;
    dishes: readonly string[];
    body: string;
    name: string;
}
export const draftOf = (r: Review | null): Draft =>
    r ? { score: r.score / 2, spent: r.spent === null ? '' : yuan(r.spent), dishes: r.dishes, body: r.body, name: r.name } : { score: null, spent: '', dishes: [], body: '', name: '' };

/** Reads 15, 15.5, ¥15 or 15 元 as fen; null for nothing, undefined for anything else. */
function readYuan(s: string): number | null | undefined {
    if (!s.trim()) return null;
    const m = /^\s*[¥￥]?\s*(\d{1,4}(?:[.．]\d{1,2})?)\s*元?\s*$/.exec(s);
    return m ? Math.round(Number(m[1]!.replace('．', '.')) * 100) : undefined;
}

export function ReviewForm({
    vendor,
    dishes,
    mine,
    draft,
    onDraft,
    onSaved,
    onDeleted,
}: {
    vendor: number;
    dishes: readonly Dish[];
    /** The review being changed; null while a first one is written. */
    mine: Review | null;
    draft: Draft;
    onDraft: (d: Draft) => void;
    onSaved: (r: ReviewResult) => void;
    onDeleted: (r: ReviewResult) => void;
}) {
    const id = useId();
    const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
    const [asking, setAsking] = useState(false);
    const [refused, setRefused] = useState<{ why: string; field?: string } | null>(null);
    const set = (d: Partial<Draft>) => {
        setRefused(null);
        onDraft({ ...draft, ...d });
    };

    const run = async (what: 'save' | 'delete', call: () => Promise<ReviewResult>, done: (r: ReviewResult) => void) => {
        if (busy) return;
        setBusy(what);
        setRefused(null);
        try {
            done(await call());
        } catch (e) {
            setRefused({ why: sentence(e), field: e instanceof Refused ? e.field : undefined });
        }
        setBusy(null);
    };
    const publish = () => {
        const spent = readYuan(draft.spent);
        if (draft.score === null) return setRefused({ why: '请先选择评分。', field: 'score' });
        if (spent === undefined) return setRefused({ why: '人均消费请填写数字，例如 15。', field: 'spent' });
        const review = { score: draft.score * 2, spent, dishes: [...draft.dishes], name: draft.name.trim(), body: draft.body.trim() };
        void run('save', () => api.saveReview(vendor, review), onSaved);
    };
    const wrong = (field: string) => refused?.field === field || undefined;

    return (
        <form
            className="review-form"
            noValidate
            onSubmit={e => {
                e.preventDefault();
                publish();
            }}
        >
            <ScoreRail value={draft.score} onPick={score => set({ score })} />
            <div>
                <label className="field-label" htmlFor={`${id}-spent`}>
                    人均消费（选填）
                </label>
                <div className="relative">
                    <input
                        id={`${id}-spent`}
                        className={`input-base pe-8 ${draft.spent ? 'is-inked' : ''}`}
                        inputMode="decimal"
                        autoComplete="off"
                        maxLength={10}
                        value={draft.spent}
                        aria-invalid={wrong('spent')}
                        onChange={e => set({ spent: e.target.value })}
                    />
                    <span className="pointer-events-none absolute end-0 top-2.5 text-sm text-muted">元</span>
                </div>
            </div>
            {dishes.length > 0 && (
                <div role="group" aria-labelledby={`${id}-dishes`}>
                    <p id={`${id}-dishes`} className="field-label">
                        推荐的菜（选填）
                    </p>
                    <div className="mt-2.5 flex flex-wrap gap-2 pointer-coarse:gap-y-3">
                        {dishes.map(d => {
                            const on = draft.dishes.includes(d.id);
                            return (
                                <button
                                    key={d.id}
                                    type="button"
                                    className={`chip tap-target ${on ? 'chip-on' : 'chip-static'}`}
                                    aria-pressed={on}
                                    onClick={() => set({ dishes: on ? draft.dishes.filter(x => x !== d.id) : [...draft.dishes, d.id] })}
                                >
                                    {d.name}
                                </button>
                            );
                        })}
                    </div>
                </div>
            )}
            <div>
                <label className="field-label mb-2" htmlFor={`${id}-body`}>
                    评价内容（选填）
                </label>
                <textarea
                    id={`${id}-body`}
                    className="input-base review-body"
                    rows={3}
                    maxLength={500}
                    value={draft.body}
                    aria-invalid={wrong('body')}
                    onChange={e => set({ body: e.target.value })}
                />
            </div>
            <div>
                <label className="field-label" htmlFor={`${id}-name`}>
                    名字（选填）
                </label>
                <input
                    id={`${id}-name`}
                    className={`input-base ${draft.name ? 'is-inked' : ''}`}
                    autoComplete="nickname"
                    maxLength={16}
                    placeholder="匿名"
                    value={draft.name}
                    aria-invalid={wrong('name')}
                    onChange={e => set({ name: e.target.value })}
                />
            </div>
            <div>
                <div className="flex items-center gap-2">
                    <button type="submit" className="btn-primary tap-target" disabled={busy !== null}>
                        {busy === 'save' ? '正在发布' : '发布'}
                    </button>
                    {mine && (
                        <button type="button" className="btn-ghost tap-target ms-auto" aria-expanded={asking} disabled={busy !== null} onClick={() => setAsking(a => !a)}>
                            删除
                        </button>
                    )}
                </div>
                {refused && (
                    <p className="field-hint is-error m-appear" role="alert">
                        {refused.why}
                    </p>
                )}
                {mine && (
                    <div className="disclosure" data-open={asking} inert={!asking}>
                        <div className="disclosure-inner">
                            <div className="inline-prompt mt-3">
                                <div className="inline-prompt-text">
                                    <p className="inline-prompt-title">删除这条评价？</p>
                                    <p className="inline-prompt-message">删除后不能恢复。</p>
                                </div>
                                <div className="inline-prompt-actions">
                                    <button type="button" className="btn-secondary btn-sm tap-target" onClick={() => setAsking(false)}>
                                        取消
                                    </button>
                                    <button
                                        type="button"
                                        className="btn-danger btn-sm tap-target"
                                        disabled={busy !== null}
                                        onClick={() => void run('delete', () => api.deleteReview(vendor), onDeleted)}
                                    >
                                        删除
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </form>
    );
}
