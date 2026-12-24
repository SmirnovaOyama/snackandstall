// Numbers as the editor writes them.

/** 3, 3.5, 12.25: no more places than it needs, two at most. */
export const metres = (n: number): string => String(Math.round(n * 100) / 100);
/** “C01–C08”, or the one number. */
export const codeSpan = (codes: readonly string[]): string => (codes.length > 1 ? `${codes[0]}–${codes.at(-1)}` : (codes[0] ?? ''));
