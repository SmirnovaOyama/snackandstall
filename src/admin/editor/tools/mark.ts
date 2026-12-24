// 设施: a click puts one down, and the next click another.
import type { Mark } from '../../../shared/map.ts';
import { spotTool } from './spot.ts';
import type { Bench, Tool } from './types.ts';

export const markTool = (b: Bench): Tool =>
    spotTool(
        b,
        (id, at): Mark => ({ id, t: 'mark', ...at, kind: b.options.mark, name: '' }),
        () => {},
    );
