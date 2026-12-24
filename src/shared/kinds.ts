// What a stall sells, as one of ten kinds. The colours are the
// design system's set for telling things apart, without the terracotta: that one is
// the accent, and on the map it only ever marks the stall that's chosen.

export const KINDS = [
    { id: 'grill', name: '烧烤', color: 'oklch(58% 0.15 20)' },
    { id: 'fried', name: '炸物', color: 'oklch(66% 0.12 60)' },
    { id: 'wrap', name: '饼类', color: 'oklch(60% 0.12 250)' },
    { id: 'noodle', name: '粉面', color: 'oklch(55% 0.13 285)' },
    { id: 'rice', name: '米饭', color: 'oklch(62% 0.11 195)' },
    { id: 'boil', name: '蒸煮', color: 'oklch(72% 0.1 228)' },
    { id: 'drink', name: '饮品', color: 'oklch(70% 0.13 162)' },
    { id: 'sweet', name: '甜品', color: 'oklch(70% 0.13 355)' },
    { id: 'fruit', name: '水果', color: 'oklch(58% 0.14 330)' },
    { id: 'other', name: '其他', color: 'oklch(60% 0.012 89)' },
] as const;

export type KindId = (typeof KINDS)[number]['id'];
export const KIND_IDS = KINDS.map(k => k.id) as readonly KindId[];
export const kindOf = (id: string): (typeof KINDS)[number] => KINDS.find(k => k.id === id) ?? KINDS[KINDS.length - 1]!;
