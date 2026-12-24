// The chips that carry a vendor's name between the list and the map: held by
// the hand, flying into a stall, or flying home. Each has springs of its own
// and is moved by writing to its node, so nothing is drawn again on the way.
import { animate, reducedMotion, Spring } from '../../lib/spring.ts';
import type { Pt } from '../../shared/map.ts';
import { Watched } from './watch.ts';

/** Where a chip is headed, by its middle in the window, and how large it is there. */
export interface Goal extends Pt {
    size?: number;
}
export interface Chip {
    readonly key: number;
    readonly vendor: number;
    /** `held`: in the hand. `landing`: into a stall, where it's gone as it arrives. `home`: back to the row it came from. */
    phase: 'held' | 'landing' | 'home';
}
interface Flying extends Chip {
    node: HTMLElement | null;
    x: Spring;
    y: Spring;
    size: Spring;
    seen: Spring;
    goal: () => Goal | null;
    age: number;
}
const KEEN = { held: 34, landing: 15, home: 13 };

export class Flights extends Watched {
    chips: Flying[] = [];
    private serial = 0;
    private stop: (() => void) | null = null;

    /** Picks someone up where they are shown now. */
    lift(vendor: number, at: Goal): Chip {
        const chip: Flying = {
            key: ++this.serial,
            vendor,
            phase: 'held',
            node: null,
            x: new Spring(at.x, KEEN.held),
            y: new Spring(at.y, KEEN.held),
            size: new Spring(at.size ?? 1, 16),
            seen: new Spring(1, 18),
            goal: () => at,
            age: 0,
        };
        this.chips = [...this.chips, chip];
        this.run();
        this.tell();
        return chip;
    }
    /** Follows the hand, or whatever it's drawn to. */
    hold(chip: Chip, goal: Goal): void {
        (chip as Flying).goal = () => goal;
    }
    /** Into a stall. Without a place to go (it's off the drawn map) it just goes. */
    land(chip: Chip, goal: () => Goal | null): void {
        this.send(chip as Flying, 'landing', goal);
    }
    home(chip: Chip, goal: () => Goal | null): void {
        this.send(chip as Flying, 'home', goal);
    }
    /** The chip's node, put in its place before it's first seen. */
    show(chip: Chip, node: HTMLElement | null): void {
        const c = chip as Flying;
        c.node = node;
        this.draw(c);
    }
    /** Whether someone's row is empty now because they're in the hand, or not back yet. */
    away(vendor: number): boolean {
        return this.chips.some(c => c.vendor === vendor && c.phase !== 'landing');
    }
    clear(): void {
        this.stop?.();
        this.stop = null;
        this.chips = [];
        this.tell();
    }

    private send(chip: Flying, phase: 'landing' | 'home', goal: () => Goal | null): void {
        chip.phase = phase;
        chip.goal = goal;
        chip.x.w = chip.y.w = KEEN[phase];
        if (reducedMotion()) this.chips = this.chips.filter(c => c !== chip);
        this.tell();
    }
    private run(): void {
        this.stop ??= animate(dt => {
            const before = this.chips.length;
            this.chips = this.chips.filter(c => this.step(c, dt));
            if (this.chips.length !== before) this.tell();
            if (this.chips.length) return true;
            this.stop = null;
            return false;
        });
    }
    /** One frame of one chip. Returns whether it's still there after it. */
    private step(c: Flying, dt: number): boolean {
        const to = c.goal();
        if (!to) c.seen.go(0);
        else {
            c.x.go(to.x);
            c.y.go(to.y);
            c.size.go(to.size ?? 1);
        }
        c.age += dt;
        // It comes out of its row gently, then keeps up with the hand.
        if (c.phase === 'held') c.x.w = c.y.w = 14 + (KEEN.held - 14) * Math.min(1, c.age / 0.22);
        if (reducedMotion() && to) {
            c.x.jump(to.x);
            c.y.jump(to.y);
        }
        c.x.step(dt);
        c.y.step(dt);
        c.size.step(dt);
        const left = to ? Math.hypot(c.x.x - to.x, c.y.x - to.y) : 0;
        if (c.phase === 'landing' && left < 22) c.seen.go(0);
        c.seen.step(dt);
        this.draw(c);
        if (c.phase === 'held') return true;
        return c.phase === 'home' ? left > 0.75 && c.seen.x > 0.02 : c.seen.x > 0.02;
    }
    private draw(c: Flying): void {
        if (!c.node) return;
        c.node.style.transform = `translate3d(${c.x.x.toFixed(2)}px, ${c.y.x.toFixed(2)}px, 0) translate(-50%, -50%) scale(${c.size.x.toFixed(4)})`;
        c.node.style.opacity = c.seen.x >= 0.999 ? '' : c.seen.x.toFixed(3);
    }
}
