// Small things the tools draw over the map.
import type { Ink, View } from '../../map/types.ts';
import type { Box, Pt } from '../../shared/map.ts';
import { reducedMotion, Spring } from '../../lib/spring.ts';
import type { Guide } from './snap.ts';

/** A pixel's edge, so a hairline is one pixel and not two grey ones. */
const crisp = (n: number): number => Math.round(n - 0.5) + 0.5;

/** What lines up with what: accent hairlines. */
export function paintGuides(ctx: CanvasRenderingContext2D, v: View, ink: Ink, guides: readonly Guide[]): void {
    if (!guides.length) return;
    ctx.save();
    ctx.strokeStyle = ink.accent;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (const g of guides) {
        const a = v.toScreen(g.a);
        const b = v.toScreen(g.b);
        const upright = Math.abs(a.x - b.x) < 0.5;
        const level = Math.abs(a.y - b.y) < 0.5;
        ctx.moveTo(upright ? crisp(a.x) : a.x, level ? crisp(a.y) : a.y);
        ctx.lineTo(upright ? crisp(a.x) : b.x, level ? crisp(a.y) : b.y);
    }
    ctx.stroke();
    ctx.restore();
}

/** The frame pulled over the map to choose several things. */
export function paintFrame(ctx: CanvasRenderingContext2D, v: View, ink: Ink, from: Pt, to: Pt): void {
    const a = v.toScreen(from);
    const b = v.toScreen(to);
    const x = crisp(Math.min(a.x, b.x));
    const y = crisp(Math.min(a.y, b.y));
    const w = Math.round(Math.abs(a.x - b.x));
    const h = Math.round(Math.abs(a.y - b.y));
    ctx.save();
    ctx.fillStyle = ink.accent;
    ctx.globalAlpha = 0.07;
    ctx.fillRect(x, y, w, h);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = ink.accent;
    ctx.lineWidth = 1;
    ctx.strokeRect(x, y, w, h);
    ctx.restore();
}

/** Where a stall would go, before it's put down: dashed, its front drawn heavier. */
export function paintGhost(ctx: CanvasRenderingContext2D, v: View, ink: Ink, box: Box): void {
    const c = v.toScreen(box);
    const w = box.w * v.scale;
    const h = box.h * v.scale;
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.rotate((box.r * Math.PI) / 180);
    ctx.strokeStyle = ink.accent;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, Math.min(6, w * 0.14));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-w / 2 + 5, h / 2);
    ctx.lineTo(w / 2 - 5, h / 2);
    ctx.stroke();
    ctx.restore();
}

/** Something drawn over the map that comes and goes on the spring. Stepped as it's drawn; asks for the next frame while it moves. */
export class Fade {
    private s = new Spring(0, 16);
    private at = 0;
    to(n: number): void {
        if (reducedMotion()) this.s.jump(n);
        else this.s.go(n);
    }
    from(n: number): void {
        this.s.jump(n);
    }
    step(redraw: () => void): number {
        const now = performance.now();
        const dt = Math.min(0.05, Math.max(0.001, (now - this.at) / 1000));
        this.at = now;
        if (this.s.step(dt)) redraw();
        return this.s.x;
    }
}
