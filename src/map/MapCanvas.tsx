import { useEffect, useRef } from 'react';
import './map.css';
import { Stage } from './stage.ts';

interface Props {
    /** Gets the map once it's mounted. May return what to do when it goes. */
    onReady(stage: Stage): void | (() => void);
    /** What the map is, for screen readers. */
    label: string;
    className?: string;
}
/** The drawn map, filling its parent. Everything else is asked of the Stage it hands over. */
export function MapCanvas({ onReady, label, className }: Props) {
    const canvas = useRef<HTMLCanvasElement>(null);
    const ready = useRef(onReady);
    ready.current = onReady;
    useEffect(() => {
        const stage = new Stage(canvas.current!);
        const done = ready.current(stage);
        return () => {
            done?.();
            stage.destroy();
        };
    }, []);
    return <canvas ref={canvas} className={className ? `map-canvas ${className}` : 'map-canvas'} role="application" aria-label={label} tabIndex={0} />;
}

export default MapCanvas;
