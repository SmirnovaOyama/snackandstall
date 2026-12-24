// What the islands are made of: the island itself, its fields, and rows that
// fold away.
import { createContext, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type HTMLAttributes, type KeyboardEvent, type ReactNode, type Ref } from 'react';
import { StreetIcon } from '../../components/icons/StreetIcon.tsx';
import type { StreetGlyph } from '../../components/icons/street.ts';
import { Roll } from '../../components/RollText.tsx';
import { reducedMotion, useKept } from '../../lib/spring.ts';
import { kindOf, type KindId } from '../../shared/kinds.ts';
import { metres } from './words.ts';

/** Floats over the map. Closed, it fades out with what was last in it. */
export function Island({ open = true, className = '', children, ref, ...rest }: HTMLAttributes<HTMLDivElement> & { open?: boolean; ref?: Ref<HTMLDivElement> }) {
    const kept = useKept(open);
    const last = useRef<ReactNode>(null);
    if (open) last.current = children;
    if (!kept) return null;
    return (
        <div ref={ref} className={`ed-island ${className}`} data-open={open} inert={!open} {...rest}>
            {open ? children : last.current}
        </div>
    );
}

/** Unfolds in place. What's in it is there only while it's open. */
export function Fold({ open, children }: { open: boolean; children: ReactNode }) {
    const kept = useKept(open);
    const last = useRef<ReactNode>(null);
    if (open) last.current = children;
    return (
        <div className="disclosure" data-open={open} inert={!open}>
            <div className="disclosure-inner">{kept && (open ? children : last.current)}</div>
        </div>
    );
}

export function KindTile({ kind }: { kind: KindId }) {
    return (
        <span className="ed-tile" style={{ '--c': kindOf(kind).color } as CSSProperties}>
            <StreetIcon name={kind} size={18} />
        </span>
    );
}

/** A button that is only its glyph, named for whoever can't see it. */
export function GlyphButton({ glyph, icon, label, ...rest }: { glyph?: StreetGlyph; icon?: ReactNode; label: string } & ButtonHTMLAttributes<HTMLButtonElement>) {
    return (
        <button type="button" className="ed-glyph tap-target" aria-label={label} title={label} {...rest}>
            {glyph ? <StreetIcon name={glyph} size={20} /> : icon}
        </button>
    );
}

// ── fields ───────────────────────────────────────────────────────────────

/** Digits as a Chinese keyboard types them, made plain. */
const plain = (s: string): string => s.normalize('NFKC').replace(/[。．]/g, '.').replace(/[^\d.-]/g, '');

interface NumberProps {
    label: string;
    /** Null: several things that differ. */
    value: number | null;
    unit?: string;
    /** `stepped`: by the arrow keys, one of a run of small changes. */
    onChange: (n: number, stepped: boolean) => void;
    step?: number;
    min?: number;
    max?: number;
    whole?: boolean;
    /** An angle: past 360 it starts again. */
    turns?: boolean;
}
/**
 * A number with its unit. Its figure rolls when it changes from outside (a
 * handle dragged, an undo). Typed, it goes in with Enter or on leaving the
 * field, and the arrow keys step it.
 */
