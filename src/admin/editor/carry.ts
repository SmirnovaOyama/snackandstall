// Someone in the hand: taken out of the list, or off the stall they stand at.
import type { Desk } from './desk.ts';
import type { Chip, Goal } from './flights.ts';

/** Over a stall, how much of the way to its middle the chip is drawn. */
const DRAWN = 0.75;
/** On a touch screen the chip rides above the finger, which would cover it. */
const ABOVE_PX = 46;
const CHIP_PX = 40;

export class Carry {
    readonly vendor: number;
    /** The stall they came off, or null from the list. */
    readonly from: string | null;
    /** The stall under the hand, that would take them. */
    over: string | null = null;
    /** The hand is back over the list, which empties the stall they came off. */
    back = false;
    private readonly desk: Desk;
    private readonly chip: Chip;
    private readonly touch: boolean;
    private x = 0;
    private y = 0;

    constructor(desk: Desk, vendor: number, from: string | null, at: Goal, touch: boolean) {
        this.desk = desk;
        this.vendor = vendor;
        this.from = from;
        this.touch = touch;
        this.chip = desk.flights.lift(vendor, at);
    }
    /** To a point of the window; without one, the map has moved under a hand that didn't. */
    move(x = this.x, y = this.y): void {
        this.x = x;
        this.y = y;
        const { desk } = this;
        const place = desk.placeAt(x, y);
        const stall = place === 'map' ? desk.stage.itemAt(x, y, 'stall') : null;
        const over = stall && stall.id !== this.from ? stall.id : null;
        const back = place === 'list' && this.from !== null;
        if (over !== this.over) desk.stage.setInvite(over);
        if (over !== this.over || back !== this.back) {
            this.over = over;
            this.back = back;
            desk.refresh();
        }
        const hand: Goal = { x, y: this.touch ? y - ABOVE_PX : y };
        const to = over && this.above(over);
        desk.flights.hold(this.chip, to ? { x: hand.x + (to.x - hand.x) * DRAWN, y: hand.y + (to.y - hand.y) * DRAWN, size: 0.94 } : hand);
    }
    /** Where the chip waits over a stall: in its middle, or just over it when it would hide the stall it's going to. */
    private above(stall: string): Goal | null {
        const r = this.desk.stage.rectOf(stall);
        if (!r) return null;
        const small = r.height < 3 * CHIP_PX;
        return { x: r.left + r.width / 2, y: small ? r.top - CHIP_PX / 2 - 8 : r.top + r.height / 2 };
    }
    drop(): void {
        const { desk, from, over, chip, vendor } = this;
        this.end();
        if (over) desk.station(vendor, over, chip);
        else if (this.back && from) desk.vacate([from], chip);
        else this.fly();
    }
    /** Back to where they were. */
    cancel(): void {
        this.end();
        this.fly();
    }
    private fly(): void {
        const { desk, from, chip, vendor } = this;
        if (from) desk.flights.land(chip, () => desk.goalAt(from));
        else desk.flights.home(chip, () => desk.homeOf(vendor));
        desk.refresh();
    }
    private end(): void {
        const { desk } = this;
        desk.carry = null;
        desk.stage.setInvite(null);
        // The stall they were lifted off was only shown empty.
        if (this.from) desk.draft.cancel();
    }
}
