import type { CSSProperties } from 'react';
import { StreetIcon } from '../components/icons/StreetIcon.tsx';
import { kindOf, type KindId } from '../shared/kinds.ts';

/** What a stall sells, as its glyph on a tint of its colour: the colour its awning has on the map. */
export function KindMark({ kind }: { kind: KindId }) {
    return (
        <span className="kind-mark" style={{ '--c': kindOf(kind).color } as CSSProperties} aria-hidden="true">
            <StreetIcon name={kind} size={22} />
        </span>
    );
}
