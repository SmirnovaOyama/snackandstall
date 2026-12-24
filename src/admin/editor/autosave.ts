// Keeps the draft on the server. A save goes out 800 ms after the last change,
// and never two at once: each carries the number the one before came back with,
// so two together would refuse each other.
import { Refused } from '../../lib/api.ts';
import type { AdminMap } from '../../shared/api.ts';
import type { MapDoc } from '../../shared/map.ts';
import { Watched } from './watch.ts';

/** `stale`: someone else saved in between, and nothing more goes out until their map is in. */
export type Saving = 'saved' | 'saving' | 'failed' | 'stale';
type Facts = Pick<AdminMap, 'rev' | 'savedAt' | 'publishedAt' | 'changed'>;

/** After a failure that may pass (no network, the server down): again after this long, then twice that, up to half a minute. */
const AGAIN_MS = 4000;

export class Autosave extends Watched {
    state: Saving = 'saved';
    /** Why the last save didn't go through: a sentence, and the server's answer. */
    why = '';
    status = 0;
    facts: Facts = { rev: 0, savedAt: null, publishedAt: null, changed: false };

    private waiting: MapDoc | null = null;
    private sending = false;
    private due = 0;
    private tries = 0;
    private timer: ReturnType<typeof setTimeout> | undefined;
    private idle: ((ok: boolean) => void)[] = [];
    private send: (doc: MapDoc, rev: number) => Promise<AdminMap>;
    private delay: number;

    constructor(send: (doc: MapDoc, rev: number) => Promise<AdminMap>, delay = 800) {
        super();
        this.send = send;
        this.delay = delay;
    }

    get unsaved(): boolean {
        return this.waiting !== null || this.sending;
    }
    /** Whether readers see something else than what's drawn here. */
    get changed(): boolean {
        return this.waiting !== null || this.facts.changed;
    }

    /** Starts from a map just read. */
    start(m: AdminMap): void {
        clearTimeout(this.timer);
        this.waiting = null;
        this.tries = 0;
        this.took(m);
        this.set('saved');
    }
    keep(doc: MapDoc): void {
        this.waiting = doc;
        this.due = Date.now() + this.delay;
        this.tries = 0;
        // What went wrong stays on show until a save gets through.
        if (this.state === 'saved') this.set('saving');
        else this.tell();
        this.pump();
    }
    /** Sends what's waiting now. Resolves to whether everything is saved. */
    flush(): Promise<boolean> {
        if (this.state === 'stale') return Promise.resolve(false);
        if (!this.unsaved) return Promise.resolve(true);
        this.due = this.tries = 0;
        if (!this.sending) this.set('saving');
        return new Promise(done => {
            this.idle.push(done);
            this.pump();
        });
    }
    /**
     * Something else that goes by the map's number, with no save beside it:
     * publishing, once everything is saved, or putting the draft back, which
     * needs none of what's still waiting (`instead`).
     */
    async then(act: (rev: number) => Promise<AdminMap>, instead = false): Promise<AdminMap> {
        const dropped = instead ? this.waiting : null;
        if (instead) this.waiting = null;
        const ready = await this.flush();
        if (!ready && !(instead && this.state === 'failed')) {
            this.waiting ??= dropped;
            throw new Refused(this.state === 'stale' ? 409 : this.status, this.why);
        }
        if (instead) this.waiting = null;
        this.sending = true;
        try {
            const m = await act(this.facts.rev);
            this.took(m);
            if (!this.waiting) this.set('saved');
            return m;
        } catch (e) {
            this.waiting ??= dropped;
            if (e instanceof Refused && e.status === 409) this.set('stale', e.message, 409);
            throw e;
        } finally {
            this.sending = false;
            this.pump();
            this.tell();
        }
    }

    private pump(): void {
        clearTimeout(this.timer);
        if (this.sending || this.state === 'stale') return;
        if (!this.waiting) return this.settle(true);
        const rest = this.due - Date.now();
        // Refused for what's in it: sending the same again would be refused again.
        if (rest === Infinity) return;
        if (rest > 0) this.timer = setTimeout(() => this.pump(), rest);
        else void this.put(this.waiting);
    }
    private async put(doc: MapDoc): Promise<void> {
        this.waiting = null;
        this.sending = true;
        try {
            this.took(await this.send(doc, this.facts.rev));
            this.sending = false;
            this.tries = 0;
            this.set(this.waiting ? 'saving' : 'saved');
        } catch (e) {
            this.sending = false;
            // A change made meanwhile has everything in it that this one had.
            this.waiting ??= doc;
            const status = e instanceof Refused ? e.status : 0;
            this.set(status === 409 ? 'stale' : 'failed', e instanceof Error ? e.message : String(e), status);
            this.settle(false);
            const passing = status === 0 || status >= 500;
            this.due = passing ? Math.max(this.due, Date.now() + Math.min(30_000, AGAIN_MS * 2 ** this.tries++)) : Infinity;
        }
        this.pump();
    }
    private took(m: AdminMap): void {
        this.facts = { rev: m.rev, savedAt: m.savedAt, publishedAt: m.publishedAt, changed: m.changed };
    }
    private settle(ok: boolean): void {
        for (const done of this.idle.splice(0)) done(ok);
    }
    private set(state: Saving, why = '', status = 0): void {
        this.state = state;
        this.why = why;
        this.status = status;
        this.tell();
    }
}
