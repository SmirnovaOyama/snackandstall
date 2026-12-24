// What a tool is, and what it can reach. Tools know nothing of React: they are
// told of presses on the map, change the draft and draw over the map.
import type { Ink, Press, StageApi, View } from '../../../map/types.ts';
import type { AreaKind, Item, MarkKind, Pt } from '../../../shared/map.ts';
import type { Draft } from '../draft.ts';

export type ToolId = 'select' | 'stall' | 'road' | 'area' | 'text' | 'mark';

/** What the next thing drawn will be like. Remembered on this device, but for `prefix` and `many`. */
export interface Options {
    stall: { w: number; h: number; gap: number };
    /** The letter the next stall gets; null: the next free one. */
    prefix: string | null;
    road: number;
    area: AreaKind;
    mark: MarkKind;
    /** Choosing adds to what's chosen, as with Shift held: for a hand without a keyboard. */
    many: boolean;
}

export interface Bench {
    readonly draft: Draft;
    readonly stage: StageApi;
    readonly options: Options;
    setOptions(o: Partial<Options>): void;
    /** The label beside the hand: how many, how big. Null takes it away. */
    say(text: string | null, at?: Pt): void;
    use(tool: ToolId): void;
    /** Puts the cursor in the first field of what's chosen. */
    edit(): void;
    /** Where the canvas's top left is in the window. */
    origin(): Pt;
}

export interface Tool {
    /** A press on the map. True from `down` keeps it for the tool: the map stays put. */
    press(p: Press): boolean;
    /** A press nobody kept that ended where it began. */
    tap?(item: Item | null, p: Press): void;
    /** The mouse moves with nothing pressed; null when it has left. Returns the cursor to show. */
    hover?(p: Press | null): string | void;
    paint?(ctx: CanvasRenderingContext2D, v: View, ink: Ink): void;
    /** Enter: finishes what's half done. Returns whether there was anything. */
    finish?(): boolean;
    /** Esc, or another tool: forgets what's half done. Returns whether there was anything. */
    drop(): boolean;
}

/** A finger covers what it points at and can't hold a key, so some things ask more of it than of a mouse. */
export const byFinger = (p: Press): boolean => p.event.pointerType !== 'mouse';
export const adding = (b: Bench, p: Press): boolean => p.event.shiftKey || b.options.many;
