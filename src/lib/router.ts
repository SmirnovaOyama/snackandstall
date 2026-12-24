// The addresses: / is the map, /v/12 a stall holder on it, /admin/… the back office.
import { useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();
const tell = () => listeners.forEach(fn => fn());
if (typeof window !== 'undefined') window.addEventListener('popstate', tell);

/** How deep into the page this visit has gone, so Back stays on the page. */
let depth = 0;

export function go(path: string, how: 'push' | 'replace' = 'push'): void {
    if (path === location.pathname) return;
    if (how === 'push') {
        depth++;
        history.pushState(null, '', path);
    } else history.replaceState(null, '', path);
    tell();
}
/** Back where the reader came from, or to `home` when they opened this address directly. */
export function back(home = '/'): void {
    if (depth > 0) {
        depth--;
        history.back();
    } else go(home, 'replace');
}
export function usePath(): string {
    return useSyncExternalStore(
        fn => {
            listeners.add(fn);
            return () => void listeners.delete(fn);
        },
        () => location.pathname,
        () => '/',
    );
}
/** The id in /v/12, or null on any other address. */
export const vendorIn = (path: string): number | null => {
    const m = /^\/v\/(\d+)\/?$/.exec(path);
    return m ? Number(m[1]) : null;
};
