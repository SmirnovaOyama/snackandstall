// The editor itself, apart from how it looks: the draft and its autosave, the
// tool in the hand, who's being placed, and the drawn map they all work on.
//
// There is one for the page's life. Going to another tab of the admin and back
// finds the draft, its steps back and anything not saved yet as they were.
import { api, Refused } from '../../lib/api.ts';
import { reducedMotion } from '../../lib/spring.ts';
import type { Insets, Press, StageApi } from '../../map/types.ts';
import type { AdminMap, AdminVendor } from '../../shared/api.ts';
import { kindOf } from '../../shared/kinds.ts';
import { AREA_KINDS, assign, byCode, EMPTY_MAP, isStall, MARK_KINDS, stallByVendor, stallsOf, uid, type MapDoc, type Pt, type Stall } from '../../shared/map.ts';
import { DAY } from '../../shared/time.ts';
import { Autosave } from './autosave.ts';
import { Carry } from './carry.ts';
import { Draft } from './draft.ts';
import { Flights, type Chip, type Goal } from './flights.ts';
import { Label } from './label.ts';
import { add, copies, drop, pick, put, shift } from './shape.ts';
import { areaTool } from './tools/area.ts';
import { assignTool, type AssignBench } from './tools/assign.ts';
import { markTool } from './tools/mark.ts';
import { roadTool } from './tools/road.ts';
import { selectTool } from './tools/select.ts';
import { stallTool } from './tools/stall.ts';
import { textTool } from './tools/text.ts';
import { traceTool } from './tools/trace.ts';
import type { Options, Tool, ToolId } from './tools/types.ts';
import { Trace } from './trace.ts';
import { Watched } from './watch.ts';

export type Mode = 'draw' | 'assign';
/** The room there is: for islands at both sides, for the list at one, or for neither. */
export type Size = 'wide' | 'middle' | 'narrow';
/** What's being asked of the server, apart from saving. */
export type Errand = 'publish' | 'revert' | 'latest' | 'sample';

const KEPT_AS = 'snackandstall-editor';
const FRESH: Options = { stall: { w: 3, h: 3, gap: 0.5 }, prefix: null, road: 6, area: 'ground', mark: 'gate', many: false };
function remembered(): Options {
    try {
        const o = JSON.parse(localStorage.getItem(KEPT_AS) ?? '{}') as Partial<Options>;
        const size = (n: unknown, lo: number, or: number) => (typeof n === 'number' && n >= lo && n <= 50 ? n : or);
        return {
            ...FRESH,
            stall: { w: size(o.stall?.w, 0.5, 3), h: size(o.stall?.h, 0.5, 3), gap: size(o.stall?.gap, 0, 0.5) },
            road: size(o.road, 0.5, FRESH.road),
            area: AREA_KINDS.find(k => k === o.area) ?? FRESH.area,
            mark: MARK_KINDS.find(k => k === o.mark) ?? FRESH.mark,
        };
    } catch {
        return FRESH;
    }
}
/** How clear of the islands what's chosen has to be, with the handles round it. */
const ROOM = 14;
const words = (e: unknown): string => (e instanceof Refused ? e.message : '没有成功，请再试一次。');
const isField = (el: Element | null): el is HTMLElement => el instanceof HTMLElement && el.matches('input, textarea, select, [contenteditable="true"]');

export class Desk extends Watched implements AssignBench {
    readonly draft = new Draft();
    readonly save = new Autosave((doc, rev) => api.saveMap(doc, rev));
    readonly flights = new Flights();
    readonly trace = new Trace();
    readonly label = new Label();

    ready: 'loading' | 'ready' | 'failed' = 'loading';
    /** Why the map couldn't be loaded. */
    why = '';
    errand: Errand | null = null;
    /** Why the last errand came to nothing, and which it was. */
    trouble: { of: Errand; why: string } | null = null;
    /** Nothing has changed since it was published just now. */
    fresh = false;

    mode: Mode = 'draw';
    toolId: ToolId = 'select';
    options: Options = remembered();

