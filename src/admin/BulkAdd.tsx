// 批量添加: a table copied out of a spreadsheet, read as it's pasted. The lines
// that can be read are listed as they will be added; the others say why not.
import { useId, useMemo, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { api } from '../lib/api.ts';
import type { AdminVendor } from '../shared/api.ts';
import { KINDS, kindOf } from '../shared/kinds.ts';
import { hoursText } from '../shared/time.ts';
import { KindMark } from '../components/KindMark.tsx';
import { Roll } from '../components/RollText.tsx';
import { readTable, table, type Line } from './fields.ts';
import { useSlow, useWords } from './parts.tsx';

/** As many as the Worker takes at once. */
const MOST = 300;
const good = (l: Line): l is Extract<Line, { unread: string }> => l.vendor !== null;

export function BulkAdd({ names, onAdded, onClose }: { names: ReadonlySet<string>; onAdded: (vs: AdminVendor[]) => void; onClose: () => void }) {
    const id = useId();
    const words = useWords();
    const [text, setText] = useState(table.text);
    const [error, setError] = useState('');
    const [done, setDone] = useState(0);
    const [busy, setBusy] = useState(false);
    const slow = useSlow(busy);
    const lines = useMemo(() => readTable(text), [text]);
    const read = lines.filter(good);
    const bad = lines.filter(l => !good(l));
    const batch = read.slice(0, MOST);

    const type = (s: string) => {
        table.text = s;
        setText(s);
        setError('');
    };
    async function add() {
        if (busy || !batch.length) return;
        setBusy(true);
        setError('');
        try {
            const added = await api.addVendors(batch.map(l => l.vendor));
            // What couldn't be read stays, to be put right and added after.
            const rest = [...bad, ...read.slice(MOST)].sort((a, b) => a.n - b.n);
            type(rest.map(l => l.text).join('\n'));
            onAdded(added);
            setDone(rest.length ? added.length : 0);
            if (!rest.length) onClose();
        } catch (e) {
            setError(words(e));
        }
        setBusy(false);
    }
    const cancel = () => {
        table.text = '';
        onClose();
    };
    const keys = (e: KeyboardEvent) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
        } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void add();
    };

    return (
        <div className="admin-form" onKeyDown={keys}>
            <div>
                <label className="field-label" htmlFor={id}>
                    从表格里复制，粘贴到这里
                </label>
                <p className="field-hint mb-2.5" id={`${id}-hint`}>
                    每行一个摊主，依次是名称、种类、开始营业和收摊的时间，用制表符、逗号或空格隔开。种类写{KINDS.map(k => k.name).join('、')}中的一个。
                </p>
                <textarea
                    id={id}
                    className="input-base admin-table tabular"
                    rows={6}
                    wrap="off"
                    spellCheck={false}
                    autoFocus
                    aria-describedby={`${id}-hint`}
                    placeholder={'烤冷面\t饼类\t17:00\t23:00'}
                    value={text}
                    onChange={e => type(e.target.value)}
                />
            </div>
            <div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-3">
                    <button type="button" className="btn-primary tap-target" disabled={busy || !batch.length} onClick={add}>
                        {slow ? '正在添加' : batch.length ? <Roll text={`添加 ${batch.length} 个摊主`} /> : '添加摊主'}
                    </button>
                    <button type="button" className="btn-secondary tap-target" onClick={cancel}>
                        取消
                    </button>
                </div>
                {error && (
                    <p className="field-hint is-error m-appear" role="alert">
                        {error}
                    </p>
                )}
                {(done > 0 || read.length > MOST) && !error && (
                    <p className="field-hint m-appear" role="status">
                        {done > 0 ? `已经添加了 ${done} 个摊主，下面是剩下的。` : `一次最多添加 ${MOST} 个，剩下的 ${read.length - MOST} 个可以接着添加。`}
                    </p>
                )}
            </div>
            {bad.length > 0 && (
                <section>
                    <h2 className="group-heading tabular">
                        <Roll text={`${bad.length} 行读不出来`} />
                    </h2>
                    <ul className="settings-section mt-1">
                        {bad.map(l => (
                            <li key={l.n} className="flex items-baseline gap-3 py-2.5">
                                <span className="w-7 shrink-0 text-end text-xs text-[var(--text-muted)] tabular">{l.n}</span>
                                <span className="min-w-0 flex-1">
                                    <span className="block text-sm [overflow-wrap:anywhere]">{l.text.trim()}</span>
                                    <span className="mt-0.5 block text-xs text-[var(--danger)]">{'wrong' in l && l.wrong}</span>
                                </span>
                            </li>
                        ))}
                    </ul>
                </section>
            )}
            {read.length > 0 && (
                <section>
                    <h2 className="group-heading tabular">
                        <Roll text={`${read.length} 行可以添加`} />
                    </h2>
                    <ul className="settings-section mt-1" style={{ '--divider-inset': '2.15rem' } as CSSProperties}>
                        {read.map(l => (
                            <li key={l.n} className="flex items-center gap-3 py-2">
                                <KindMark kind={l.vendor.kind} size={28} />
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate text-sm">{l.vendor.name}</span>
                                    {(l.unread || names.has(l.vendor.name)) && (
                                        <span className="block text-xs text-[var(--text-muted)]">
                                            {[names.has(l.vendor.name) && '已经有同名的摊主。', l.unread && `“${l.unread}”没有用上。`].filter(Boolean).join('')}
                                        </span>
                                    )}
                                </span>
                                <span className="shrink-0 text-xs text-[var(--text-muted)]">{kindOf(l.vendor.kind).name}</span>
                                <span className="w-24 shrink-0 text-end text-xs text-[var(--text-muted)] tabular">{hoursText(l.vendor)}</span>
                            </li>
                        ))}
                    </ul>
                </section>
            )}
        </div>
    );
}
