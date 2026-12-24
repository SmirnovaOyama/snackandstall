// The tools, one island of them, and under the one in the hand what it will draw.
import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { ChevronDown } from '../../components/icons';
import { StreetIcon } from '../../components/icons/StreetIcon.tsx';
import type { StreetGlyph } from '../../components/icons/street.ts';
import { AREA_KINDS, AREA_NAMES, MARK_KINDS, MARK_NAMES, nextPrefix, type MarkKind } from '../../shared/map.ts';
import type { Desk, Size } from './desk.ts';
import { Chips, Fold, GlyphChoice, Island, NumberField, TextField } from './parts.tsx';
import type { ToolId } from './tools/types.ts';
import { useWatched } from './watch.ts';

const TOOLS: readonly { id: ToolId; glyph: StreetGlyph; name: string; key: string }[] = [
    { id: 'select', glyph: 'tool-select', name: '选择', key: 'V' },
    { id: 'stall', glyph: 'tool-stall', name: '摊位', key: 'S' },
    { id: 'road', glyph: 'tool-road', name: '道路', key: 'R' },
    { id: 'area', glyph: 'tool-area', name: '区域', key: 'A' },
    { id: 'text', glyph: 'tool-text', name: '文字', key: 'T' },
    { id: 'mark', glyph: 'gate', name: '设施', key: 'F' },
];
/** The marks' tool wears the mark it will put down. */
const glyphOf = (t: (typeof TOOLS)[number], mark: MarkKind): StreetGlyph => (t.id === 'mark' ? mark : t.glyph);
export const AREAS = AREA_KINDS.map(id => ({ id, name: AREA_NAMES[id] }));
export const MARKS = MARK_KINDS.map(id => ({ id, name: MARK_NAMES[id] }));

/** Choosing several without a keyboard. */
export const Many = ({ desk }: { desk: Desk }) => (
    <div className="ed-for-touch">
        <button type="button" className={`chip tap-target ${desk.options.many ? 'chip-on' : 'chip-static'}`} aria-pressed={desk.options.many} onClick={() => desk.setOptions({ many: !desk.options.many })}>
            多选
        </button>
        <p className="field-hint">打开后可以点选多个，或拖出一个框。</p>
    </div>
);

/** The next stall's size and letter. The letter offered follows the map. */
function StallOptions({ desk }: { desk: Desk }) {
    useWatched(desk.draft);
    const { stall, prefix } = desk.options;
    const set = (o: Partial<typeof stall>) => desk.setOptions({ stall: { ...stall, ...o } });
    return (
        <>
            <div className="grid grid-cols-3 gap-3">
                <NumberField label="宽" unit="米" value={stall.w} max={50} onChange={w => set({ w })} />
                <NumberField label="深" unit="米" value={stall.h} max={50} onChange={h => set({ h })} />
                <NumberField label="间距" unit="米" value={stall.gap} min={0} max={50} onChange={gap => set({ gap })} />
            </div>
            <TextField label="编号前缀" max={8} value={prefix ?? nextPrefix(desk.draft.settled)} onChange={s => desk.setOptions({ prefix: s.trim() || null })} />
            <p className="field-hint">按住拖动，画出一排；点一下，放一个。向右拖朝南，向左拖朝北。</p>
        </>
    );
}

function OptionsOf({ tool, desk }: { tool: ToolId; desk: Desk }): ReactNode {
    const { options } = desk;
    switch (tool) {
        case 'select':
            return (
                <>
                    <Many desk={desk} />
                    <p className="field-hint ed-for-mouse">按住 Shift 可以点选多个，或拖出一个框。按住空格可以拖动地图。</p>
                </>
            );
        case 'stall':
            return <StallOptions desk={desk} />;
        case 'road':
            return (
                <>
                    <NumberField label="路宽" unit="米" value={options.road} max={100} onChange={road => desk.setOptions({ road })} />
                    <p className="field-hint">依次点出路线，双击结束；按住拖动，画一条直路。</p>
                </>
            );
        case 'area':
            return (
                <>
                    <Chips label="种类" options={AREAS} value={options.area} onChange={area => desk.setOptions({ area })} />
                    <p className="field-hint">按住拖动，画出一块。</p>
                </>
            );
        case 'text':
            return <p className="field-hint">在地图上点一下，再输入文字。</p>;
        case 'mark':
            return (
                <>
                    <GlyphChoice label="设施" options={MARKS} value={options.mark} onChange={mark => desk.setOptions({ mark })} />
                    <p className="field-hint">选一种，再点地图上的位置。</p>
                </>
            );
    }
}