    vendors: AdminVendor[] = [];
    query = '';
    holding: number | null = null;
    /** A stall waiting for someone to be picked in the list. */
    asking: string | null = null;
    carry: Carry | null = null;

    /** Asks for the password again. */
    onExpired: (() => void) | null = null;
    /** Go up each time the cursor is wanted in the inspector's first field, and in the list's search. */
    edits = 0;
    searches = 0;
    /** Where a vendor's glyph and name are in the list, by their id. */
    readonly leads = new Map<number, HTMLElement>();
    list: HTMLElement | null = null;

    /** On anything but a wide map the inspector opens over it instead of beside it. */
    size: Size = 'wide';
    private drawn: StageApi | null = null;
    private ground: HTMLElement | null = null;
    private insets: Partial<Insets> = {};
    private kept = false;
    private spaced = false;
    private rest: (() => void) | null = null;
    private readonly tools: Record<ToolId, Tool> = {
        select: selectTool(this),
        stall: stallTool(this),
        road: roadTool(this),
        area: areaTool(this),
        text: textTool(this),
        mark: markTool(this),
    };
    private readonly assigning = assignTool(this);
    private readonly tracing = traceTool(this, this.trace);

    constructor() {
        super();
        this.draft.onDoc = doc => this.drawn?.setDoc(doc);
        this.draft.onChosen = ids => {
            this.drawn?.setChosen(ids);
            if (this.asking && !ids.includes(this.asking)) this.asking = null;
        };
        this.draft.onSettled = doc => {
            this.fresh = false;
            this.trouble = null;
            this.save.keep(doc);
        };
        this.save.watch(() => {
            if (this.save.state === 'failed' && this.save.status === 401) this.onExpired?.();
        });
        this.trace.watch(() => this.drawn?.redraw());
    }

    // ── the map from the server ──────────────────────────────────────────

    async load(): Promise<void> {
        // Left a moment ago with a save on its way: that comes first.
        const unsaved = !(await this.save.flush());
        try {
            const [m, vendors] = await Promise.all([api.map(), api.vendors()]);
            this.setVendors(vendors);
            if (!unsaved && !this.save.unsaved && (this.ready !== 'ready' || m.rev !== this.save.facts.rev)) this.take(m, this.ready !== 'ready');
            this.ready = 'ready';
        } catch (e) {
            this.expiredBy(e);
            if (this.ready !== 'ready') {
                this.ready = 'failed';
                this.why = words(e);
            }
        }
        void this.trace.load();
        this.tell();
    }
    private take(m: AdminMap, still = false): void {
        this.drop();
        this.save.start(m);
        this.draft.load(m.draft);
        if (!still) return;
        this.drawn?.setDoc(m.draft, true);
        this.fit(true);
    }
    private setVendors(vendors: AdminVendor[]): void {
        this.vendors = vendors;
        // Here it's about who stands where, not whether they're open now: every awning stays out.
        this.drawn?.setFaces(vendors.map(({ id, name, kind, score }) => ({ id, name, kind, score, opens: 0, closes: DAY, days: 127 })));
        this.tell();
    }
    private expiredBy(e: unknown): void {
        if (e instanceof Refused && e.status === 401) this.onExpired?.();
    }

