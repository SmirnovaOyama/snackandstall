import React from 'react';
import { Check } from './icons';

const PRIMARY = 'text-[var(--accent-ink)]';

/**
 * The one tick in the app. It stays mounted and is drawn on when `on` turns
 * true and rubbed out again when it turns false (see .tick-draw), so choosing
 * another row reads as the old mark being erased while the new one is
 * written. Nothing animates on first render: a row that mounts already chosen
 * just shows its tick.
 *
 * `tone="current"` takes the colour of the surrounding text, for ticks that
 * stand in for another icon (Copy) or sit on a filled mark (a checkbox).
 */
const Tick: React.FC<{
    on: boolean;
    size?: number;
    strokeWidth?: number;
    tone?: 'primary' | 'current';
    className?: string;
}> = ({ on, size = 16, strokeWidth = 2, tone = 'primary', className = '' }) => (
    <Check
        size={size}
        strokeWidth={strokeWidth}
        aria-hidden="true"
        data-on={on}
        className={`tick-draw shrink-0 ${tone === 'primary' ? PRIMARY : ''} ${className}`}
    />
);

export default Tick;
