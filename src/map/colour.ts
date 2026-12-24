// The tokens' colours as numbers, so the canvas can mix them the way
// color-mix() does in the page, without asking the browser to parse a string
// for every stall in every frame.

/** Red, green and blue, 0 to 255, and alpha, 0 to 1. */
export type Rgb = readonly [number, number, number, number];

let dab: CanvasRenderingContext2D | null = null;
/** Any colour the browser understands. */
export function read(css: string): Rgb {
    if (!dab) {
        const c = document.createElement('canvas');
        c.width = c.height = 1;
        dab = c.getContext('2d', { willReadFrequently: true })!;
    }
    dab.clearRect(0, 0, 1, 1);
    dab.fillStyle = '#000';
    dab.fillStyle = css.trim();
    dab.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = dab.getImageData(0, 0, 1, 1).data;
    return [r!, g!, b!, a! / 255];
}
export const css = ([r, g, b, a]: Rgb, alpha = 1): string => `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)} / ${Math.round(a * alpha * 1000) / 1000})`;

const toLinear = (v: number): number => (v <= 10.31475 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const toByte = (v: number): number => 255 * Math.max(0, Math.min(1, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
const toLab = ([r, g, b]: Rgb): [number, number, number] => {
    const [x, y, z] = [toLinear(r), toLinear(g), toLinear(b)];
    const l = Math.cbrt(0.4122214708 * x + 0.5363325363 * y + 0.0514459929 * z);
    const m = Math.cbrt(0.2119034982 * x + 0.6806995451 * y + 0.1073969566 * z);
    const s = Math.cbrt(0.0883024619 * x + 0.2817188376 * y + 0.6299787005 * z);
    return [
        0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
        1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
        0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
};
/** `share` of `b` in `a`, in OKLab, so a tint keeps its hue on the way to white. */
export function mix(a: Rgb, b: Rgb, share: number): Rgb {
    if (share <= 0) return a;
    if (share >= 1) return b;
    const p = toLab(a);
    const q = toLab(b);
    const [L, A, B] = [0, 1, 2].map(i => p[i]! + (q[i]! - p[i]!) * share) as [number, number, number];
    const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
    const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
    const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
    return [
        toByte(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
        toByte(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
        toByte(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
        a[3] + (b[3] - a[3]) * share,
    ];
}