    private async run<T>(of: Errand, act: () => Promise<T>): Promise<T | null> {
        if (this.errand) return null;
        this.settle();
        this.errand = of;
        this.trouble = null;
        this.tell();
        try {
            return await act();
        } catch (e) {
            this.expiredBy(e);
            // What stopped a save is said once, where saves are spoken of.
            if (this.save.state !== 'stale' && !(this.save.state === 'failed' && of === 'publish')) this.trouble = { of, why: words(e) };
            return null;
        } finally {
            this.errand = null;
            this.tell();
        }
    }
    async publish(): Promise<void> {
        if (await this.run('publish', () => this.save.then(rev => api.publishMap(rev)))) {
            this.fresh = !this.save.changed;
            this.tell();
        }
    }
    /** The draft becomes what readers see. ⌘Z brings it back. */
    async revert(): Promise<boolean> {
        const m = await this.run('revert', () => this.save.then(rev => api.revertMap(rev), true));
        if (m) this.draft.arrive(m.draft);
        return m !== null;
    }
    /** Someone else's map, in place of what couldn't be saved over it. */
    async latest(): Promise<void> {
        const got = await this.run('latest', () => Promise.all([api.map(), api.vendors()]));
        if (!got) return;
        this.setVendors(got[1]);
        this.take(got[0]);
        this.tell();
    }
    async addSample(): Promise<void> {
        const got = await this.run('sample', async () => {
            await this.save.flush();
            await api.addSample();
            return Promise.all([api.map(), api.vendors()]);
        });
        if (!got) return;
        this.setVendors(got[1]);
        this.take(got[0]);
        this.fit();
        this.tell();
    }

    // ── the drawn map ────────────────────────────────────────────────────

    /** The drawn map; only asked for while there is one. */
    get stage(): StageApi {
        return this.drawn!;
    }
    get hasStage(): boolean {
        return this.drawn !== null;
    }
    attach(stage: StageApi, ground: HTMLElement): void {
        this.drawn = stage;
        this.ground = ground;
        stage.mode = 'edit';
        stage.tool = p => this.press(p);
        stage.onTap = (item, p) => {
            this.tool.tap?.(item, p);
        };
        stage.onHoverMove = p => this.hover(p);
        stage.onHover = item => {
            const stall = item && isStall(item) ? item.id : null;
            stage.setHover(this.holding === null ? stall : null);
            if (this.holding !== null) stage.setInvite(stall);
        };
        stage.onView = () => this.carry?.move();
        stage.overlay = (ctx, v, ink) => {
            if (this.mode === 'draw') this.trace.paint(ctx, v);
            this.tool.paint?.(ctx, v, ink);
        };
        stage.setMoment({ minute: DAY / 2, day: 0 });
        this.setVendors(this.vendors);
        stage.setInsets(this.insets, true);
        stage.setDoc(this.draft.doc, true);
        stage.setChosen(this.draft.chosen);
        this.fit(true);
    }
    detach(stage: StageApi): void {
        if (this.drawn !== stage) return;
        this.drop();
        this.flights.clear();
        stage.tool = stage.onTap = stage.onHoverMove = stage.onHover = stage.onView = stage.overlay = null;
        this.drawn = this.ground = null;
    }
    setInsets(i: Partial<Insets>): void {
        const same = (Object.keys(i) as (keyof Insets)[]).every(k => this.insets[k] === i[k]);
        if (same) return;
        const first = !Object.keys(this.insets).length;
        this.insets = i;
        this.drawn?.setInsets(i, first);
        if (first) this.fit(true);
    }
    fit(still = false): void {
        // An empty map has no size of its own: about a lot's worth.
        const empty = !this.draft.doc.items.length;
        this.drawn?.fit(empty ? { x0: -32, y0: -20, x1: 32, y1: 20 } : undefined, still);
    }
    origin(): Pt {
        const r = this.ground?.getBoundingClientRect();
        return { x: r?.left ?? 0, y: r?.top ?? 0 };
    }

    // ── the hand ─────────────────────────────────────────────────────────

