// 文字: a click puts it down, and what it says is typed in the inspector.
import type { Label } from '../../../shared/map.ts';
import { spotTool } from './spot.ts';
import type { Bench, Tool } from './types.ts';

/** What a new one says until something is typed over it. */
export const NEW_TEXT = '文字';

export const textTool = (b: Bench): Tool =>
    spotTool(
        b,
        (id, at): Label => ({ id, t: 'text', ...at, text: NEW_TEXT }),
        () => {
            b.use('select');
            b.edit();
        },
    );
