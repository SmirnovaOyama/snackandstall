import type { CSSProperties } from 'react';
import { kindOf, type KindId } from '../shared/kinds.ts';
import { StreetIcon } from './icons/StreetIcon.tsx';

/** What a stall sells, as its glyph in the colour its awning has on the map. Drawn large, it takes a finer pen. */
export function KindMark({ kind, size = 40 }: { kind: KindId; size?: number }) {
    return <StreetIcon name={kind} size={size} strokeWidth={size > 32 ? 1.4 : 1.6} className="kind-mark" style={{ '--c': kindOf(kind).color, '--size': `${size}px` } as CSSProperties} />;
}