    get tool(): Tool {
        return this.mode === 'assign' ? this.assigning : this.trace.moving ? this.tracing : this.tools[this.toolId];
    }
    private press(p: Press): boolean {
        if (p.phase === 'down') {
            this.settle();
            this.kept = !this.spaced && this.tool.press(p);
            return this.kept;
        }
        if (!this.kept) return false;
        this.tool.press(p);
        if (p.phase !== 'move') {
            this.kept = false;
            this.reveal();
        }
        return true;
    }
    private hover(p: Press): void {
        this.cursorTo(this.spaced ? 'grab' : this.tool.hover?.(p) || '');
    }
    /** The mouse has left the map. */
    leave(): void {
        if (this.drawn && !this.kept) this.tool.hover?.(null);
    }
    private cursorTo(cursor: string): void {
        if (this.ground) this.ground.style.cursor = cursor;
    }
    /** A row of the list is pointed at: their stall comes up a little. */
    point(stall: string | null): void {
        this.drawn?.setHover(stall);
    }
    say(text: string | null, at?: Pt): void {
        this.label.say(text, at);
    }
    edit(): void {
        this.edits++;
        this.tell();
    }
    setOptions(o: Partial<Options>): void {
        this.options = { ...this.options, ...o };
        const { stall, road, area, mark } = this.options;
        try {
            localStorage.setItem(KEPT_AS, JSON.stringify({ stall, road, area, mark }));
        } catch {
            // Not remembered, then.
        }
        this.tell();
    }

    use(id: ToolId): void {
        this.settle();
        if (this.toolId === id && !this.trace.moving) return;
        // A road half drawn is a road.
        if (!(this.drawn && this.tool.finish?.())) this.drop();
        this.trace.move(false);
        this.toolId = id;
        if (id !== 'select') this.draft.choose([]);
        this.cursorTo('');
        this.drawn?.redraw();
        this.tell();
    }
    setMode(mode: Mode): void {
        if (mode === this.mode) return;
        this.settle();
        this.drop();
        this.mode = mode;
        this.holding = this.asking = null;
        this.trace.move(false);
        this.draft.choose([]);
        this.setOptions({ many: false });
        this.drawn?.setInvite(null);
        this.drawn?.redraw();
        this.tell();
    }
    /** Whatever is half done is forgotten. Returns whether there was anything. */
    drop(): boolean {
        this.kept = false;
        // Someone taken off a stall is in the tool's hand, which lets go of them itself.
        if (this.carry && !this.carry.from) {
            this.carry.cancel();
            return true;
        }
        return this.drawn !== null && this.tool.drop();
    }
    /** Lets what's being typed and what's still filling in come to an end, before something else begins. */
    settle(): void {
        const el = document.activeElement;
        if (isField(el) && el.closest('.ed')) el.blur();
        this.rest?.();
    }

    /** A picture from this device to trace over, in the middle of the clear part of the map. */
    usePicture(picture: Blob): void {
        const v = this.stage.view;
        const { top = 0, right = 0, bottom = 0, left = 0 } = this.insets;
        const middle = v.toGround({ x: (left + v.width - right) / 2, y: (top + v.height - bottom) / 2 });
        void this.trace.use(picture, v, middle, v.width - left - right);
    }
    moveTrace(on: boolean): void {
        this.settle();
        this.drop();
        this.draft.choose([]);
        this.trace.move(on);
        this.cursorTo('');
        this.tell();
    }

    // ── what's chosen ────────────────────────────────────────────────────

    choose(ids: readonly string[]): void {
        this.asking = null;
        this.draft.choose(ids);
        this.tell();
    }
    chosenStalls(): Stall[] {
        return pick(this.draft.doc, this.draft.chosen).filter(isStall);
    }
    remove(): void {
        this.draft.change(drop(this.draft.doc, this.draft.chosen));
    }
    /** Texts left with nothing in them. */
    dropBlank(): void {
        const { doc, chosen, busy } = this.draft;
        const blank = busy ? [] : doc.items.filter(i => i.t === 'text' && !i.text.trim() && !chosen.includes(i.id));
        if (blank.length) this.draft.change(drop(doc, blank.map(i => i.id)));
    }
    undo(): void {
        this.rest?.();
        if (!this.drop()) this.draft.undo();
    }
    redo(): void {
        this.rest?.();
        this.draft.redo();
    }
    duplicate(): void {
        const made = copies(this.draft.doc, this.draft.chosen);
        if (made.length) this.draft.change(add(this.draft.doc, made), { chosen: made.map(i => i.id) });
    }
    nudge(dx: number, dy: number): void {
        const { doc, chosen } = this.draft;
        this.draft.change(put(doc, pick(doc, chosen).map(i => shift(i, dx, dy))), { key: `nudge:${chosen.join()}` });
    }

