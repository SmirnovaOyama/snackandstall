import { Expand, Minus, Plus } from '../components/icons';
import type { StageApi } from '../map/types.ts';

/** Closer, further off, and all of it: one small island on the map. */
export function MapButtons({ stage }: { stage: StageApi | null }) {
    return (
        <div className="island map-buttons">
            <button type="button" aria-label="放大" onClick={() => stage?.zoomBy(2)}>
                <Plus size={22} />
            </button>
            <button type="button" aria-label="缩小" onClick={() => stage?.zoomBy(0.5)}>
                <Minus size={22} />
            </button>
            <button type="button" aria-label="整张地图" onClick={() => stage?.fit()}>
                <Expand size={22} />
            </button>
        </div>
    );
}
/** A phone zooms with two fingers, and needs only the way back to the whole map. */
export function WholeMap({ stage }: { stage: StageApi | null }) {
    return (
        <button type="button" className="island whole-map" aria-label="整张地图" onClick={() => stage?.fit()}>
            <Expand size={22} />
        </button>
    );
}
