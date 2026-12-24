import { Icon, type IconProps, type IconComponent } from './Icon';
import type { GlyphName } from './glyphs';

export { Icon };
export type { IconProps, IconComponent, GlyphName };

/** A glyph as a component of its own, so a page can pass it around (a nav
 *  item's icon, a settings row's) the way it passes any component. */
function glyph(name: GlyphName, displayName: string): IconComponent {
    const Glyph: IconComponent = props => <Icon name={name} {...props} />;
    Glyph.displayName = displayName;
    return Glyph;
}

// Actions
export const Plus = glyph('plus', 'Plus');
export const Minus = glyph('minus', 'Minus');
export const Expand = glyph('expand', 'Expand');
export const Close = glyph('close', 'Close');
export const Check = glyph('check', 'Check');
export const Trash = glyph('trash', 'Trash');
export const ChevronLeft = glyph('chevron-left', 'ChevronLeft');
export const ChevronDown = glyph('chevron-down', 'ChevronDown');
export const Search = glyph('search', 'Search');

// State
/** Waiting. Spins only with `animate-spin`, and calmly (motion.css). */
