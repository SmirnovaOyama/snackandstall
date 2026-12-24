import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { clamp } from './hand.ts';
import { PaneSlots, type Slots } from './Pane.tsx';
import { SheetHand, type Stop, type Stops } from './sheetHand.ts';

/** The island's distance from the window's edges while it is one, and its corners. */
const EDGE = 8;
const ROUND = 24;
/** The strip its handle is in. */
const HANDLE = 20;
/** What's left of the map above it at full. */
const TOP = 12;
/** It closes up to the window's edges over the last of the way to full. */
const CLOSING = 130;

export interface SheetHandle {
    readonly stop: Stop;
    go: (stop: Stop) => void;
}

/**
 * On a phone: an island at the foot of the window that is pulled up over the
 * map. At its low stop it shows its page's head; how it moves is in
 * sheetHand.ts. What it holds keeps one width and stays still while its edges
 * close up around it.
 */
export function Sheet({
    ref,
    starts,
    corner,
    onInset,
    children,
}: {
    ref?: Ref<SheetHandle>;
    /** The stop it is at when the page opens. */
    starts: Stop;
    /** Sits on the map just above it, and is covered as it goes up past half. */
    corner: ReactNode;
    /** How much of the map it covers, as it moves; past half it is over the map, and the map no longer makes way. */
    onInset: (bottom: number) => void;
    children: ReactNode;
}) {
    const box = useRef<HTMLDivElement>(null);
    const inner = useRef<HTMLDivElement>(null);
    const above = useRef<HTMLDivElement>(null);
    const safe = useRef<HTMLDivElement>(null);
    const tell = useRef(onInset);
    tell.current = onInset;
    const hand = useRef<SheetHand | null>(null);
    const first = useRef(starts);
    const [head, setHead] = useState<HTMLElement | null>(null);
    const [body, setBody] = useState<HTMLElement | null>(null);
    const slots = useMemo<Slots>(() => ({ head: setHead, body: setBody }), []);

    useLayoutEffect(() => {
        const el = box.current!;
        const draw = (h: number, { low, half, full }: Stops) => {
            const closing = clamp((h - full + CLOSING) / Math.min(CLOSING, Math.max(1, full - half)), 0, 1);
            // A px past the window at the end, so that its hairline goes too.
            const edge = EDGE - (EDGE + 1) * closing;
            const s = el.style;
            s.left = s.right = s.bottom = `${edge}px`;
            s.height = `${Math.max(h, low) - edge}px`;
            s.transform = h < low ? `translate3d(0, ${low - h}px, 0)` : '';
            const round = ROUND * (1 - closing);
            s.borderRadius = `${ROUND}px ${ROUND}px ${round}px ${round}px`;
            const over = clamp((h - half) / 48, 0, 1);
            const a = above.current!.style;
            a.transform = `translate3d(0, ${-h}px, 0)`;
            a.opacity = String(1 - over);
            a.visibility = over === 1 ? 'hidden' : '';
            tell.current(Math.min(h, half));
        };
        const own = new SheetHand(el, draw);
        own.stop = first.current;
        hand.current = own;
        return own.listen();
    }, []);
    useLayoutEffect(() => hand.current!.setBody(body), [body]);
    useLayoutEffect(() => {
        if (!head) return;
        const measure = (still: boolean) => {
            const window = box.current!.parentElement!.clientHeight;
            const { paddingTop, paddingBottom } = getComputedStyle(safe.current!);
            const full = window - parseFloat(paddingTop) - TOP;
            const low = Math.min(full, EDGE + HANDLE + head.offsetHeight + Math.max(0, parseFloat(paddingBottom) - EDGE));
            inner.current!.style.height = `${full + EDGE}px`;
            hand.current!.setStops({ low, half: clamp(Math.round(window * 0.52), Math.min(low + 72, full), full), full }, still);
        };
        measure(!hand.current!.placed);
        const grown = new ResizeObserver(() => measure(false));
        grown.observe(head);
        const resized = () => measure(true);
        window.addEventListener('resize', resized);
        return () => {
            grown.disconnect();
            window.removeEventListener('resize', resized);
        };
    }, [head]);
    // The keyboard covers the foot of the page without telling the layout: the list gets that much more room to scroll.
    useEffect(() => {
        const seen = window.visualViewport;
        if (!seen) return;
        const read = () => box.current?.style.setProperty('--keyboard', `${Math.max(0, Math.round(window.innerHeight - seen.height - seen.offsetTop))}px`);
        seen.addEventListener('resize', read);
        return () => seen.removeEventListener('resize', read);
    }, []);

    useImperativeHandle(
        ref,
        () => ({
            get stop() {
                return hand.current?.stop ?? 'low';
            },
            go: stop => hand.current?.go(stop),
        }),
        [],
    );
    return (
        <>
            <div ref={safe} className="safe-areas" aria-hidden="true" />
            <div ref={above} className="sheet-corner">
                {corner}
            </div>
            <section ref={box} className="island sheet">
                <div ref={inner} className="sheet-inner">
                    <span className="sheet-handle" aria-hidden="true" />
                    <PaneSlots value={slots}>{children}</PaneSlots>
                </div>
            </section>
        </>
    );
}
