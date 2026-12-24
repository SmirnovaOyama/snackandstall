// Stalls as a row: which comes first, numbering them, spacing them out.
import { codeOf, stallsOf, turn, type MapDoc, type Pt, type Stall } from '../../shared/map.ts';
import { cm, numberOf, prefixOf } from './shape.ts';

/** The angle most of them stand at. */
function commonAngle(stalls: readonly Stall[]): number {
    const count = new Map<number, number>();
    for (const s of stalls) count.set(s.r, (count.get(s.r) ?? 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

interface Along {
    s: Stall;
    /** How far along the row, and how far across it. */
    u: number;
    v: number;
}
/**
 * The stalls in the order one walks past them: row by row, and along each row
 * from the left, or from the top for a row that runs up and down.
 */
function walk(stalls: readonly Stall[]): { lines: Along[][]; axis: number } {
    if (!stalls.length) return { lines: [], axis: 0 };
    // The row runs along the stalls' own fronts, whichever way they face.
    const r = ((commonAngle(stalls) % 180) + 180) % 180;
    const axis = r > 135 ? r - 180 : r;
    const all = stalls.map((s): Along => {
        const p = turn(s, -axis);
        return { s, u: p.x, v: p.y };
    });
    all.sort((a, b) => a.v - b.v);
    const apart = Math.min(...stalls.map(s => s.h)) / 2;
    const lines: Along[][] = [];
    for (const a of all) {
        const line = lines.at(-1);
        if (line && a.v - line.at(-1)!.v < apart) line.push(a);
        else lines.push([a]);
    }
    // A single file, one behind the other: that is the row.
    const file = lines.length > 1 && lines.every(l => l.length === 1);
    if (!file) for (const l of lines) l.sort((a, b) => a.u - b.u);
    return { lines: file ? [lines.flat()] : lines, axis };
}
export const inOrder = (stalls: readonly Stall[], back = false): Stall[] => walk(stalls).lines.flatMap(l => (back ? [...l].reverse() : l).map(a => a.s));

/** Whether one walks past them from the top down, rather than from the left. */
export function runsDown(stalls: readonly Stall[]): boolean {
    const line = walk(stalls).lines.sort((a, b) => b.length - a.length)[0] ?? [];
    const [a, b] = [line[0]?.s, line.at(-1)?.s];
    return a !== undefined && b !== undefined && Math.abs(b.y - a.y) > Math.abs(b.x - a.x);
}
/** Whether their numbers now go up the other way, so that numbering them again keeps the way they ran. */
export function runsBack(stalls: readonly Stall[]): boolean {
    const n = inOrder(stalls).map(s => numberOf(s.code));
    let up = 0;
    for (let i = 1; i < n.length; i++) up += Math.sign(n[i]! - n[i - 1]!);
    return up < 0;
}
/** New numbers for these stalls: `prefix` and counting up from `first`. */
export const numbered = (stalls: readonly Stall[], prefix: string, first: number, back: boolean): Stall[] =>
    inOrder(stalls, back).map((s, i) => ({ ...s, code: codeOf(prefix, first + i) }));
/** Those numbers that some other stall has already. */
export function taken(doc: MapDoc, fresh: readonly Stall[]): string[] {
    const own = new Set(fresh.map(s => s.id));
    const others = new Set(stallsOf(doc).filter(s => !own.has(s.id)).map(s => s.code));
    return fresh.map(s => s.code).filter(c => others.has(c));
}
/** What to offer for a new number: the letter most of them have, and the lowest of their numbers. */
export function offered(stalls: readonly Stall[]): { prefix: string; first: number } {
    const count = new Map<string, number>();
    for (const s of stalls) count.set(prefixOf(s.code), (count.get(prefixOf(s.code)) ?? 0) + 1);
    const prefix = [...count].sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
    const own = stalls.filter(s => prefixOf(s.code) === prefix).map(s => numberOf(s.code));
    return { prefix, first: Math.max(1, Math.min(...own)) };
}

/** Whether these stand in one row, and the space between them: null when it differs. */
export function rowGap(stalls: readonly Stall[]): { gap: number | null } | null {
    const { lines } = walk(stalls);
    if (lines.length !== 1 || lines[0]!.length < 2) return null;
    const gaps = gapsOf(lines[0]!);
    return { gap: gaps.every(g => Math.abs(g - gaps[0]!) < 0.02) ? cm(gaps[0]!) : null };
}
/** One behind another when they differ more across than along. */
const isFile = (l: readonly Along[]): boolean => span(l.map(a => a.v)) > span(l.map(a => a.u));
const span = (n: readonly number[]): number => Math.max(...n) - Math.min(...n);
const sizeAlong = (a: Along, file: boolean): number => (file ? a.s.h : a.s.w);
function gapsOf(line: readonly Along[]): number[] {
    const file = isFile(line);
    const at = (a: Along) => (file ? a.v : a.u);
    return line.slice(1).map((a, i) => at(a) - at(line[i]!) - (sizeAlong(a, file) + sizeAlong(line[i]!, file)) / 2);
}
/**
 * Puts a row straight: all on one line and at one angle, with the same space
 * between them. Without `gap` the first and the last stay where they are;
 * with it only the first does.
 */
export function spaced(stalls: readonly Stall[], gap?: number): Stall[] {
    const { lines, axis } = walk(stalls);
    const line = lines.flat();
    if (lines.length !== 1 || line.length < 2) return [...stalls];
    const file = isFile(line);
    const at = (a: Along) => (file ? a.v : a.u);
    const across = line.map(a => (file ? a.u : a.v)).sort((a, b) => a - b);
    // The line the middle one is on, so that a stray comes to the others.
    const mid = across[Math.floor((across.length - 1) / 2)]!;
    const sizes = line.map(a => sizeAlong(a, file));
    const full = at(line.at(-1)!) - at(line[0]!) + (sizes[0]! + sizes.at(-1)!) / 2;
    const between = gap ?? (full - sizes.reduce((a, b) => a + b, 0)) / (line.length - 1);
    const facing = commonAngle(stalls);
    let pos = at(line[0]!) - sizes[0]! / 2;
    return line.map((a, i) => {
        const c = pos + sizes[i]! / 2;
        pos += sizes[i]! + between;
        const p: Pt = turn(file ? { x: mid, y: c } : { x: c, y: mid }, axis);
        return { ...a.s, x: cm(p.x), y: cm(p.y), r: facing };
    });
}
