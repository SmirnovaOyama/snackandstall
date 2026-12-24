import { useSyncExternalStore } from 'react';

/** Something the islands show that changes outside React: they draw again each time it tells them to. */
export class Watched {
    private listeners = new Set<() => void>();
    private count = 0;
    watch = (fn: () => void): (() => void) => {
        this.listeners.add(fn);
        return () => void this.listeners.delete(fn);
    };
    version = (): number => this.count;
    protected tell(): void {
        this.count++;
        for (const fn of [...this.listeners]) fn();
    }
}

export const useWatched = (w: Watched): number => useSyncExternalStore(w.watch, w.version);
