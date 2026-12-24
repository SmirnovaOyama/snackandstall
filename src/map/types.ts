// What the drawn map (stage.ts) can be asked to do. The public page and the
// admin's editor both hold one of these and never touch its canvas.
import type { KindId } from '../shared/kinds.ts';
import type { Bounds, Item, MapDoc, Pt } from '../shared/map.ts';
import type { Hours, Moment } from '../shared/time.ts';

/** What a stall shows of who stands at it. */
export interface Face extends Hours {
    id: number;
    name: string;
    kind: KindId;
    score: number | null;
}
/** How much of each side of the canvas something floats over, in CSS pixels. */
export interface Insets {
    top: number;
    right: number;
    bottom: number;
    left: number;
}
/** Where the camera is. Screen points are CSS pixels from the canvas's top left. */
export interface View {
    /** Pixels to a metre. */
    scale: number;
    width: number;
    height: number;
    toScreen(p: Pt): Pt;
    toGround(p: Pt): Pt;
}
/** A finger or the mouse on the map. */
export interface Press {
    phase: 'down' | 'move' | 'up' | 'cancel';
    /** On the ground now, and where the press began. */
    at: Pt;
    from: Pt;
    /** On the canvas now. */
    screen: Pt;
    /** Whether it has gone further than a tap does. */
    moved: boolean;
    /** The topmost thing under it now (stalls over marks and names, over roads, over areas). */
    hit: Item | null;
    event: PointerEvent;
}
export interface StageApi {
    /** `view` is what readers see; `edit` shows every stall's number, and empty stalls as places to fill. */
    mode: 'view' | 'edit';
    readonly view: View;

    /** Draws this map. Whatever moved, came or went springs to its new place; `still` puts it there at once. */
    setDoc(doc: MapDoc, still?: boolean): void;
    setFaces(faces: readonly Face[]): void;
    /** The moment shown: stalls open then have their awnings out, and roll them in or out when it changes. */
    setMoment(m: Moment): void;
    /** The vendors that match a filter; the rest step back, in a ripple out from `from`. Null: everyone. */
    setMatch(vendors: ReadonlySet<number> | null, from?: Pt): void;
    /** Pointed at: the stall comes up a little. */
    setHover(stall: string | null): void;
    /** Chosen: circled in ink. In the editor, any number of things. */
    setChosen(ids: readonly string[]): void;
    /** The stall a vendor is being carried over: it opens to take them. */
    setInvite(stall: string | null): void;
    /** Things that follow the hand: they keep up with setDoc at once, near enough, instead of springing slowly. */
    setGrabbed(ids: readonly string[]): void;

    /** What floats over the map. The camera centres in what's left, and glides when this changes. */
    setInsets(i: Partial<Insets>, still?: boolean): void;
    /** Flies to a stall (or any item) so it sits in the middle of the clear part. `scale` is the least to end at. */
    flyTo(id: string, scale?: number): void;
    /** Flies so that all of this fits; without bounds, the whole map. */
    fit(b?: Bounds, still?: boolean): void;
    /** 2 is twice as close; about a screen point, or the middle. */
    zoomBy(factor: number, about?: Pt): void;

    /** The topmost thing at a point of the window (clientX, clientY); with `kind`, the topmost of that kind. */
    itemAt(clientX: number, clientY: number, kind?: Item['t']): Item | null;
    /** Where an item is drawn in the window now, as an upright box around it. */
    rectOf(id: string): DOMRect | null;

    /** A press that found nothing to drag ended as a tap: on an item, or on open ground (null). */
    onTap: ((item: Item | null, press: Press) => void) | null;
    /** The mouse came over another item, or left. Never called for touch. */
    onHover: ((item: Item | null) => void) | null;
    /** The camera moved this frame. */
    onView: ((v: View) => void) | null;
    /** Gets every one-finger press first. Return true from `down` to keep it: the map stays put until it ends. */
    tool: ((p: Press) => boolean | void) | null;
    /** Moves of the mouse with nothing pressed, for a tool's preview. */
    onHoverMove: ((p: Press) => void) | null;
    /** Draws over the map each frame, in CSS pixels, with colours from `ink`. Ask for a frame with `redraw`. */
    overlay: ((ctx: CanvasRenderingContext2D, v: View, ink: Ink) => void) | null;
    redraw(): void;
    destroy(): void;
}
/** The design system's colours as the canvas needs them, read again when the theme changes. */
export interface Ink {
    bg: string;
    bgSubtle: string;
    surface: string;
    muted: string;
    hover: string;
    pressed: string;
    text: string;
    textMuted: string;
    textDisabled: string;
    border: string;
    borderStrong: string;
    accent: string;
    accentInk: string;
    accentSubtle: string;
    dark: boolean;
}