    // ── who stands where ─────────────────────────────────────────────────

    vendor(id: number): AdminVendor | undefined {
        return this.vendors.find(v => v.id === id);
    }
    /** The vendors as listed: those without a stall, then those with one by its number. The gesture under way isn't in it. */
    listed(): { free: AdminVendor[]; placed: { vendor: AdminVendor; stall: Stall }[] } {
        const at = stallByVendor(this.draft.settled);
        const q = this.query.trim().toLowerCase();
        const seen = this.vendors.filter(v => !q || [v.name, kindOf(v.kind).name, at.get(v.id)?.code ?? ''].some(t => t.toLowerCase().includes(q)));
        return {
            free: seen.filter(v => !at.has(v.id)),
            placed: seen
                .flatMap(vendor => {
                    const stall = at.get(vendor.id);
                    return stall ? [{ vendor, stall }] : [];
                })
                .sort((a, b) => byCode(a.stall, b.stall)),
        };
    }
    find(query: string): void {
        this.query = query;
        this.tell();
    }
    /** A click in the list: to the stall that's waiting, or into the hand for the next stall pressed. */
    pickVendor(id: number): void {
        this.settle();
        const waiting = this.waiting();
        if (waiting) return this.station(id, waiting.id);
        this.holding = this.holding === id ? null : id;
        this.drawn?.setInvite(null);
        const at = this.holding === null ? null : stallByVendor(this.draft.doc).get(id);
        this.draft.choose([]);
        if (at) this.show(at.id);
        this.tell();
    }
    /** To the middle of the clear part, from no nearer than it's seen now. */
    private bring(id: string): void {
        this.drawn?.flyTo(id, this.drawn.view.scale);
    }
    /** Brings a stall into view if it isn't. */
    private show(id: string): void {
        const g = this.goalAt(id);
        if (!g || this.placeAt(g.x, g.y) !== 'map') this.bring(id);
    }
    /** Brings out what was just chosen from under an inspector that opened over it, once the hand is off it. */
    reveal(): void {
        const [one, more] = pick(this.draft.doc, this.draft.chosen);
        if (this.size === 'wide' || this.kept || this.carry || !one || more || one.t === 'road' || one.t === 'area') return;
        const r = this.drawn?.rectOf(one.id);
        if (!r) return;
        const [left, right, top, bottom] = [r.left - ROOM, r.right + ROOM, r.top - ROOM, r.bottom + ROOM];
        const clear = [left, right].every(x => [top, bottom].every(y => this.placeAt(x, y) === 'map'));
        if (!clear) this.bring(one.id);
    }
    /** The stall that whoever is picked next in the list goes to: one that's asked for someone else, or the only one chosen, if it's empty. */
    waiting(): Stall | null {
        const stalls = this.chosenStalls();
        if (this.asking) return stalls.find(s => s.id === this.asking) ?? null;
        return stalls.length === 1 && stalls[0]!.vendor === null ? stalls[0]! : null;
    }
    /** Asks for someone else for a stall: the next pick in the list goes there. */
    ask(stall: string): void {
        this.asking = this.asking === stall ? null : stall;
        this.holding = null;
        if (this.asking) this.searches++;
        this.tell();
    }