/** 底图: the picture to trace over. */
function TraceOptions({ desk }: { desk: Desk }) {
    const { trace } = desk;
    useWatched(trace);
    const file = useRef<HTMLInputElement>(null);
    const { kept } = trace;
    const choose = () => file.current?.click();
    return (
        <>
            <input
                ref={file}
                type="file"
                accept="image/*"
                aria-label="底图"
                hidden
                onChange={e => {
                    const picture = e.target.files?.[0];
                    e.target.value = '';
                    if (picture) desk.usePicture(picture);
                }}
            />
            {kept ? (
                <>
                    <NumberField label="图片的实际宽度" unit="米" step={1} min={1} max={5000} value={kept.width} onChange={width => trace.set({ width })} />
                    <label className="ed-field">
                        <span className="field-label">深浅</span>
                        <input
                            type="range"
                            className="ed-range"
                            min={10}
                            max={90}
                            value={Math.round(kept.faint * 100)}
                            style={{ '--at': `${((kept.faint * 100 - 10) / 80) * 100}%` } as CSSProperties}
                            onChange={e => trace.set({ faint: Number(e.target.value) / 100 })}
                        />
                    </label>
                    <div className="flex flex-wrap gap-2">
                        <button type="button" className={`chip tap-target ${trace.moving ? 'chip-on' : 'chip-static'}`} aria-pressed={trace.moving} onClick={() => desk.moveTrace(!trace.moving)}>
                            移动底图
                        </button>
                        <button type="button" className="chip chip-static tap-target" onClick={choose}>
                            换一张
                        </button>
                        <button type="button" className="chip chip-static tap-target" onClick={() => trace.remove()}>
                            移除
                        </button>
                    </div>
                </>
            ) : (
                <button type="button" className="btn-secondary btn-sm tap-target self-start" onClick={choose}>
                    选择图片
                </button>
            )}
            <p className={`field-hint ${trace.trouble ? 'is-error' : ''}`}>{trace.trouble || '把地图截图或平面图垫在下面，照着画。图片只保存在这台设备上。'}</p>
        </>
    );
}

/** Along the foot of a map without room at its side, the options unfolding above. `tight`: they make way for the inspector. */
function Strip({ desk, open, tight }: { desk: Desk; open: boolean; tight: boolean }) {
    useWatched(desk.draft);
    const [traceOpen, setTraceOpen] = useState(false);
    const { toolId, options } = desk;
    const away = tight && desk.draft.chosen.length > 0;
    const tracing = traceOpen && !away;
    return (
        <Island open={open} className="ed-tools ed-strip" role="toolbar" aria-label="工具">
            {TOOLS.map(t => (
                <Fold key={t.id} open={t.id === toolId && !tracing && (!away || t.id === 'select')}>
                    <div className="ed-options">
                        <OptionsOf tool={t.id} desk={desk} />
                    </div>
                </Fold>
            ))}
            <Fold open={tracing}>
                <div className="ed-options">
                    <TraceOptions desk={desk} />
                </div>
            </Fold>
            <div className="ed-strip-row">
                {TOOLS.map(t => {
                    const on = t.id === toolId && !tracing;
                    return (
                        <button
                            key={t.id}
                            type="button"
                            aria-pressed={on}
                            onClick={() => {
                                setTraceOpen(false);
                                desk.use(t.id);
                            }}
                        >
                            <StreetIcon name={glyphOf(t, options.mark)} size={22} strokeWidth={on ? 2 : 1.75} />
                            <span>{t.name}</span>
                        </button>
                    );
                })}
                <button
                    type="button"
                    aria-pressed={tracing}
                    onClick={() => {
                        if (away) desk.choose([]);
                        setTraceOpen(!tracing);
                    }}
                >
                    <StreetIcon name="layers" size={22} strokeWidth={tracing ? 2 : 1.75} />
                    <span>底图</span>
                </button>
            </div>
        </Island>
    );
}

function Column({ desk, open }: { desk: Desk; open: boolean }) {
    const [traceOpen, setTraceOpen] = useState(false);
    const { toolId, options } = desk;
    return (
        <Island open={open} className="ed-tools scrollbar-hide" role="toolbar" aria-label="工具" aria-orientation="vertical">
            {TOOLS.map(t => {
                const on = t.id === toolId;
                return (
                    <div key={t.id}>
                        <button type="button" className="ed-tool" aria-pressed={on} aria-keyshortcuts={t.key} onClick={() => desk.use(t.id)}>
                            <StreetIcon name={glyphOf(t, options.mark)} size={20} strokeWidth={on ? 2 : 1.75} />
                            <span className="flex-1">{t.name}</span>
                            <kbd className="ed-for-mouse">{t.key}</kbd>
                        </button>
                        <Fold open={on}>
                            <div className="ed-options">
                                <OptionsOf tool={t.id} desk={desk} />
                            </div>
                        </Fold>
                    </div>
                );
            })}
            <div className="ed-rule" />
            <button type="button" className="ed-tool" aria-expanded={traceOpen} onClick={() => setTraceOpen(o => !o)}>
                <StreetIcon name="layers" size={20} />
                <span className="flex-1">底图</span>
                <ChevronDown size={18} className={`chev text-[var(--text-muted)] ${traceOpen ? 'rotate-180' : ''}`} />
            </button>
            <Fold open={traceOpen}>
                <div className="ed-options">
                    <TraceOptions desk={desk} />
                </div>
            </Fold>
        </Island>
    );
}

export const Tools = ({ desk, open, size }: { desk: Desk; open: boolean; size: Size }) =>
    size === 'wide' ? <Column desk={desk} open={open} /> : <Strip desk={desk} open={open} tight={size === 'narrow'} />;
