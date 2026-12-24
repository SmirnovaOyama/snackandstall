// A vendor's dishes, a name and a price to a row. Enter goes on to the next
// field, and from the last one to a new row. A row is carried to another place
// by its handle, or moved with the arrow keys while the handle has the focus.
//
// Rows keep their order in the page while one is carried: the others step
// aside by transform, and the new order is written when the hand lets go.
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent as Down } from 'react';
import { Close, Plus } from '../components/icons';
import { animate, reducedMotion, Spring } from '../lib/spring.ts';
import { LIMITS, newDish, type DishRow, type Wrong } from './fields.ts';
import { bring } from './parts.tsx';

interface Carry {
    id: string;
    from: number;
    to: number;
    /** Where the rows lie without anything moved, from the top of the list. */
    tops: number[];
    heights: number[];
    /** From the row's top to the hand, and the hand in the window now. */
    grab: number;
    y: number;
    trail: { t: number; y: number }[];
}

const moved = <T,>(list: readonly T[], from: number, to: number): T[] => {
    const next = [...list];
    next.splice(to, 0, ...next.splice(from, 1));
    return next;
};
/** Past the end of the list the row follows less and less. */
const give = (over: number): number => (over * 0.5) / (1 + Math.abs(over) / 120);

const Grip = () => (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true" className="ink-icon">
        <path d="M6.1 9.7c3.9-.12 7.8-.1 11.7.05" />
        <path d="M6.2 14.6c3.9-.1 7.8-.08 11.6.02" />
    </svg>
);

