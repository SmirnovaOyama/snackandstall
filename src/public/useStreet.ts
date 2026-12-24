// The street's data, the clock it runs by, and which of its stalls are asked for.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { api } from '../lib/api.ts';
import type { Street, StreetVendor, Tally } from '../shared/api.ts';
import type { KindId } from '../shared/kinds.ts';
import { fromGate, stallByVendor, type Stall } from '../shared/map.ts';
import { DAY, now, openAt, type Hours, type Moment } from '../shared/time.ts';

/** A stall holder and where they stand. */
export interface Place {
    vendor: StreetVendor;
    stall: Stall;
    /** Metres from the school gate; null when the map has none. */
    far: number | null;
}
export type Sort = 'score' | 'spent' | 'far';
export interface Asked {
    query: string;
    kinds: ReadonlySet<KindId>;
    sort: Sort;
}

export const sentence = (e: unknown): string => (e instanceof Error && e.message ? e.message : '出了点问题，请稍后再试。');

export function useStreet() {
    const [street, setStreet] = useState<Street | null>(null);
    const [error, setError] = useState<string | null>(null);
    const load = useCallback(() => {
        setError(null);
        api.street().then(setStreet, e => setError(sentence(e)));
    }, []);
    useEffect(load, [load]);
    /** What a vendor's reviews add up to, after one was written, changed or taken back here. */
    const setTally = useCallback((id: number, tally: Tally) => {
        setStreet(s => s && { ...s, vendors: s.vendors.map(v => (v.id === id ? { ...v, ...tally } : v)) });
    }, []);
    return { street, error, load, setTally };
}

/** Whether a media query holds, now and as it changes. */
export function useMedia(query: string): boolean {
    return useSyncExternalStore(
        fn => {
            const m = matchMedia(query);
            m.addEventListener('change', fn);
            return () => m.removeEventListener('change', fn);
        },
        () => matchMedia(query).matches,
        () => false,
    );
}

/** The time on the street, kept to the minute. */
export function useNow(): Moment {
    const [moment, setMoment] = useState(now);
    useEffect(() => {
        let timer = 0;
        const read = () => {
            clearTimeout(timer);
            const next = now();
            setMoment(was => (was.minute === next.minute && was.day === next.day ? was : next));
            timer = window.setTimeout(read, 60_000 - (Date.now() % 60_000) + 40);
        };
        read();
        document.addEventListener('visibilitychange', read);
        return () => {
            clearTimeout(timer);
            document.removeEventListener('visibilitychange', read);
        };
    }, []);
    return moment;
}

/** From the first opening to the last closing, on whole quarters of an hour. */
export function spanOf(all: readonly Hours[]): [number, number] {
    if (!all.length) return [360, DAY];
    const from = Math.min(...all.map(h => h.opens));
    const to = Math.max(...all.map(h => h.closes));
    return [Math.floor(from / 15) * 15, Math.max(Math.ceil(to / 15) * 15, Math.floor(from / 15) * 15 + 60)];
}
/** The street's day runs on past midnight: at 00:30, with stalls open till 01:00, it is still the evening before, 24:30. */
export const onTheDay = (m: Moment, end: number): Moment => (m.minute + DAY < end ? { minute: m.minute + DAY, day: (m.day + 6) % 7 } : m);

const plain = (s: string): string => s.toLowerCase().replace(/\s+/g, '');
/** A05 is found as a05, a5 and 5. */
const codes = (code: string): string[] => [plain(code), plain(code).replace(/0+(?=\d)/, '')];
/** The dishes that made a stall turn up in a search, or null when it isn't in it. */
function matches(p: Place, query: string): string[] | null {
    const q = plain(query);
    if (!q) return [];
    if (plain(p.vendor.name).includes(q) || codes(p.stall.code).some(c => c.startsWith(q))) return [];
    const dishes = p.vendor.dishes.filter(d => plain(d.name).includes(q)).map(d => d.id);
    return dishes.length ? dishes : null;
}

export interface Row extends Place {
    open: boolean;
    /** The dishes searched for that they sell. */
    found: string[];
}

export function usePlaces(street: Street | null, asked: Asked, moment: Moment) {
    const places = useMemo<Place[]>(() => {
        if (!street) return [];
        const stalls = stallByVendor(street.map);
        return street.vendors.flatMap(vendor => {
            const stall = stalls.get(vendor.id);
            return stall ? [{ vendor, stall, far: fromGate(street.map, stall) }] : [];
        });
    }, [street]);

    const { query, kinds, sort } = asked;
    const found = useMemo(
        () =>
            places.flatMap(p => {
                const dishes = kinds.size && !kinds.has(p.vendor.kind) ? null : matches(p, query);
                return dishes ? [{ ...p, found: dishes }] : [];
            }),
        [places, query, kinds],
    );
    const { minute, day } = moment;
    const rows = useMemo<Row[]>(() => {
        const last = Number.MAX_SAFE_INTEGER;
        const by: Record<Sort, (r: Row) => number> = {
            score: r => -(r.vendor.score ?? 0),
            spent: r => r.vendor.spent ?? last,
            far: r => r.far ?? last,
        };
        return found
            .map(p => ({ ...p, open: openAt(p.vendor, { minute, day }) }))
            .sort((a, b) => Number(b.open) - Number(a.open) || by[sort](a) - by[sort](b) || b.vendor.count - a.vendor.count || a.vendor.id - b.vendor.id);
    }, [found, minute, day, sort]);

    /** The vendors asked for, for the map; null when nothing is asked. */
    const match = useMemo(() => (query.trim() || kinds.size ? new Set(found.map(p => p.vendor.id)) : null), [found, query, kinds]);
    /** The hours of those asked for, for the day's scale. */
    const hours = useMemo(() => found.map(p => p.vendor), [found]);
    return { places, rows, match, hours };
}
