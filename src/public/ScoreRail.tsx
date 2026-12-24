import { useRef } from 'react';
import { Odometer } from '../components/Odometer.tsx';
import { clamp } from './hand.ts';
import { TICK, useRail } from './useRail.ts';

const LOW = 1;
const HIGH = 5;
/** Ten ticks to a point: tall ones at the whole points, shorter at the halves. */
const TICKS = Array.from({ length: (HIGH - LOW) * 10 + 1 }, (_, i) => (i % 10 === 0 ? 24 : i % 5 === 0 ? 16 : 8));

/** A score from 1 to 5 by halves, read off a scale: the mark goes with the finger and is drawn to the nearest half. */
export function ScoreRail({ value, onPick }: { value: number | null; onPick: (v: number) => void }) {
    const ticks = useRef<HTMLDivElement>(null);
    const mark = useRef<HTMLSpanElement>(null);
    const inked = useRef(-1);
    const { box, hand } = useRail({
        min: LOW,
        max: HIGH,
        value,
        nearest: v => clamp(Math.round(v * 2) / 2, LOW, HIGH),
        reach: 0.25,
        pull: 0.85,
        step: 0.5,
        leap: 1,
        onPick,
        paint(v, width) {
            const x = TICK / 2 + ((v - LOW) / (HIGH - LOW)) * (width - TICK);
            if (mark.current) mark.current.style.transform = `translate3d(${x.toFixed(2)}px, 0, 0) translateX(-50%)`;
            const upTo = value === null && !box.current?.hasAttribute('data-held') ? -1 : Math.floor((v - LOW) * 10 + 1e-6);
            const all = ticks.current?.children;
            if (!all || upTo === inked.current) return;
            for (let i = 0; i < all.length; i++) (all[i] as HTMLElement).toggleAttribute('data-on', i <= upTo);
            inked.current = upTo;
        },
    });

    return (
        <div>
            <div className="reading" data-unset={value === null || undefined}>
                <Odometer value={value ?? 0} decimals={1} places={2} bounce />
            </div>
            <div
                ref={box}
                className="rail mt-3 pt-2"
                data-rail=""
                role="slider"
                tabIndex={0}
                aria-label="评分"
                aria-valuemin={LOW}
                aria-valuemax={HIGH}
                aria-valuenow={value ?? undefined}
                aria-valuetext={value === null ? '还没有评分' : `${value.toFixed(1)} 分`}
                data-unset={value === null || undefined}
                {...hand}
            >
                <div ref={ticks} className="rail-row is-still" style={{ height: 24 }} aria-hidden="true">
                    {TICKS.map((h, i) => (
                        <span key={i} className="rail-tick" style={{ height: h }} />
                    ))}
                </div>
                <span ref={mark} className="rail-mark" style={{ height: 32 }} aria-hidden="true" />
            </div>
            <div className="mt-2 flex justify-between text-xs text-muted" aria-hidden="true">
                <span>很差</span>
                <span>很好</span>
            </div>
        </div>
    );
}
