import React from 'react';
import type { Stroke } from './glyphs';
import type { IconProps } from './Icon';
import { STREET_GLYPHS, type StreetGlyph } from './street';

/**
 * One of the street's glyphs (see street.ts), drawn exactly as Icon draws the
 * app's own: in the colour of the text around it, scaled with --ui-scale, and
 * hidden from screen readers unless it's given a label.
 */
export const StreetIcon: React.FC<IconProps & { name: StreetGlyph }> = ({
    name,
    size = 24,
    strokeWidth = 1.75,
    label,
    className,
    ...rest
}) => {
    const pen = Number(strokeWidth) || 1.75;
    return (
        <svg
            xmlns="http://www.w3.org/2000/svg"
            width={size}
            height={size}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
            role={label ? 'img' : undefined}
            aria-label={label}
            aria-hidden={label ? undefined : true}
            focusable="false"
            className={className ? `ink-icon ${className}` : 'ink-icon'}
            {...rest}
        >
            {STREET_GLYPHS[name].map((stroke: Stroke, i) =>
                typeof stroke === 'string' ? (
                    <path key={i} d={stroke} pathLength={1} />
                ) : (
                    <path
                        key={i}
                        d={stroke.d}
                        pathLength={1}
                        strokeWidth={stroke.dot ? pen * 1.5 : stroke.thin ? pen * 0.6 : undefined}
                        stroke={stroke.tint ? 'none' : undefined}
                        fill={stroke.fill || stroke.tint ? 'currentColor' : undefined}
                        fillOpacity={stroke.tint ? 0.28 : undefined}
                    />
                ),
            )}
        </svg>
    );
};

export default StreetIcon;
