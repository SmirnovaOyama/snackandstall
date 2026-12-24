// The label beside the hand: how many stalls, how big, how far round.
import type { Pt } from '../../shared/map.ts';
import { Watched } from './watch.ts';

const BESIDE_PX = 18;

export class Label extends Watched {
    text: string | null = null;
    /** Goes up each time it comes, so that it never rolls on from what it said last. */
    turn = 0;
    private node: HTMLElement | null = null;
    private sizes: ResizeObserver | null = null;
    private at: Pt = { x: 0, y: 0 };

    say(text: string | null, at?: Pt): void {
        if (at) {
            this.at = at;
            this.place();
        }
        if (text === this.text) return;
        if (this.text === null) this.turn++;
        this.text = text;
        this.tell();
    }
    on = (node: HTMLElement | null): void => {
        this.sizes?.disconnect();
        this.node = node;
        if (!node) return;
        // Its words grow and shrink while it's shown: it keeps clear of the edge at every width.
        this.sizes = new ResizeObserver(() => this.place());
        this.sizes.observe(node);
        this.place();
    };
    /** Below the hand and to its right, or on the other side where that would run off the map. */
    place(): void {
        const { node, at } = this;
        const room = node?.parentElement;
        if (!node || !room) return;
        const w = node.offsetWidth;
        const h = node.offsetHeight;
        const x = at.x + BESIDE_PX + w > room.clientWidth - 8 ? at.x - BESIDE_PX - w : at.x + BESIDE_PX;
        const y = at.y + BESIDE_PX + h > room.clientHeight - 8 ? at.y - BESIDE_PX - h : at.y + BESIDE_PX;
        node.style.transform = `translate3d(${Math.max(8, x)}px, ${Math.max(8, y)}px, 0)`;
    }
}