export function NumberField({ label, value, unit, onChange, step = 0.5, min = 0.5, max = 500, whole = false, turns = false }: NumberProps) {
    const id = useId();
    const [typed, setTyped] = useState<string | null>(null);
    const dropped = useRef(false);
    const shown = value === null ? '' : metres(value);

    const fit = (n: number): number => (turns ? ((n % 360) + 360) % 360 : Math.min(max, Math.max(min, whole ? Math.round(n) : n)));
    const read = (s: string): number | null => {
        const n = Number(plain(s));
        return plain(s) !== '' && Number.isFinite(n) ? fit(n) : null;
    };
    const keep = () => {
        const n = typed === null || dropped.current ? null : read(typed);
        dropped.current = false;
        setTyped(null);
        if (n !== null && n !== value) onChange(n, false);
    };
    const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Enter' || e.key === 'Escape') {
            e.preventDefault();
            dropped.current = e.key === 'Escape';
            e.currentTarget.blur();
        } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const from = (typed === null ? null : read(typed)) ?? value ?? min;
            const by = (e.key === 'ArrowUp' ? 1 : -1) * step * (e.shiftKey ? 5 : 1);
            const n = fit(Math.round((from + by) * 100) / 100);
            onChange(n, true);
            setTyped(metres(n));
        }
    };

    return (
        <div className="ed-field">
            <label className="field-label" htmlFor={id}>
                {label}
            </label>
            <div className="ed-line">
                <input
                    id={id}
                    className="input-base tabular"
                    data-typing={typed !== null || undefined}
                    inputMode={whole ? 'numeric' : 'decimal'}
                    autoComplete="off"
                    enterKeyHint="done"
                    placeholder={value === null ? '不一' : undefined}
                    value={typed ?? shown}
                    // The whole number is chosen as the field is entered, ready to be typed over: the press would put a caret in it instead.
                    onMouseDown={e => {
                        if (document.activeElement === e.currentTarget) return;
                        e.preventDefault();
                        e.currentTarget.focus();
                    }}
                    onFocus={e => {
                        setTyped(shown);
                        e.currentTarget.select();
                    }}
                    onChange={e => setTyped(e.target.value)}
                    onBlur={keep}
                    onKeyDown={onKeyDown}
                />
                {typed === null && shown && (
                    <span className="ed-figure tabular" aria-hidden="true">
                        <Roll text={shown} follow />
                    </span>
                )}
                {unit && <span className="ed-unit">{unit}</span>}
            </div>
        </div>
    );
}

interface TextProps {
    label: string;
    value: string;
    onChange: (s: string) => void;
    max: number;
    placeholder?: string;
    /** What's the matter with it, in a sentence. */
    wrong?: string;
}
/** A line of text, kept as it's typed. A word still being composed in pinyin waits until it's chosen. */
export function TextField({ label, value, onChange, max, placeholder, wrong }: TextProps) {
    const id = useId();
    const [typed, setTyped] = useState<string | null>(null);
    return (
        <div className="ed-field">
            <label className="field-label" htmlFor={id}>
                {label}
            </label>
            <input
                id={id}
                data-first
                className="input-base"
                maxLength={max}
                autoComplete="off"
                enterKeyHint="done"
                placeholder={placeholder}
                value={typed ?? value}
                aria-invalid={Boolean(wrong)}
                aria-describedby={wrong ? `${id}-hint` : undefined}
                onChange={e => {
                    setTyped(e.target.value);
                    if (!(e.nativeEvent as InputEvent).isComposing) onChange(e.target.value);
                }}
                onCompositionEnd={e => onChange(e.currentTarget.value)}
                onBlur={() => setTyped(null)}
                onKeyDown={e => {
                    if (!e.nativeEvent.isComposing && (e.key === 'Enter' || e.key === 'Escape')) e.currentTarget.blur();
                }}
            />
            {wrong && (
                <p id={`${id}-hint`} className="field-hint is-error">
                    {wrong}
                </p>
            )}
        </div>
    );
}

interface ChoiceProps<K extends string> {
    options: readonly { id: K; name: string }[];
    value: K | null;
    onChange: (id: K) => void;
    label: string;
}
/** One of a few: chips, the chosen one in the accent. */
export function Chips<K extends string>({ options, value, onChange, label }: ChoiceProps<K>) {
    return (
        <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
            {options.map(o => (
                <button key={o.id} type="button" className={`chip tap-target ${o.id === value ? 'chip-on' : 'chip-static'}`} aria-pressed={o.id === value} onClick={() => onChange(o.id)}>
                    {o.name}
                </button>
            ))}
        </div>
    );
}
/** The same for marks: each its glyph over its name. */
export function GlyphChoice<K extends StreetGlyph>({ options, value, onChange, label }: ChoiceProps<K>) {
    return (
        <div className="ed-choice" role="group" aria-label={label}>
            {options.map(o => (
                <button key={o.id} type="button" aria-pressed={o.id === value} onClick={() => onChange(o.id)}>
                    <StreetIcon name={o.id} size={22} strokeWidth={o.id === value ? 2 : 1.75} />
                    <span>{o.name}</span>
                </button>
            ))}
        </div>
    );
}

