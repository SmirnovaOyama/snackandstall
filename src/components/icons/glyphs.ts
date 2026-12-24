/**
 * The interface's icons, drawn by hand on a 24px grid: one ink, round caps and joins, strokes a little off true, and
 * outlines that run a touch past where they began instead of closing on a
 * point. No jitter, so nothing reads as shaky, and every enclosed space stays
 * at least 3px across so it still reads open at a 1.75 stroke.
 *
 * A stroke is a path string, or an object for the special cases: `dot` (a
 * point inked with a heavier pen), `fill` (a shape filled with the ink),
 * `tint` (a shape washed with the ink, faintly, to give a drawing depth) and
 * `thin` (a lighter line: an edge seen through glass, a glint).
 */
export type Stroke = string | { d: string; dot?: true; fill?: true; tint?: true; thin?: true };

export const GLYPHS = {
    plus: ['M12.15 5.1c.05 2.35-.1 9.4-.2 13.85', 'M5.2 12.25c2.5-.15 9.6-.25 13.6-.05'],
    minus: ['M5.2 12.15c2.5-.12 9.6-.2 13.6-.02'],
    // Four corners pulled out: show it larger, over the whole screen.
    expand: [
        'M4.6 9.3c-.1-1.55-.05-3.1.1-4.6 1.5-.1 3-.15 4.55-.05',
        'M14.8 4.65c1.55-.1 3.05-.05 4.55.1.1 1.5.15 3 .05 4.55',
        'M19.45 14.8c.1 1.55.05 3.05-.1 4.55-1.5.1-3 .15-4.55.05',
        'M9.25 19.4c-1.55.1-3.05.05-4.55-.1-.1-1.5-.15-3-.05-4.55',
    ],
    close: ['M6.4 6.3c3.8 3.7 7.5 7.6 11.3 11.5', 'M17.6 6.5c-3.8 3.7-7.5 7.5-11.2 11.3'],
    // Two straight legs at a right angle. Starts at the left tip, so it is
    // written short leg first (.tick-draw).
    check: ['M5 12.5 9.5 17 19 7.5'],
    // A bin: a flat lid, a square handle on it, a body that narrows a little
    // to a rounded foot, and two lines down it.
    trash: [
        'M4.6 7.1c4.9-.12 9.9-.12 14.8 0',
        'M9.4 7V5.5c0-.6.45-1.05 1.05-1.05h3.1c.6 0 1.05.45 1.05 1.05V7',
        'M6.4 7.3c.3 3.8.6 7.6.9 11.4.06.8.7 1.35 1.5 1.35h6.4c.8 0 1.44-.55 1.5-1.35.3-3.8.6-7.6.9-11.4',
        'M10.2 11v5.6',
        'M13.8 11v5.6',
    ],
    'chevron-left': ['M14.5 5.9c-2 2-4.1 4-6 6.1 1.9 2.1 4 4.1 6 6.1'],
    'chevron-down': ['M5.9 9.4c2 2 4 4.1 6.1 6 2.1-1.9 4.1-4 6.1-6'],
    search: [
        'M10.7 4.6c-3.3-.1-6 2.6-5.9 5.9.1 3.2 2.8 5.7 6 5.6 3.1-.1 5.6-2.7 5.5-5.8-.1-3.1-2.6-5.6-5.6-5.7z',
        'M15.2 15.3c1.4 1.3 2.8 2.7 4.1 4.1',
    ],
} satisfies Record<string, Stroke[]>;

export type GlyphName = keyof typeof GLYPHS;
