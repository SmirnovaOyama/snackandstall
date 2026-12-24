// The map being drawn, what's chosen on it, and every step back.
//
// A gesture (a drag, a row being laid) is one step however many times it
// changed the map on the way: begin, live, live, live, commit. Everything else
// goes through `change`.
import { EMPTY_MAP, type MapDoc } from '../../shared/map.ts';
import { Watched } from './watch.ts';

interface Step {
    doc: MapDoc;
    chosen: readonly string[];
}
/** Steps kept. The maps in them share every item that didn't change, so they cost little. */
const KEPT = 300;
/** Changes of the same thing closer together than this, letters typed into a name, are one step. */
const SAME_STEP_MS = 1500;

export class Draft extends Watched {
    doc: MapDoc = EMPTY_MAP;
    chosen: readonly string[] = [];
    /** Every change, as it happens: for the drawn map. */
    onDoc: ((doc: MapDoc) => void) | null = null;
    onChosen: ((ids: readonly string[]) => void) | null = null;
    /** Every change that's here to stay: for the autosave. */
    onSettled: ((doc: MapDoc) => void) | null = null;

    private past: Step[] = [];
    private ahead: Step[] = [];
    private start: Step | null = null;
    private last: { key: string; at: number } | null = null;

    get canUndo(): boolean {
        return this.past.length > 0 || this.start !== null;
    }
    get canRedo(): boolean {
        return this.ahead.length > 0 && this.start === null;
    }
    /** Whether a gesture is under way. */
    get busy(): boolean {
        return this.start !== null;
    }
    /** The map without the gesture under way. */
    get settled(): MapDoc {
        return this.start?.doc ?? this.doc;
    }

    /** Another map altogether, with nothing to go back to. */
    load(doc: MapDoc): void {
        this.past = [];
        this.ahead = [];
        this.start = this.last = null;
        this.show(doc, []);
    }
    choose(ids: readonly string[]): void {
        if (ids.length === this.chosen.length && ids.every((id, i) => id === this.chosen[i])) return;
        this.chosen = ids;
        this.onChosen?.(ids);
        this.tell();
    }

    begin(): void {
        this.start ??= { doc: this.doc, chosen: this.chosen };
    }
    live(doc: MapDoc, chosen: readonly string[] = this.chosen): void {
        this.begin();
        this.show(doc, chosen);
    }
    commit(): void {
        const from = this.start;
        this.start = null;
        if (!from) return;
        if (from.doc !== this.doc) {
            this.remember(from);
            this.last = null;
            this.onSettled?.(this.doc);
        }
        this.tell();
    }
    /** Drops the gesture: the map and what was chosen are as they were before it. */
    cancel(): void {
        const from = this.start;
        this.start = null;
        if (from) this.show(from.doc, from.chosen);
    }

    /** A map from the server, as a step one can go back from. It's saved there already. */
    arrive(doc: MapDoc): void {
        if (this.start) this.cancel();
        this.remember({ doc: this.doc, chosen: this.chosen });
        this.last = null;
        this.show(doc, []);
    }
    /** One step. Changes with the same key, one soon after the other, count as one. */
    change(doc: MapDoc, { chosen = this.chosen, key }: { chosen?: readonly string[]; key?: string } = {}): void {
        if (this.start) this.commit();
        if (doc === this.doc) return this.choose(chosen);
        const now = Date.now();
        const same = key !== undefined && this.last?.key === key && now - this.last.at < SAME_STEP_MS && this.past.length > 0;
        if (!same) this.remember({ doc: this.doc, chosen: this.chosen });
        this.last = key === undefined ? null : { key, at: now };
        this.show(doc, chosen);
        this.onSettled?.(doc);
    }

    undo(): void {
        if (this.start) return this.cancel();
        this.step(this.past, this.ahead);
    }
    redo(): void {
        if (!this.start) this.step(this.ahead, this.past);
    }

    private step(from: Step[], to: Step[]): void {
        const next = from.pop();
        if (!next) return;
        to.push({ doc: this.doc, chosen: this.chosen });
        this.last = null;
        this.show(next.doc, next.chosen);
        this.onSettled?.(next.doc);
    }
    private remember(step: Step): void {
        this.past.push(step);
        if (this.past.length > KEPT) this.past.shift();
        this.ahead = [];
    }
    private show(doc: MapDoc, chosen: readonly string[]): void {
        const moved = doc !== this.doc;
        this.doc = doc;
        const ids = new Set(doc.items.map(i => i.id));
        const kept = chosen.every(id => ids.has(id)) ? chosen : chosen.filter(id => ids.has(id));
        const other = kept !== this.chosen;
        this.chosen = kept;
        if (moved) this.onDoc?.(doc);
        if (other) this.onChosen?.(kept);
        this.tell();
    }
}