// ── rows that come and go ────────────────────────────────────────────────

export interface Row {
    key: number;
    node: ReactNode;
}
/** True inside a row on its way out: it only looks like the row it was. */
export const Ghost = createContext(false);

function Unfolding({ came, children }: { came: boolean; children: ReactNode }) {
    // Whether it came just now is settled as it's put there: the unfolding plays once.
    const [fresh] = useState(came);
    return (
        <div className="ed-row" data-came={fresh || undefined}>
            <div className="disclosure-inner">{children}</div>
        </div>
    );
}
interface Gone {
    row: Row;
    /** Whom it stood after. */
    after: number | null;
}
const topsOf = (box: HTMLElement | null): Map<number, number> =>
    new Map([...(box?.children ?? [])].flatMap(el => (el instanceof HTMLElement && el.dataset.key !== undefined ? [[Number(el.dataset.key), el.offsetTop] as const] : [])));

/** A list whose rows unfold as they come, fold shut as they go, and slide when only their order changes. */
export function FoldList({ rows }: { rows: readonly Row[] }) {
    const box = useRef<HTMLDivElement>(null);
    const before = useRef<readonly Row[] | null>(null);
    const [gone, setGone] = useState<readonly Gone[]>([]);
    const known = before.current && new Set(before.current.map(r => r.key));
    // Where each stands now, before this change is on the page.
    const tops = topsOf(box.current);

    useLayoutEffect(() => {
        const was = before.current;
        before.current = rows;
        if (!was || reducedMotion()) return;
        const keys = new Set(rows.map(r => r.key));
        const left = was.flatMap((row, i): Gone[] => (keys.has(row.key) ? [] : [{ row, after: was[i - 1]?.key ?? null }]));
        // One that's back, or that leaves a second time, is no longer on its first way out.
        const over = new Set([...keys, ...left.map(g => g.row.key)]);
        setGone(g => (left.length || g.some(x => over.has(x.row.key)) ? [...g.filter(x => !over.has(x.row.key)), ...left] : g));
        if (left.length) {
            setTimeout(() => setGone(g => g.filter(x => !left.includes(x))), 580);
            return;
        }
        if (was.length !== rows.length) return;
        const easing = getComputedStyle(document.documentElement).getPropertyValue('--ease-spring').trim() || 'ease-out';
        for (const el of box.current?.children ?? []) {
            if (!(el instanceof HTMLElement) || el.dataset.key === undefined) continue;
            const by = (tops.get(Number(el.dataset.key)) ?? el.offsetTop) - el.offsetTop;
            if (by) el.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], { duration: 560, easing });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [rows]);

    // One that's back already has its row; its way out ends here, not a frame later.
    const here = new Set(rows.map(r => r.key));
    const ghosts = (after: number | null): ReactNode[] =>
        gone
            .filter(g => g.after === after && !here.has(g.row.key))
            .flatMap(g => [
                <div key={`gone-${g.row.key}`} className="ed-row" data-gone inert>
                    <div className="disclosure-inner">
                        <Ghost value={true}>{g.row.node}</Ghost>
                    </div>
                </div>,
                ...ghosts(g.row.key),
            ]);
    return (
        <div ref={box}>
            {ghosts(null)}
            {rows.flatMap(r => [
                <div key={r.key} data-key={r.key}>
                    <Unfolding came={known !== null && !known.has(r.key)}>{r.node}</Unfolding>
                </div>,
                ...ghosts(r.key),
            ])}
        </div>
    );
}
