import { createContext, use, useCallback, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react';

/** The sheet needs to know the part that always shows and the part that scrolls. The wide island doesn't ask. */
export interface Slots {
    head: (el: HTMLElement | null) => void;
    body: (el: HTMLElement | null) => void;
}
export const PaneSlots = createContext<Slots | null>(null);

/** One page of the island: a head that stays, and what scrolls under it. */
export function Pane({
    enter = '',
    head,
    children,
    top,
    body,
}: {
    /** The side it comes in from (.view-enter-…). */
    enter?: string;
    head: ReactNode;
    children: ReactNode;
    /** How far down it was read, kept for when it is come back to. */
    top?: RefObject<number>;
    body?: RefObject<HTMLDivElement | null>;
}) {
    const slots = use(PaneSlots);
    const pane = useRef<HTMLDivElement>(null);
    const own = useRef<HTMLDivElement | null>(null);
    const setBody = useCallback(
        (el: HTMLDivElement | null) => {
            own.current = el;
            if (body) body.current = el;
            slots?.body(el);
        },
        [body, slots],
    );
    useLayoutEffect(() => {
        if (top && own.current) own.current.scrollTop = top.current;
    }, [top]);
    return (
        <div ref={pane} className={`pane ${enter}`}>
            <header ref={slots?.head} className="pane-head">
                {head}
            </header>
            <div
                ref={setBody}
                className="pane-body scrollbar-hide"
                onScroll={e => {
                    const at = e.currentTarget.scrollTop;
                    pane.current?.toggleAttribute('data-scrolled', at > 0);
                    if (top) top.current = at;
                }}
            >
                {children}
            </div>
        </div>
    );
}

/** On a wide screen: the island down the left of the map. */
export function Island({ children }: { children: ReactNode }) {
    return <section className="island island-side">{children}</section>;
}
