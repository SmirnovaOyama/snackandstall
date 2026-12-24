// What the admin's pages share: loading and being refused, the kind's tile, and
// moving the page on the spring.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react';
import { StreetIcon } from '../components/icons/StreetIcon.tsx';
import { Refused } from '../lib/api.ts';
import { reducedMotion, springTo } from '../lib/spring.ts';
import { kindOf, type KindId } from '../shared/kinds.ts';

/** A row that can be pressed: its hover fill bleeds 12px into the gutter on each side. */
export const rowBleed = 'row-bleed rounded-[var(--radius-md)] hover:bg-[var(--surface-hover)]';

// ── being signed in ──────────────────────────────────────────────────────

/** `expired` asks for the password again; `since` goes up with every sign-in, and what failed is loaded again. */
export const SignedIn = createContext<{ expired: () => void; since: number }>({ expired: () => {}, since: 0 });

/** Says why something failed, in a sentence for the reader. */
export function useWords(): (e: unknown) => string {
    const { expired } = useContext(SignedIn);
    return useCallback(
        e => {
            if (!(e instanceof Refused)) return '没有成功，请再试一次。';
            if (e.status === 401) expired();
            return e.message;
        },
        [expired],
    );
}

// ── loading ──────────────────────────────────────────────────────────────

/** Loads once when the page opens, again after signing in again, and whenever `again` is called. */
export function useLoad<T>(load: () => Promise<T>) {
    const words = useWords();
    const { since } = useContext(SignedIn);
    const [data, setData] = useState<T | null>(null);
    const [error, setError] = useState('');
    const latest = useRef(load);
    latest.current = load;
    const turn = useRef(0);
    const again = useCallback(() => {
        const mine = ++turn.current;
        setError('');
        latest.current().then(
            d => mine === turn.current && setData(d),
            e => mine === turn.current && setError(words(e)),
        );
    }, [words]);
    useEffect(() => {
        again();
        return () => void turn.current++;
    }, [again, since]);
    return { data, setData, error, again };
}

/** The page couldn't be loaded: why, and another try. */
export const Failed = ({ words, again }: { words: string; again: () => void }) => (
    <div className="m-appear flex flex-wrap items-center gap-x-4 gap-y-3 py-6" role="alert">
        <p className="text-sm">{words}</p>
        <button type="button" className="btn-secondary btn-sm tap-target" onClick={again}>
            重试
        </button>
    </div>
);

/** Rows still on their way: grey where the words will be. Seen only when loading takes a while. */
export const Waiting = ({ rows = 8 }: { rows?: number }) => (
    <div className="admin-waiting settings-section" role="status" aria-label="正在载入" style={{ '--divider-inset': '3rem' } as CSSProperties}>
        {Array.from({ length: rows }, (_, i) => (
            <div key={i} className="flex items-center gap-3 py-3.5">
                <span className="size-9 shrink-0 rounded-[var(--radius-sm)] bg-[var(--surface-muted)]" />
                <span className="flex flex-col gap-2">
                    <span className="h-3.5 rounded-full bg-[var(--surface-muted)]" style={{ width: `${5 + ((i * 7) % 4)}rem` }} />
                    <span className="h-3 w-40 rounded-full bg-[var(--surface-muted)]" />
                </span>
            </div>
        ))}
    </div>
);

/** True once `busy` has lasted long enough to be worth saying. */
export function useSlow(busy: boolean, ms = 300): boolean {
    const [slow, setSlow] = useState(false);
    useEffect(() => {
        if (!busy) return setSlow(false);
        const t = setTimeout(() => setSlow(true), ms);
        return () => clearTimeout(t);
    }, [busy, ms]);
    return busy && slow;
}

// ── drawing ──────────────────────────────────────────────────────────────

/** A kind's glyph in its colour, on a tint of it. */
export function KindTile({ kind, small }: { kind: KindId; small?: boolean }) {
    const k = kindOf(kind);
    return (
        <span className={`admin-tile ${small ? 'size-7 rounded-[var(--radius-xs)]' : 'size-9 rounded-[var(--radius-sm)]'}`} style={{ '--c': k.color } as CSSProperties}>
            <StreetIcon name={kind} size={small ? 18 : 22} />
        </span>
    );
}

/** A page of the admin: its title, a line under it, what can be done at the right, then the rest. */
export const Head = ({ title, children, actions, at }: { title: string; children?: ReactNode; actions?: ReactNode; at?: Ref<HTMLElement> }) => (
    <header ref={at} className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4 pb-5">
        <div className="min-w-0">
            <h1 className="text-[1.625rem] leading-8 font-semibold tracking-[-0.02em]">{title}</h1>
            {children && <div className="mt-1 text-sm text-[var(--text-muted)] tabular">{children}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
);

// ── moving the page ──────────────────────────────────────────────────────

let halt: (() => void) | null = null;
/**
 * Moves the page on the spring until `el` is in view, with `room` pixels free
 * under its top edge (for what is about to unfold there). A hand on the page
 * stops it.
 */
export function bring(el: Element | null | undefined, room = 0): void {
    const page = el?.closest('[data-scroller]');
    if (!el || !page) return;
    halt?.();
    const box = page.getBoundingClientRect();
    const at = el.getBoundingClientRect();
    const above = at.top - box.top - 16;
    const below = Math.max(at.bottom, at.top + room) - box.bottom + 16;
    const by = above < 0 ? above : Math.max(0, Math.min(below, above));
    if (!by) return;
    const from = page.scrollTop;
    if (reducedMotion()) {
        page.scrollTop = from + by;
        return;
    }
    const stop = springTo(e => {
        page.scrollTop = from + by * e;
        if (e === 1) halt?.();
    });
    const hand = ['wheel', 'touchstart', 'pointerdown'] as const;
    halt = () => {
        stop();
        hand.forEach(h => page.removeEventListener(h, halt!));
        halt = null;
    };
    hand.forEach(h => page.addEventListener(h, halt!, { passive: true }));
}
