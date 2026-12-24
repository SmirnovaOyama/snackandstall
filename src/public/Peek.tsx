import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Roll } from '../components/RollText.tsx';
import { animate, reducedMotion } from '../lib/spring.ts';
import type { StageApi } from '../map/types.ts';
import type { StreetVendor } from '../shared/api.ts';
import type { Stall } from '../shared/map.ts';
import { hoursText, openAt, type Moment } from '../shared/time.ts';
import { points } from './format.ts';
import { clamp, Follow } from './hand.ts';

export interface Peeked {
    stall: Stall;
    vendor: StreetVendor | null;
}
/** From the stall to the card, and from the card to the edge of the clear part of the map. */
const GAP = 8;
const EDGE = 12;
/** The mouse crosses the gap between two stalls in less than this, and the card doesn't go out in between. */
const LINGER = 110;

/** What the stall under the mouse is, on a card beside it that glides from one stall to the next. */
export function Peek({ stage, at, moment, left }: { stage: StageApi; at: Peeked | null; moment: Moment; left: number }) {
    const card = useRef<HTMLDivElement>(null);
    const words = useRef<HTMLDivElement>(null);
    const [shown, setShown] = useState<Peeked | null>(null);
    const [on, setOn] = useState(false);
    const go = useRef({ x: new Follow(0, 15), y: new Follow(0, 15), w: new Follow(0, 15), halt: null as (() => void) | null, up: false });

    useEffect(() => {
        if (at) {
            setShown(at);
            setOn(true);
            return;
        }
        const t = window.setTimeout(() => setOn(false), LINGER);
        return () => clearTimeout(t);
    }, [at]);

    const id = shown?.stall.id;
    useLayoutEffect(() => {
        const g = go.current;
        if (!on || !id) {
            g.up = false;
            return;
        }
        const { offsetWidth: width, offsetHeight: height } = words.current!;
        /** The middle of the card's foot, over the stall as it is drawn now, or under it where there's no room above. */
        const place = () => {
            const r = stage.rectOf(id);
            if (!r) return null;
            const half = width / 2;
            const above = r.top - GAP;
            return {
                x: clamp(r.left + r.width / 2, left + EDGE + half, window.innerWidth - EDGE - half),
                y: above - height < EDGE ? r.bottom + GAP + height : above,
            };
        };
        const paint = () => {
            const el = card.current;
            if (!el) return;
            el.style.width = `${g.w.x.toFixed(1)}px`;
            el.style.transform = `translate3d(${(g.x.x - g.w.x / 2).toFixed(1)}px, ${(g.y.x - height).toFixed(1)}px, 0)`;
        };
        const to = place();
        if (!to) return;
        if (!g.up || reducedMotion()) {
            g.x.jump(to.x);
            g.y.jump(to.y);
            g.w.jump(width);
        } else {
            g.x.send(to.x);
            g.y.send(to.y);
            g.w.send(width);
        }
        g.up = true;
        paint();
        /** Along with the stall as the map moves under it, at once. */
        const keep = () => {
            const now = place();
            if (!now) return;
            g.x.carry(now.x);
            g.y.carry(now.y);
        };
        g.halt?.();
        g.halt = animate(dt => {
            keep();
            const moving = [g.x, g.y, g.w].map(f => f.step(dt)).some(Boolean);
            paint();
            if (!moving) g.halt = null;
            return moving;
        });
        stage.onView = () => {
            keep();
            paint();
        };
        return () => {
            stage.onView = null;
        };
    }, [stage, id, on, left]);
    useEffect(
        () => () => {
            go.current.halt?.();
            go.current.halt = null;
        },
        [],
    );

    const v = shown?.vendor;
    return (
        <div ref={card} className="island peek" data-on={on || undefined} aria-hidden="true">
            <div ref={words} className="peek-words">
                {shown && (
                    <>
                        <p className="flex items-baseline gap-2.5 text-sm">
                            <span key={id} className="m-appear font-medium">
                                {v ? v.name : `${shown.stall.code} 空摊位`}
                            </span>
                            {v && v.score !== null && (
                                <span className="font-semibold tabular">
                                    <Roll text={points(v.score)} follow />
                                </span>
                            )}
                        </p>
                        {v && (
                            <p className="flex gap-2 text-xs text-muted tabular">
                                <span>{openAt(v, moment) ? '营业中' : '未营业'}</span>
                                <span>{hoursText(v)}</span>
                            </p>
                        )}
                    </>
                )}
            </div>
        </div>
    );
}
