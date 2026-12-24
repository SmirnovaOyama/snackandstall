// 底图: a picture laid under the drawing to trace over. It never leaves this
// device: the picture is kept in the browser's own database, and nothing of it
// is in the map that's saved.
import type { View } from '../../map/types.ts';
import type { Pt } from '../../shared/map.ts';
import { Watched } from './watch.ts';

interface Kept {
    picture: Blob;
    /** Its middle on the ground, and how wide it is there, in metres. */
    x: number;
    y: number;
    width: number;
    /** 0 to 1. */
    faint: number;
}
const open = (): Promise<IDBDatabase> =>
    new Promise((done, fail) => {
        const r = indexedDB.open('snackandstall-editor', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('trace');
        r.onsuccess = () => done(r.result);
        r.onerror = () => fail(r.error);
    });
async function ask<T>(mode: IDBTransactionMode, make: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await open();
    try {
        return await new Promise<T>((done, fail) => {
            const r = make(db.transaction('trace', mode).objectStore('trace'));
            r.onsuccess = () => done(r.result);
            r.onerror = () => fail(r.error);
        });
    } finally {
        db.close();
    }
}

export class Trace extends Watched {
    kept: Kept | null = null;
    /** The hand moves the picture now, not the map. */
    moving = false;
    /** Why a picture couldn't be used: a sentence. */
    trouble = '';
    private image: ImageBitmap | null = null;
    private timer: ReturnType<typeof setTimeout> | undefined;
    private read = false;

    async load(): Promise<void> {
        if (this.read) return;
        this.read = true;
        const kept = await ask<Kept | undefined>('readonly', s => s.get('picture')).catch(() => undefined);
        if (!kept || this.kept) return;
        this.image = await createImageBitmap(kept.picture).catch(() => null);
        if (this.image) this.kept = kept;
        this.tell();
    }
    /** A new picture, in the middle of what's in view and nearly as wide. */
    async use(picture: Blob, v: View, middle: Pt, clear: number): Promise<void> {
        const image = await createImageBitmap(picture).catch(() => null);
        this.trouble = image ? '' : '无法打开这个文件，请选择一张图片。';
        if (image) {
            this.image?.close();
            this.image = image;
            const width = Math.max(1, Math.round((clear * 0.9) / v.scale));
            this.set({ picture, x: middle.x, y: middle.y, width, faint: this.kept?.faint ?? 0.4 });
        }
        this.tell();
    }
    set(change: Partial<Kept>): void {
        const next = { ...this.kept, ...change } as Kept;
        this.kept = next;
        this.tell();
        clearTimeout(this.timer);
        // Some browsers keep nothing in a private window: the picture is then there until the page closes.
        this.timer = setTimeout(() => void ask('readwrite', s => s.put(next, 'picture')).catch(() => {}), 250);
    }
    move(on: boolean): void {
        this.moving = on && this.kept !== null;
        this.tell();
    }
    remove(): void {
        clearTimeout(this.timer);
        this.image?.close();
        this.image = this.kept = null;
        this.moving = false;
        this.trouble = '';
        void ask('readwrite', s => s.delete('picture')).catch(() => {});
        this.tell();
    }
    paint(ctx: CanvasRenderingContext2D, v: View): void {
        const { kept, image } = this;
        if (!kept || !image) return;
        const c = v.toScreen(kept);
        const w = kept.width * v.scale;
        const h = (w * image.height) / image.width;
        ctx.save();
        ctx.globalAlpha = kept.faint;
        // As if it lay under the map: its lines show through, its white paper doesn't cover what's drawn. On a dark map that would leave nothing to see.
        if (!document.documentElement.classList.contains('dark')) ctx.globalCompositeOperation = 'multiply';
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(image, c.x - w / 2, c.y - h / 2, w, h);
        ctx.restore();
    }
}
