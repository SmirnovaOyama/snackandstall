import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { back, go, usePath, vendorIn } from '../lib/router.ts';
import { MapCanvas } from '../map/MapCanvas.tsx';
import type { Face, StageApi } from '../map/types.ts';
import { MARK_NAMES, type Stall } from '../shared/map.ts';
import { MapButtons, WholeMap } from './MapButtons.tsx';
import { opening } from './opening.ts';
import { Island, Pane } from './Pane.tsx';
import { Peek, type Peeked } from './Peek.tsx';
import { Sheet, type SheetHandle } from './Sheet.tsx';
import type { Stop } from './sheetHand.ts';
import { StallList } from './StallList.tsx';
import { BackTitle, StallPage } from './StallPage.tsx';
import { onTheDay, spanOf, useMedia, useNow, usePlaces, useStreet, type Asked } from './useStreet.ts';
import './public.css';

/** What the island takes of a wide window: 25rem, and 12px on either side. */
const SIDE = 424;

/** The page: the map over the whole window, and what is known about its stalls on an island that floats on it. */
export default function Street() {
    const { street, error, load, setTally } = useStreet();
    const wide = useMedia('(min-width: 900px)');
    const chosen = vendorIn(usePath());

    const [asked, setAsked] = useState<Asked>({ query: '', kinds: new Set(), sort: 'score' });
    const [at, setAt] = useState<number | null>(null);
    const vendors = street?.vendors;
    const span = useMemo(() => spanOf(vendors ?? []), [vendors]);
    const { minute, day } = onTheDay(useNow(), span[1]);
    const moment = useMemo(() => ({ minute: at ?? minute, day }), [at, minute, day]);
    const { places, rows, match, hours } = usePlaces(street, asked, moment);
    const gate = useMemo(() => {
        const mark = street?.map.items.find(i => i.t === 'mark' && i.kind === 'gate');
        return mark?.t === 'mark' ? mark.name || MARK_NAMES.gate : null;
    }, [street?.map]);
    const place = chosen === null ? undefined : places.find(p => p.vendor.id === chosen);

    // What's pointed at: a stall on the map, or a row of the list.
    const [over, setOver] = useState<Stall | null>(null);
    const [row, setRow] = useState<number | null>(null);
    const pointed = useMemo(
        () => (over?.vendor ? { id: over.vendor, on: 'map' as const } : row !== null ? { id: row, on: 'list' as const } : null),
        [over, row],
    );
    const peeked = useMemo<Peeked | null>(
        () => (over && (over.vendor === null || over.vendor !== chosen) ? { stall: over, vendor: vendors?.find(v => v.id === over.vendor) ?? null } : null),
        [over, vendors, chosen],
    );

    // ── the page's own movements ─────────────────────────────────────────
    const sheet = useRef<SheetHandle>(null);
    const listTop = useRef(0);
    const listStop = useRef<Stop>('low');
    const was = useRef(chosen);
    const enter = useRef('');
    const left = useRef<number | null>(null);
    if (was.current !== chosen) {
        enter.current = chosen === null ? 'view-enter-backward' : 'view-enter-forward';
        left.current = was.current;
    }
    useLayoutEffect(() => {
        const from = was.current;
        was.current = chosen;
        if (from === chosen || !sheet.current) return;
        // Opened, a stall is read with the map still in sight. The list comes back as it was left.
        if (from === null) listStop.current = sheet.current.stop;
        if (from === null || chosen === null) sheet.current.go(chosen === null ? listStop.current : 'half');
    }, [chosen]);
    const open = useCallback((id: number) => {
        setRow(null);
        go(`/v/${id}`, was.current === null ? 'push' : 'replace');
    }, []);
    /** Something is being written: a tap beside a stall doesn't put it away. */
    const writing = useRef(false);

    useEffect(() => {
        if (street) document.title = place ? `${place.vendor.name} - ${street.title}` : street.title;
    }, [street, place]);
    useEffect(() => {
        if (chosen === null) return;
        const key = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && !e.defaultPrevented) back();
        };
        window.addEventListener('keydown', key);
        return () => window.removeEventListener('keydown', key);
    }, [chosen]);

    // ── the map ──────────────────────────────────────────────────────────
    const [stage, setStage] = useState<StageApi | null>(null);
    const covered = useRef(0);
    const onInset = (bottom: number) => {
        covered.current = bottom;
        stage?.setInsets({ bottom }, true);
        seek();
    };
    // Once a filter has settled with none of its stalls in sight, the map goes to the nearest.
    // Told by what was asked for: the set itself is made anew as the clock moves on.
    const sought = useRef({ asked: '', timer: 0 });
    const seek = () => {
        window.clearTimeout(sought.current.timer);
        const now = match ? [asked.query.trim(), ...[...asked.kinds].sort()].join('|') : '';
        if (!now) sought.current.asked = '';
        if (!stage || !match?.size || chosen !== null || sought.current.asked === now) return;
        sought.current.timer = window.setTimeout(() => {
            const { view } = stage;
            const x0 = wide ? SIDE : 0;
            const y1 = view.height - (wide ? 0 : covered.current);
            // Under the sheet there's nothing to see: it's looked for again when the sheet comes down.
            if (y1 < 160) return;
            sought.current.asked = now;
            const mid = { x: (x0 + view.width) / 2, y: y1 / 2 };
            const found = places
                .filter(p => match.has(p.vendor.id))
                .map(({ stall }) => ({ stall, at: view.toScreen(stall) }))
                .sort((a, b) => Math.hypot(a.at.x - mid.x, a.at.y - mid.y) - Math.hypot(b.at.x - mid.x, b.at.y - mid.y));
            const seen = found.some(({ at }) => at.x > x0 && at.x < view.width && at.y > 0 && at.y < y1);
            if (found[0] && !seen) stage.flyTo(found[0].stall.id, view.scale);
        }, 260);
    };
    useEffect(() => {
        const waiting = sought.current;
        return () => window.clearTimeout(waiting.timer);
    }, []);
    useLayoutEffect(() => {
        stage?.setInsets({ top: 0, right: 0, left: wide ? SIDE : 0, bottom: wide ? 0 : covered.current }, true);
    }, [stage, wide]);
    const faces = useMemo<Face[]>(() => (vendors ?? []).map(({ id, name, kind, score, opens, closes, days }) => ({ id, name, kind, score, opens, closes, days })), [vendors]);
    useEffect(() => stage?.setFaces(faces), [stage, faces]);
    useEffect(() => stage?.setMoment(moment), [stage, moment]);
    const map = street?.map;
    const opened = useRef<StageApi | null>(null);
    useEffect(() => {
        if (!stage || !map) return;
        stage.setDoc(map);
        if (opened.current === stage) return;
        opened.current = stage;
        // A wide window has room for all of it, and a link to one stall sets out from all of it.
        const near = wide || was.current !== null ? undefined : opening(map, stage.view.width, stage.view.height - covered.current);
        stage.fit(near, true);
        // A fit is kept to as the sheet takes more or less of the map. This view is only slid along, and stays as near as it is.
        if (near) stage.zoomBy(1);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [stage, map]);
    useEffect(() => {
        stage?.setMatch(match);
        seek();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [stage, match]);
    const lifted = over?.id ?? places.find(p => p.vendor.id === row)?.stall.id ?? null;
    useEffect(() => stage?.setHover(lifted), [stage, lifted]);
    const ringed = place?.stall.id;
    useEffect(() => {
        if (!stage) return;
        stage.setChosen(ringed ? [ringed] : []);
        if (ringed) stage.flyTo(ringed);
    }, [stage, ringed]);
    useEffect(() => {
        if (!stage) return;
        stage.onHover = item => setOver(item?.t === 'stall' ? item : null);
        stage.onTap = item => {
            if (item?.t === 'stall' && item.vendor !== null) open(item.vendor);
            else if (was.current !== null && !writing.current) back();
        };
        return () => {
            stage.onHover = null;
            stage.onTap = null;
        };
    }, [stage, open]);

    const page = !street ? (
        <Waiting error={error} onRetry={load} />
    ) : street.publishedAt === null || !street.map.items.length ? (
        <Pane head={<h1 className="page-title">{street.title}</h1>}>
            <p className="pb-4 text-sm text-muted">地图还没有发布。</p>
        </Pane>
    ) : chosen === null ? (
        <StallList
            key="list"
            enter={enter.current}
            from={left.current}
            top={listTop}
            {...{ street, places, rows, hours, asked, gate, span, moment, now: minute, at, pointed }}
            onAsk={setAsked}
            onAt={setAt}
            onPoint={setRow}
            onOpen={open}
        />
    ) : place ? (
        <StallPage
            key={chosen}
            enter={enter.current}
            {...{ place, gate, moment, writing }}
            live={at === null}
            onWrite={() => sheet.current?.go('full')}
            onBack={() => back()}
            onTally={setTally}
        />
    ) : (
        <Pane key="none" enter={enter.current} head={<BackTitle title="没有找到这个摊位" came={enter.current !== ''} onBack={() => back()} />}>
            <p className="pb-4 text-sm text-muted">它可能已经不在地图上了。</p>
        </Pane>
    );

    return (
        <main className="street">
            <MapCanvas className="street-map" label="摊位地图" onReady={setStage} />
            {wide ? (
                <>
                    <Island>{page}</Island>
                    <MapButtons stage={stage} />
                    {stage && <Peek stage={stage} at={peeked} moment={moment} left={SIDE} />}
                </>
            ) : (
                <Sheet ref={sheet} starts={chosen === null ? 'low' : 'half'} corner={<WholeMap stage={stage} />} onInset={onInset}>
                    {page}
                </Sheet>
            )}
        </main>
    );
}

/** The island before there is anything to put in it, or when it couldn't be had. */
function Waiting({ error, onRetry }: { error: string | null; onRetry: () => void }) {
    if (error)
        return (
            <Pane head={<h1 className="page-title">{document.title}</h1>}>
                <p className="text-sm text-muted" role="alert">
                    {error}
                </p>
                <button type="button" className="btn-secondary tap-target mt-4 mb-6" onClick={onRetry}>
                    重试
                </button>
            </Pane>
        );
    return (
        <Pane
            head={
                <div aria-label="正在载入" role="status">
                    <span className="blank h-7 w-28" />
                    <span className="blank mt-2.5 h-4 w-48" />
                    <span className="blank mt-4 h-8 w-full" />
                    <span className="mt-4.5 mb-1.5 flex gap-2">
                        {[72, 64, 72, 64].map((w, i) => (
                            <span key={i} className="blank h-8 rounded-full!" style={{ width: w }} />
                        ))}
                    </span>
                </div>
            }
        >
            <div aria-hidden="true" className="pt-24">
                {Array.from({ length: 6 }, (_, i) => (
                    <div key={i} className="flex items-center gap-3 py-3">
                        <span className="blank size-10 rounded-md!" />
                        <span className="flex-1">
                            <span className="blank h-4 w-24" />
                            <span className="blank mt-2 h-3 w-36" />
                        </span>
                    </div>
                ))}
            </div>
        </Pane>
    );
}
