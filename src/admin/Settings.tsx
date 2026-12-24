// 设置: the page's title, and the made-up street that can stand in for a real one.
import { useEffect, useRef, useState, type FormEvent } from 'react';
import Tick from '../components/Tick.tsx';
import { Roll } from '../components/RollText.tsx';
import { api, Refused } from '../lib/api.ts';
import type { AdminSettings } from '../shared/api.ts';
import { Failed, Head, useLoad, useSlow, useWords } from './parts.tsx';

const MAX_TITLE = 20;

function Title({ now, onSaved }: { now: string; onSaved: (s: AdminSettings) => void }) {
    const words = useWords();
    const [title, setTitle] = useState(now);
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    const [saved, setSaved] = useState(false);
    const slow = useSlow(busy);
    const field = useRef<HTMLInputElement>(null);
    useEffect(() => {
        if (!saved) return;
        const t = setTimeout(() => setSaved(false), 2400);
        return () => clearTimeout(t);
    }, [saved]);

    async function save(e: FormEvent) {
        e.preventDefault();
        if (busy) return;
        if (!title.trim()) {
            setError('请填写标题。');
            field.current?.focus();
            return;
        }
        if (title.trim() === now) return;
        setBusy(true);
        setError('');
        try {
            const s = await api.saveSettings({ title: title.trim() });
            onSaved(s);
            setTitle(s.title);
            setSaved(true);
        } catch (e) {
            setError(words(e));
            if (e instanceof Refused && e.field === 'title') field.current?.focus();
        }
        setBusy(false);
    }
    return (
        <form onSubmit={save} noValidate>
            <label className="field-label" htmlFor="admin-title">
                网页标题
            </label>
            <div className="flex items-end gap-4">
                <input
                    ref={field}
                    id="admin-title"
                    className="input-base min-w-0 flex-1"
                    maxLength={MAX_TITLE}
                    autoComplete="off"
                    value={title}
                    aria-invalid={Boolean(error)}
                    aria-describedby="admin-title-hint"
                    onChange={e => {
                        setTitle(e.target.value);
                        setError('');
                        setSaved(false);
                    }}
                    onKeyDown={e => e.key === 'Escape' && !e.nativeEvent.isComposing && setTitle(now)}
                />
                <button type="submit" className="btn-primary tap-target" disabled={busy || title.trim() === now}>
                    {slow ? '正在保存' : '保存'}
                </button>
            </div>
            <p id="admin-title-hint" className={`field-hint flex items-center gap-1.5 ${error ? 'is-error' : ''}`} role={error ? 'alert' : 'status'}>
                {error || (saved ? '已保存' : '显示在网页的顶部和浏览器的标签上。')}
                <Tick on={saved && !error} size={14} />
            </p>
        </form>
    );
}

function Sample({ s, onChange }: { s: AdminSettings; onChange: (s: AdminSettings) => void }) {
    const words = useWords();
    const [asking, setAsking] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const slow = useSlow(busy);
    const ask = useRef<HTMLButtonElement>(null);
    const keep = useRef<HTMLButtonElement>(null);
    const some = s.sampleVendors > 0 || s.sampleReviews > 0;

    async function change(call: () => Promise<AdminSettings>) {
        if (busy) return;
        setBusy(true);
        setError('');
        try {
            onChange(await call());
        } catch (e) {
            setError(words(e));
        }
        setAsking(false);
        setBusy(false);
    }
    const leave = () => {
        setAsking(false);
        ask.current?.focus();
    };
    return (
        <section onKeyDown={e => e.key === 'Escape' && asking && leave()}>
            <h2 className="field-label">示例数据</h2>
            <div className="mt-2 flex items-start justify-between gap-x-6">
                <div className="min-w-0 pt-1.5">
                    <p className="text-sm tabular">
                        <Roll text={some ? `${s.sampleVendors} 个摊主，${s.sampleReviews} 条评价` : '现在没有示例数据'} />
                    </p>
                    <p className="field-hint">
                        {some ? '它们在网页上标着“示例”。' : '放入一张示例地图和上面的摊主、评价，直接发布到网页。只能放进空的地图。'}
                    </p>
                </div>
                {some ? (
                    <button
                        ref={ask}
                        type="button"
                        className="btn-secondary tap-target tone-danger shrink-0"
                        aria-expanded={asking}
                        onClick={() => {
                            setAsking(!asking);
                            if (!asking) requestAnimationFrame(() => keep.current?.focus({ preventScroll: true }));
                        }}
                    >
                        清除示例数据
                    </button>
                ) : (
                    <button type="button" className="btn-secondary tap-target shrink-0" disabled={busy} onClick={() => change(api.addSample)}>
                        {slow ? '正在放入' : '放入示例'}
                    </button>
                )}
            </div>
            {error && (
                <p className="field-hint is-error m-appear" role="alert">
                    {error}
                </p>
            )}
            <div className="disclosure" data-open={asking} inert={!asking}>
                <div className="disclosure-inner">
                    <div className="inline-prompt mt-4" role="group" aria-label="清除示例数据？">
                        <div className="inline-prompt-text">
                            <p className="inline-prompt-title">清除示例数据？</p>
                            <p className="inline-prompt-message">示例摊主和示例评价会全部删除，他们的摊位会空出来。没有改动过的示例地图也会一起清除。</p>
                        </div>
                        <div className="inline-prompt-actions">
                            <button ref={keep} type="button" className="btn-secondary btn-sm tap-target" onClick={leave}>
                                取消
                            </button>
                            <button type="button" className="btn-danger btn-sm tap-target" disabled={busy} onClick={() => change(api.clearSample)}>
                                {slow ? '正在清除' : '清除'}
                            </button>
                        </div>
                    </div>
                </div>
            </div>
        </section>
    );
}

export default function Settings() {
    const { data, setData, error, again } = useLoad(api.settings);
    return (
        <>
            <Head title="设置" />
            {error && <Failed words={error} again={again} />}
            {data && (
                <div className="m-appear flex flex-col gap-9">
                    <Title now={data.title} onSaved={setData} />
                    <Sample s={data} onChange={setData} />
                </div>
            )}
        </>
    );
}