    /** Puts someone at a stall. Whoever stood there goes where they came from. `chip`: they're in the hand already. */
    station(id: number, stallId: string, chip?: Chip): void {
        this.settle();
        const doc = this.draft.doc;
        const to = stallsOf(doc).find(s => s.id === stallId);
        this.holding = this.asking = null;
        this.drawn?.setInvite(null);
        if (!to) return this.tell();
        const from = stallByVendor(doc).get(id);
        const there = () => this.goalAt(stallId);
        // On a phone the inspector would take the list's place, and the next one is still to come.
        const chosen = this.size === 'narrow' ? [] : [stallId];
        if (to.vendor === id) {
            if (chip) this.flights.land(chip, there);
            return this.choose(chosen);
        }
        const out = to.vendor;
        const leaving = out === null ? null : this.flights.lift(out, there() ?? this.homeOf(out));
        const coming = chip ?? this.flights.lift(id, (from && this.goalAt(from.id)) ?? this.homeOf(id));
        this.draft.change(assign(doc, stallId, id), { chosen });
        this.flights.land(coming, there);
        if (leaving && from) this.flights.land(leaving, () => this.goalAt(from.id));
        else if (leaving) this.flights.home(leaving, () => this.homeOf(leaving.vendor));
        this.tell();
    }
    /** Empties stalls: whoever stood there goes back to the list. */
    vacate(ids: readonly string[], chip?: Chip): void {
        this.settle();
        const doc = this.draft.doc;
        const held = pick(doc, ids).filter((i): i is Stall & { vendor: number } => isStall(i) && i.vendor !== null);
        if (!held.length) return;
        const chips = held.map(s => (chip?.vendor === s.vendor ? chip : this.flights.lift(s.vendor, this.goalAt(s.id) ?? this.homeOf(s.vendor))));
        this.draft.change(put(doc, held.map(s => ({ ...s, vendor: null }))));
        for (const c of chips) this.flights.home(c, () => this.homeOf(c.vendor));
        this.tell();
    }
    /** The empty stalls chosen, by number, and who would go to them: the list from its top. */
    pairs(): { stall: string; vendor: number }[] {
        const empty = this.chosenStalls().filter(s => s.vendor === null).sort(byCode);
        const { free } = this.listed();
        return empty.slice(0, free.length).map((s, i) => ({ stall: s.id, vendor: free[i]!.id }));
    }
    /** Fills them one after another. All of it is one step back. */
    fill(): void {
        this.settle();
        const pairs = this.pairs();
        if (!pairs.length) return;
        const key = `fill:${uid()}`;
        const next = () => {
            const { stall, vendor } = pairs.shift()!;
            const chip = this.flights.lift(vendor, this.homeOf(vendor));
            this.draft.change(assign(this.draft.doc, stall, vendor), { key });
            this.flights.land(chip, () => this.goalAt(stall));
        };
        const all = () => {
            clearInterval(timer);
            this.rest = null;
            while (pairs.length) next();
        };
        const timer = setInterval(() => (pairs.length ? next() : all()), Math.min(110, 1600 / pairs.length));
        this.rest = all;
        next();
        if (reducedMotion()) all();
    }

    /** Takes someone out of the list, from where their name stands. */
    lift(id: number, touch: boolean): Carry | null {
        if (!this.drawn || this.carry) return null;
        this.settle();
        this.holding = null;
        this.carry = new Carry(this, id, null, this.homeOf(id), touch);
        this.tell();
        return this.carry;
    }
    /** Takes someone off the stall they stand at, which is shown empty meanwhile. */
    liftFrom(stall: Stall, p: Press): Carry | null {
        const at = this.goalAt(stall.id);
        if (stall.vendor === null || !at || this.carry) return null;
        this.carry = new Carry(this, stall.vendor, stall.id, { ...at, size: 0.7 }, p.event.pointerType !== 'mouse');
        this.draft.live(put(this.draft.doc, [{ ...stall, vendor: null }]));
        this.tell();
        return this.carry;
    }
    refresh(): void {
        this.tell();
    }

