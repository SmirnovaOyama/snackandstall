// A stall holder's form, unfolded under their row or under “添加摊主”. What's
// typed is kept until it is saved or cancelled, also while it is folded away.
import { useEffect, useId, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from 'react';
import { StreetIcon } from '../components/icons/StreetIcon.tsx';
import { RollText } from '../components/RollText.tsx';
import { api, Refused } from '../lib/api.ts';
import type { AdminVendor } from '../shared/api.ts';
import { KINDS } from '../shared/kinds.ts';
import { clock, DAY, daysText } from '../shared/time.ts';
import { Dishes } from './Dishes.tsx';
import { blank, fieldsOf, forms, LIMITS, NO_TIME, read, readHours, readTime, same, type Fields, type Wrong } from './fields.ts';
import { bring, useSlow, useWords } from './parts.tsx';

const WEEK = ['一', '二', '三', '四', '五', '六', '日'];

const Hint = ({ id, wrong, children }: { id: string; wrong?: string | undefined; children?: ReactNode }) =>
    wrong || children ? (
        <p id={id} className={`field-hint ${wrong ? 'is-error' : ''}`} role={wrong ? 'alert' : undefined}>
            {wrong || children}
        </p>
    ) : null;

/** How much more fits, once that is worth knowing. */
const room = (s: string, max: number): string | null => (max - s.length <= max / 5 ? `还可以写 ${Math.max(0, max - s.length)} 个字` : null);

/** Seven round switches. Pressing one and drawing the finger along sets the others the same way. */
function Days({ days, onChange, labelledBy }: { days: number; onChange: (days: number) => void; labelledBy: string }) {
    const paint = useRef<{ on: boolean; from: number; moved: boolean } | null>(null);
    const latest = useRef(days);
    latest.current = days;
    const set = (i: number, on: boolean) => {
        const next = on ? latest.current | (1 << i) : latest.current & ~(1 << i);
        if (next === latest.current) return;
        latest.current = next;
        onChange(next);
    };
    return (
        <div
            role="group"
            aria-labelledby={labelledBy}
            className="mt-2.5 flex touch-pan-y gap-1.5"
            onPointerMove={e => {
                const p = paint.current;
                if (!p || !e.buttons) return;
                const at = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-day]')?.dataset.day;
                if (at === undefined || (!p.moved && Number(at) === p.from)) return;
                p.moved = true;
                // Every day between, too, however fast the hand went.
                const [a, b] = [Math.min(p.from, Number(at)), Math.max(p.from, Number(at))];
                for (let i = a; i <= b; i++) set(i, p.on);
            }}
            // A press ends with its click, which comes straight after.
            onPointerUp={() => {
                const p = paint.current;
                setTimeout(() => paint.current === p && (paint.current = null));
            }}
        >
            {WEEK.map((name, i) => {
                const on = Boolean(days & (1 << i));
                return (
                    <button
                        key={name}
                        type="button"
                        data-day={i}
                        aria-pressed={on}
                        aria-label={`周${name}`}
                        className={`chip admin-day ${on ? 'chip-on' : 'chip-static'}`}
                        onPointerDown={() => (paint.current = { on: !on, from: i, moved: false })}
                        onClick={() => {
                            // The end of a stroke that came back to where it began is not a press.
                            if (!paint.current?.moved) set(i, !on);
                        }}
                    >
                        {name}
                    </button>
                );
            })}
        </div>
    );
}

