// A press on a row of the list: a click picks someone, a drag carries them out.
import type { Carry } from './carry.ts';
import type { Desk } from './desk.ts';

/** Further than this, in px, and it's a drag. */
const FAR = { mouse: 5, touch: 10 };
/** A finger resting this long picks up too, without having to go sideways first. */
const REST_MS = 320;

let dragged = false;
/** Whether the click now arriving only ends a drag. */
export const wasDragged = (): boolean => dragged;

export function pressRow(desk: Desk, vendor: number, e: PointerEvent): void {
    if (e.button !== 0 || !e.isPrimary) return;
    const touch = e.pointerType !== 'mouse';
    const from = { x: e.clientX, y: e.clientY };
    let at = from;
    let carry: Carry | null = null;
    dragged = false;

    const begin = () => {
        clearTimeout(rest);
        carry = desk.lift(vendor, touch);
        dragged = carry !== null;
        carry?.move(at.x, at.y);
    };
    const rest = touch ? setTimeout(begin, REST_MS) : undefined;
    const move = (m: PointerEvent) => {
        if (m.pointerId !== e.pointerId) return;
        at = { x: m.clientX, y: m.clientY };
        if (carry) {
            if (desk.carry === carry) carry.move(at.x, at.y);
            return;
        }
        const dx = Math.abs(at.x - from.x);
        const dy = Math.abs(at.y - from.y);
        if (Math.hypot(dx, dy) < (touch ? FAR.touch : FAR.mouse)) return;
        // Up or down, a finger is scrolling the list.
        if (touch && dy > dx) end();
        else begin();
    };
    const let_ = (m: PointerEvent) => {
        if (m.pointerId !== e.pointerId) return;
        end();
        if (carry && desk.carry === carry) {
            if (m.type === 'pointerup') carry.drop();
            else carry.cancel();
        }
        // The click comes before this does.
        setTimeout(() => (dragged = false));
    };
    const end = () => {
        clearTimeout(rest);
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', let_);
        window.removeEventListener('pointercancel', let_);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', let_);
    window.addEventListener('pointercancel', let_);
}