    /** What's at a point of the window: the bare map, the list, or something else. */
    placeAt(x: number, y: number): 'map' | 'list' | null {
        const el = document.elementFromPoint(x, y);
        return this.list?.contains(el) ? 'list' : this.ground?.contains(el) ? 'map' : null;
    }
    /** The middle of a stall in the window, for a chip on its way into it. */
    goalAt(id: string): Goal | null {
        const r = this.drawn?.rectOf(id);
        return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2, size: 0.55 } : null;
    }
    /** The middle of someone's name in the list, or the edge of the list nearest to it when it's scrolled out of view. */
    homeOf(id: number): Goal {
        const r = this.leads.get(id)?.getBoundingClientRect();
        const box = this.list?.getBoundingClientRect();
        if (!r || !box) return { x: box ? box.left + box.width / 2 : 0, y: box ? box.top + box.height / 2 : innerHeight / 2 };
        return { x: r.left + r.width / 2, y: Math.min(box.bottom - 24, Math.max(box.top + 24, r.top + r.height / 2)) };
    }

    // ── keys ─────────────────────────────────────────────────────────────

    /** Returns whether the key was for the editor. */
    key(e: KeyboardEvent): boolean {
        if (e.isComposing || !this.drawn || this.ready !== 'ready') return false;
        const typing = isField(e.target as Element | null);
        const mod = e.metaKey || e.ctrlKey;
        const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
        if (key === 'Escape') return !typing && this.back();
        if (mod && key === 's') {
            void this.save.flush();
            return true;
        }
        if (typing) return false;
        if (mod && (key === 'z' || key === 'y')) {
            if (key === 'y' || e.shiftKey) this.redo();
            else this.undo();
            return true;
        }
        if (mod && key === 'a') {
            if (this.mode === 'draw') this.use('select');
            this.choose(stallsOf(this.draft.doc).map(s => s.id));
            return true;
        }
        const some = this.draft.chosen.length > 0;
        if (key === 'Delete' || key === 'Backspace') {
            if (!some || mod) return false;
            if (this.mode === 'draw') this.remove();
            else this.vacate(this.draft.chosen);
            return true;
        }
        if (this.mode === 'draw') {
            if (mod && key === 'd') {
                this.duplicate();
                return true;
            }
            const step = ARROWS[key];
            if (step && some && !mod) {
                const by = e.shiftKey ? 5 : 0.5;
                this.nudge(step.x * by, step.y * by);
                return true;
            }
            if (key === 'Enter' && this.tool.finish) return this.tool.finish();
            const tool = mod || e.altKey ? undefined : KEYS[key];
            if (tool) {
                this.use(tool);
                return true;
            }
        }
        if (mod || e.altKey) return false;
        if (key === ' ') {
            // A button reached with the keyboard is pressed with it, as anywhere.
            if ((e.target as Element | null)?.matches?.('button:focus-visible, a:focus-visible')) return false;
            this.hold(true);
            return true;
        }
        if (key === '+' || key === '=') this.drawn.zoomBy(1.5);
        else if (key === '-') this.drawn.zoomBy(1 / 1.5);
        else if (key === '0') this.fit();
        else return false;
        return true;
    }
    keyUp(e: KeyboardEvent): boolean {
        if (e.key !== ' ' || !this.spaced) return false;
        this.hold(false);
        return true;
    }
    /** Space held: the hand moves the map, whatever tool is out. */
    hold(on: boolean): void {
        if (this.spaced === on) return;
        this.spaced = on;
        if (!this.kept) this.cursorTo(on ? 'grab' : '');
        if (on && this.drawn) this.tool.hover?.(null);
    }
    /** Esc: one thing at a time. */
    private back(): boolean {
        if (this.drop()) return true;
        if (this.holding !== null || this.asking) {
            this.holding = this.asking = null;
            this.drawn?.setInvite(null);
            this.tell();
        } else if (this.trace.moving) this.trace.move(false);
        else if (this.mode === 'draw' && this.toolId !== 'select') this.use('select');
        else if (this.draft.chosen.length) this.choose([]);
        else return false;
        return true;
    }
}
const ARROWS: Record<string, Pt> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };
export const KEYS: Record<string, ToolId> = { v: 'select', s: 'stall', r: 'road', a: 'area', t: 'text', f: 'mark' };

let desk: Desk | null = null;
export const theDesk = (): Desk => (desk ??= new Desk());
export const isEmpty = (doc: MapDoc): boolean => doc === EMPTY_MAP || !doc.items.length;