export function VendorForm({
    vendor,
    code,
    onSaved,
    onClose,
    onDeleted,
    onDirty,
}: {
    /** Null for one being added. */
    vendor: AdminVendor | null;
    /** The number of the stall they stand at. */
    code?: string | undefined;
    onSaved: (v: AdminVendor) => void;
    onClose: () => void;
    onDeleted?: () => void;
    onDirty?: (dirty: boolean) => void;
}) {
    const key = vendor?.id ?? 'new';
    const uid = useId();
    const id = (name: string) => `${uid}-${name}`;
    const words = useWords();
    const root = useRef<HTMLFormElement>(null);
    const [first] = useState<Fields>(() => (vendor ? fieldsOf(vendor) : blank()));
    const [f, setF] = useState<Fields>(() => {
        const was = forms.get(key);
        return was ? { ...was, dishes: was.dishes.filter(d => !d.gone) } : first;
    });
    const [wrong, setWrong] = useState<Wrong>({});
    const [error, setError] = useState('');
    const [busy, setBusy] = useState<'save' | 'delete' | null>(null);
    const [asking, setAsking] = useState(false);
    const slow = useSlow(busy !== null);
    const keep = useRef<HTMLButtonElement>(null);
    const ask = useRef<HTMLButtonElement>(null);
    const question = useRef<HTMLDivElement>(null);

    const dirty = !same(f, first);
    const over = useRef(false);
    useEffect(() => {
        if (over.current) return;
        if (dirty) forms.set(key, f);
        else forms.delete(key);
        onDirty?.(dirty);
    }, [f, dirty, key, onDirty]);
    /** Saved, cancelled or deleted: nothing is kept any more. */
    const finish = () => {
        over.current = true;
        forms.delete(key);
        onDirty?.(false);
    };

    const set = <K extends keyof Fields>(name: K, value: Fields[K]) => {
        setF(f => ({ ...f, [name]: value }));
        setWrong(w => (w[name] ? { ...w, [name]: undefined } : w));
        setError('');
    };
    const text = (name: 'name' | 'opens' | 'closes' | 'intro' | 'contact' | 'note') => ({
        id: id(name),
        value: f[name],
        'aria-invalid': wrong[name] ? true : undefined,
        'aria-describedby': `${id(name)}-hint`,
        onChange: (e: { target: { value: string } }) => set(name, e.target.value),
    });
    const time = (name: 'opens' | 'closes') => ({
        ...text(name),
        className: 'input-base tabular',
        maxLength: 12,
        autoComplete: 'off',
        // Left as it was read, so what's typed as 5点半 stands as 05:30.
        onBlur: () => {
            const m = readTime(f[name]);
            if (m !== null) setF(f => ({ ...f, [name]: clock(m) }));
            else if (f[name].trim()) setWrong(w => ({ ...w, [name]: NO_TIME }));
        },
    });
    /** The first field that's wrong, in the order of the page, gets the hand's attention. */
    const show = (w: Wrong) => {
        const at = (['name', 'kind', 'opens', 'closes', 'days', 'dishes', 'intro', 'contact', 'note'] as const).find(k => w[k]);
        const el = !at
            ? null
            : at === 'dishes'
              ? root.current?.querySelector<HTMLElement>(`[data-dish="${w.dishes!.id}"] [data-at="${w.dishes!.at}"]`)
              : at === 'kind'
                ? root.current?.querySelector<HTMLElement>('[role="radio"][tabindex="0"]')
                : document.getElementById(id(at));
        el?.focus({ preventScroll: true });
        bring(el, 72);
    };

    async function save(e?: FormEvent) {
        e?.preventDefault();
        if (busy) return;
        const input = read(f);
        if ('wrong' in input) {
            setWrong(input.wrong);
            show(input.wrong);
            return;
        }
        setBusy('save');
        setError('');
        try {
            const saved = vendor ? await api.saveVendor(vendor.id, input) : (await api.addVendors([input]))[0]!;
            finish();
            onSaved(saved);
        } catch (e) {
            const at = e instanceof Refused ? e.field : undefined;
            if (at && at in f && at !== 'dishes') {
                const w = { [at]: words(e) } as Wrong;
                setWrong(w);
                show(w);
            } else setError(words(e));
            setBusy(null);
        }
    }
    async function remove() {
        if (!vendor || busy) return;
        setBusy('delete');
        setError('');
        try {
            await api.deleteVendor(vendor.id);
            finish();
            onDeleted?.();
        } catch (e) {
            setError(words(e));
            setBusy(null);
            setAsking(false);
        }
    }
    const cancel = () => {
        finish();
        onClose();
    };
    const keys = (e: KeyboardEvent) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            if (asking) {
                setAsking(false);
                ask.current?.focus();
            } else onClose();
        } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void save();
        // Enter in a line of the form is only the end of that line.
        else if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault();
    };

    const hours = readHours(f.opens, f.closes);
    const until = hours && `${hours.closes >= DAY ? '次日' : '当天'} ${clock(hours.closes)} 收摊${hours.closes - hours.opens === DAY ? '，营业 24 小时' : ''}`;
    const pick = (i: number) => {
        const k = KINDS[(i + KINDS.length) % KINDS.length]!;
        set('kind', k.id);
        root.current?.querySelector<HTMLElement>(`[data-kind="${k.id}"]`)?.focus();
    };

    return (
        <form ref={root} className="admin-form" onSubmit={save} onKeyDown={keys} noValidate>
            <div>
                <label className="field-label" htmlFor={id('name')}>
                    名称
                </label>
                <input {...text('name')} className="input-base" maxLength={LIMITS.name} autoComplete="off" autoFocus={!vendor} />
                <Hint id={`${id('name')}-hint`} wrong={wrong.name} />
            </div>

            <div>
                <span className="field-label" id={id('kind')}>
                    种类
                </span>
                <div
                    role="radiogroup"
                    aria-labelledby={id('kind')}
                    aria-describedby={`${id('kind')}-hint`}
                    className="mt-2.5 flex flex-wrap gap-x-2 gap-y-2.5"
                    onKeyDown={e => {
                        const at = KINDS.findIndex(k => k.id === (e.target as HTMLElement).dataset.kind);
                        const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
                        if (at < 0 || !by) return;
                        e.preventDefault();
                        pick(at + by);
                    }}
                >
                    {KINDS.map((k, i) => {
                        const on = f.kind === k.id;
                        return (
                            <button
                                key={k.id}
                                type="button"
                                role="radio"
                                data-kind={k.id}
                                aria-checked={on}
                                tabIndex={on || (!f.kind && i === 0) ? 0 : -1}
                                className={`chip tap-target gap-1.5 !ps-2 ${on ? 'chip-on' : 'chip-static'}`}
                                onClick={() => set('kind', k.id)}
                            >
                                <span className="grid" style={{ color: k.color }}>
                                    <StreetIcon name={k.id} size={20} />
                                </span>
                                {k.name}
                            </button>
                        );
                    })}
                </div>
                <Hint id={`${id('kind')}-hint`} wrong={wrong.kind} />
            </div>

            <div>
                <div className="grid grid-cols-2 gap-x-6">
                    <div>
                        <label className="field-label" htmlFor={id('opens')}>
                            开始营业
                        </label>
                        <input {...time('opens')} placeholder="17:00" />
                    </div>
                    <div>
                        <label className="field-label" htmlFor={id('closes')}>
                            收摊
                        </label>
                        <input {...time('closes')} placeholder="23:00" />
                    </div>
                </div>
                {wrong.opens || wrong.closes ? (
                    <div className="grid grid-cols-2 gap-x-6">
                        <div>
                            <Hint id={`${id('opens')}-hint`} wrong={wrong.opens} />
                        </div>
                        <div>
                            <Hint id={`${id('closes')}-hint`} wrong={wrong.closes} />
                        </div>
                    </div>
                ) : (
                    <p className="field-hint tabular" id={`${id('closes')}-hint`}>
                        {until ? <RollText text={until} /> : '收摊早于开始营业时，算作次日。'}
                    </p>
                )}
            </div>

            <div>
                <span className="field-label" id={id('days')}>
                    出摊的日子
                </span>
                <Days days={f.days} onChange={d => set('days', d)} labelledBy={id('days')} />
                <Hint id={`${id('days')}-hint`} wrong={wrong.days}>
                    {f.days ? `${daysText(f.days)}出摊` : '一天也不出摊'}
                </Hint>
            </div>

            <div>
                <span className="field-label">菜品</span>
                <Dishes
                    rows={f.dishes}
                    wrong={wrong.dishes}
                    onChange={change => {
                        setF(f => ({ ...f, dishes: change(f.dishes) }));
                        setWrong(w => (w.dishes ? { ...w, dishes: undefined } : w));
                    }}
                />
            </div>

            <div>
                <label className="field-label mb-2" htmlFor={id('intro')}>
                    介绍
                </label>
                <textarea {...text('intro')} className="input-base admin-text" rows={2} maxLength={LIMITS.intro} />
                <Hint id={`${id('intro')}-hint`} wrong={wrong.intro}>
                    {room(f.intro, LIMITS.intro)}
                </Hint>
            </div>

            <fieldset className="flex flex-col gap-5 border-t-(length:--hairline) border-[var(--border)] pt-5">
                <legend className="group-heading float-left w-full">只有后台能看到</legend>
                <div>
                    <label className="field-label" htmlFor={id('contact')}>
                        联系方式
                    </label>
                    <input {...text('contact')} className="input-base" maxLength={LIMITS.contact} autoComplete="off" />
                    <Hint id={`${id('contact')}-hint`} wrong={wrong.contact} />
                </div>
                <div>
                    <label className="field-label mb-2" htmlFor={id('note')}>
                        备注
                    </label>
                    <textarea {...text('note')} className="input-base admin-text" rows={2} maxLength={LIMITS.note} />
                    <Hint id={`${id('note')}-hint`} wrong={wrong.note}>
                        {room(f.note, LIMITS.note)}
                    </Hint>
                </div>
            </fieldset>

            <div>
                <div className="flex items-center gap-2">
                    <button type="submit" className="btn-primary tap-target" disabled={busy !== null || (vendor !== null && !dirty)}>
                        {slow && busy === 'save' ? '正在保存' : vendor ? '保存' : '添加'}
                    </button>
                    <button type="button" className="btn-secondary tap-target" onClick={cancel}>
                        取消
                    </button>
                    {vendor && (
                        <button
                            ref={ask}
                            type="button"
                            className="btn-ghost tap-target tone-danger ms-auto -me-2.5"
                            aria-expanded={asking}
                            onClick={() => {
                                setAsking(!asking);
                                if (asking) return;
                                bring(ask.current, 60 + (question.current?.scrollHeight ?? 0));
                                requestAnimationFrame(() => keep.current?.focus({ preventScroll: true }));
                            }}
                        >
                            删除摊主
                        </button>
                    )}
                </div>
                {error && (
                    <p className="field-hint is-error m-appear" role="alert">
                        {error}
                    </p>
                )}
                {vendor && (
                    <div className="disclosure" data-open={asking} inert={!asking}>
                        <div ref={question} className="disclosure-inner">
                            <div className="inline-prompt mt-4" role="group" aria-label={`删除“${vendor.name}”？`}>
                                <div className="inline-prompt-text">
                                    <p className="inline-prompt-title">删除“{vendor.name}”？</p>
                                    <p className="inline-prompt-message">
                                        {[vendor.count > 0 && `${vendor.count} 条评价会一起删除。`, code && `摊位 ${code} 会空出来。`, '删除后不能恢复。'].filter(Boolean).join('')}
                                    </p>
                                </div>
                                <div className="inline-prompt-actions">
                                    <button
                                        ref={keep}
                                        type="button"
                                        className="btn-secondary btn-sm tap-target"
                                        onClick={() => {
                                            setAsking(false);
                                            ask.current?.focus();
                                        }}
                                    >
                                        取消
                                    </button>
                                    <button type="button" className="btn-danger btn-sm tap-target" disabled={busy !== null} onClick={remove}>
                                        {slow && busy === 'delete' ? '正在删除' : '删除'}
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