export function Dishes({ rows, onChange, wrong }: { rows: DishRow[]; onChange: (change: (rows: DishRow[]) => DishRow[]) => void; wrong: Wrong['dishes'] }) {
    const list = useRef<HTMLDivElement>(null);
    const els = useRef(new Map<string, HTMLDivElement>());
    const springs = useRef(new Map<string, Spring>());
    const carry = useRef<Carry | null>(null);
    const stop = useRef<(() => void) | null>(null);
    const latest = useRef(rows);
    latest.current = rows;
    /** Where each row was seen just before the order changed. */
    const seen = useRef<Map<string, number> | null>(null);
    /** What takes the focus once the rows are drawn again. */
    const focus = useRef<{ id: string; at: 'name' | 'price' | 'grip' } | null>(null);
    const added = useRef(new Set<string>());
    const [held, setHeld] = useState<string | null>(null);
    const [said, setSaid] = useState('');

    const springOf = (id: string): Spring => {
        let s = springs.current.get(id);
        if (!s) springs.current.set(id, (s = new Spring(0, 14)));
        return s;
    };
    const place = (id: string) => {
        const el = els.current.get(id);
        const y = springs.current.get(id)?.x ?? 0;
        if (el) el.style.transform = Math.abs(y) < 0.05 ? '' : `translate3d(0, ${y.toFixed(2)}px, 0)`;
    };
    const run = () => {
        if (reducedMotion() && !carry.current) {
            for (const [id, s] of springs.current) {
                s.jump(s.to);
                place(id);
            }
            return;
        }
        stop.current ??= animate(dt => {
            const c = carry.current;
            if (c) creep(c, dt);
            let moving = false;
            for (const [id, s] of springs.current) {
                if (id === c?.id) continue;
                if (reducedMotion()) s.jump(s.to);
                else if (s.step(dt)) moving = true;
                place(id);
            }
            if (!moving && !carry.current) stop.current = null;
            return moving || carry.current !== null;
        });
    };

    // ── carried by the hand ──────────────────────────────────────────────

    /** The row under the hand, and the others out of its way. */
    const follow = (c: Carry) => {
        const now = latest.current;
        const h = c.heights[c.from]!;
        const last = c.tops.at(-1)! + c.heights.at(-1)! - h;
        let top = c.y - c.grab - list.current!.getBoundingClientRect().top;
        if (top < 0) top = give(top);
        else if (top > last) top = last + give(top - last);
        springOf(c.id).jump(top - c.tops[c.from]!);
        place(c.id);
        // Its place is the nearest one, with a little to spare before it changes.
        const off = (i: number) => Math.abs(c.tops[i]! + c.heights[i]! / 2 - top - h / 2) - (i === c.to ? 4 : 0);
        c.to = c.tops.reduce((best, _, i) => (off(i) < off(best) ? i : best), c.to);
        now.forEach((r, i) => {
            if (i !== c.from) springOf(r.id).go(i > c.from && i <= c.to ? -h : i < c.from && i >= c.to ? h : 0);
        });
    };
    /** Near the top or bottom of the page, the page comes along. */
    const creep = (c: Carry, dt: number) => {
        const page = list.current?.closest('[data-scroller]');
        if (!page) return;
        const box = page.getBoundingClientRect();
        const near = (d: number) => Math.min(1, Math.max(0, 1 - d / 56)) * 700 * dt;
        const by = near(box.bottom - c.y) - near(c.y - box.top);
        if (!by) return;
        page.scrollTop += by;
        follow(c);
    };
    const move = useRef((e: PointerEvent) => {
        const c = carry.current;
        if (!c) return;
        c.y = e.clientY;
        c.trail.push({ t: e.timeStamp, y: e.clientY });
        while (c.trail.length > 2 && e.timeStamp - c.trail[0]!.t > 80) c.trail.shift();
        follow(c);
    });
    const drop = useRef((e: PointerEvent) => {
        const c = carry.current;
        if (!c) return;
        letGo.current();
        const first = c.trail[0]!;
        const s = springOf(c.id);
        // It leaves the hand at the hand's speed, unless the hand had stopped.
        const gone = (e.timeStamp - first.t) / 1000;
        s.v = gone > 0.01 ? Math.max(-1500, Math.min(1500, (c.y - first.y) / gone)) : 0;
        if (e.type === 'pointercancel' || c.to === c.from) {
            springs.current.forEach(x => x.go(0));
            run();
            return;
        }
        seen.current = new Map(latest.current.map((r, i) => [r.id, c.tops[i]! + springOf(r.id).x]));
        onChange(rows => moved(rows, c.from, c.to));
        setSaid(`移到第 ${c.to + 1} 个，共 ${c.tops.length} 个`);
    });
    /** Esc puts it back where it was. */
    const giveUp = useRef((e: globalThis.KeyboardEvent) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        letGo.current();
        springs.current.forEach(x => x.go(0));
        run();
    });
    const letGo = useRef(() => {
        carry.current = null;
        setHeld(null);
        window.removeEventListener('pointermove', move.current);
        window.removeEventListener('pointerup', drop.current);
        window.removeEventListener('pointercancel', drop.current);
        window.removeEventListener('keydown', giveUp.current, true);
    });
    const lift = (e: Down, id: string) => {
        if (e.button !== 0 || carry.current || rows.length < 2 || rows.some(r => r.gone)) return;
        const from = rows.findIndex(r => r.id === id);
        const tops = rows.map(r => els.current.get(r.id)!.offsetTop);
        carry.current = {
            id,
            from,
            to: from,
            tops,
            heights: rows.map(r => els.current.get(r.id)!.offsetHeight),
            grab: e.clientY - list.current!.getBoundingClientRect().top - tops[from]! - springOf(id).x,
            y: e.clientY,
            trail: [{ t: e.timeStamp, y: e.clientY }],
        };
        setHeld(id);
        window.addEventListener('pointermove', move.current);
        window.addEventListener('pointerup', drop.current);
        window.addEventListener('pointercancel', drop.current);
        window.addEventListener('keydown', giveUp.current, true);
        run();
    };
    useEffect(
        () => () => {
            stop.current?.();
            stop.current = null;
            letGo.current();
        },
        [],
    );

    // ── in another order, or with a new row ──────────────────────────────

    const nudge = (from: number, to: number) => {
        if (to < 0 || to >= rows.length || carry.current) return;
        seen.current = new Map(rows.map(r => [r.id, els.current.get(r.id)!.offsetTop + springOf(r.id).x]));
        focus.current = { id: rows[from]!.id, at: 'grip' };
        onChange(rows => moved(rows, from, to));
        setSaid(`移到第 ${to + 1} 个，共 ${rows.length} 个`);
    };
    useLayoutEffect(() => {
        if (seen.current) {
            for (const [id, top] of seen.current) {
                const el = els.current.get(id);
                if (!el) continue;
                const s = springOf(id);
                s.go(0);
                s.x = top - el.offsetTop;
                place(id);
            }
            seen.current = null;
            run();
        }
        const f = focus.current;
        if (f) {
            focus.current = null;
            const row = els.current.get(f.id);
            row?.querySelector<HTMLElement>(`[data-at="${f.at}"]`)?.focus({ preventScroll: true });
            bring(row, 64);
        }
    }, [rows]);

    const add = (after: number) => {
        const next = rows[after + 1];
        // A row already waiting to be filled in is used before another is made.
        if (next && !next.gone && !next.name && !next.price) {
            els.current.get(next.id)?.querySelector<HTMLElement>('[data-at="name"]')?.focus();
            return;
        }
        if (rows.length >= LIMITS.dishes) return;
        const row = newDish();
        added.current.add(row.id);
        focus.current = { id: row.id, at: 'name' };
        onChange(rows => [...rows.slice(0, after + 1), row, ...rows.slice(after + 1)]);
    };
    const remove = (id: string) => {
        const i = rows.findIndex(r => r.id === id);
        const near = rows.slice(0, i).reverse().find(r => !r.gone) ?? rows.slice(i + 1).find(r => !r.gone);
        if (near) focus.current = { id: near.id, at: near.price || i === 0 ? 'name' : 'price' };
        onChange(rows => rows.map(r => (r.id === id ? { ...r, gone: true } : r)));
        setTimeout(() => {
            springs.current.delete(id);
            onChange(rows => rows.filter(r => r.id !== id));
        }, reducedMotion() ? 0 : 560);
    };
    const set = (id: string, change: Partial<DishRow>) => onChange(rows => rows.map(r => (r.id === id ? { ...r, ...change } : r)));
    const keys = (e: KeyboardEvent<HTMLInputElement>, i: number, at: 'name' | 'price') => {
        const r = rows[i]!;
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Enter') {
            e.preventDefault();
            if (at === 'price') add(i);
            else if (r.name.trim()) els.current.get(r.id)?.querySelector<HTMLElement>('[data-at="price"]')?.focus();
        } else if (e.key === 'Backspace' && at === 'name' && !r.name && !r.price && rows.length > 1) {
            e.preventDefault();
            remove(r.id);
        }
    };

    const here = rows.filter(r => !r.gone).length;
    return (
        <div role="group" aria-label="菜品">
            <div ref={list} className="dishes">
                {rows.map((r, i) => (
                    <div
                        key={r.id}
                        ref={el => {
                            if (el) els.current.set(r.id, el);
                            else els.current.delete(r.id);
                        }}
                        className="dish"
                        data-dish={r.id}
                        data-new={added.current.has(r.id) || undefined}
                        data-gone={r.gone}
                        data-held={held === r.id || undefined}
                        inert={r.gone}
                    >
                        <div className="dish-inner">
                            <div className="flex items-center">
                                <button
                                    type="button"
                                    className="dish-grip"
                                    data-at="grip"
                                    aria-label={`第 ${i + 1} 个菜品${r.name ? ` ${r.name}` : ''}，按上下键调整顺序`}
                                    onPointerDown={e => lift(e, r.id)}
                                    onKeyDown={e => {
                                        if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
                                        e.preventDefault();
                                        nudge(i, e.key === 'ArrowUp' ? i - 1 : i + 1);
                                    }}
                                >
                                    <Grip />
                                </button>
                                <input
                                    className="input-base min-w-0 flex-1"
                                    data-at="name"
                                    aria-label="菜品名称"
                                    placeholder="名称"
                                    maxLength={LIMITS.dish}
                                    autoComplete="off"
                                    enterKeyHint="next"
                                    value={r.name}
                                    onChange={e => set(r.id, { name: e.target.value })}
                                    onKeyDown={e => keys(e, i, 'name')}
                                />
                                <span className="relative ms-4 w-20 shrink-0">
                                    <input
                                        className="input-base pe-6 text-end tabular"
                                        data-at="price"
                                        aria-label="价格，元"
                                        placeholder="价格"
                                        inputMode="decimal"
                                        maxLength={10}
                                        autoComplete="off"
                                        enterKeyHint="next"
                                        value={r.price}
                                        onChange={e => set(r.id, { price: e.target.value })}
                                        onKeyDown={e => keys(e, i, 'price')}
                                    />
                                    <span aria-hidden="true" className="pointer-events-none absolute end-0 top-2.5 bottom-2 flex items-center text-sm text-[var(--text-muted)]">
                                        元
                                    </span>
                                </span>
                                <button type="button" className="dish-out" aria-label={`去掉${r.name || '这个菜品'}`} onClick={() => remove(r.id)}>
                                    <Close size={18} />
                                </button>
                            </div>
                            {wrong?.id === r.id && (
                                <p className="field-hint is-error m-appear ps-9 pb-1" role="alert">
                                    {wrong.words}
                                </p>
                            )}
                        </div>
                    </div>
                ))}
            </div>
            {here < LIMITS.dishes ? (
                <button type="button" className="btn-ghost tap-target -ms-1.5 mt-2 !ps-1.5" onClick={() => add(rows.length - 1)}>
                    <Plus size={20} />
                    添加菜品
                </button>
            ) : (
                <p className="field-hint">最多 {LIMITS.dishes} 个菜品。</p>
            )}
            <p className="sr-only" aria-live="polite">
                {said}
            </p>
        </div>
    );
}
