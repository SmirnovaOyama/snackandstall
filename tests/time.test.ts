import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clock, daysText, hoursText, now, openAt, readClock, type Hours } from '../src/shared/time.ts';

const [MON, , , , FRI, SAT, SUN] = [0, 1, 2, 3, 4, 5, 6] as const;
const h = (hours: number, minutes = 0) => hours * 60 + minutes;
const night: Hours = { opens: h(17), closes: h(25), days: 127 };

test('open from the minute it opens to the minute before it closes', () => {
    const noon: Hours = { opens: h(10, 30), closes: h(14), days: 127 };
    const at = (minute: number) => openAt(noon, { minute, day: MON });
    assert.deepEqual([h(10, 29), h(10, 30), h(13, 59), h(14)].map(at), [false, true, true, false]);
});

test('a stall that shuts at one is still open after midnight', () => {
    assert.ok(openAt(night, { minute: h(23, 59), day: FRI }));
    assert.ok(openAt(night, { minute: h(0, 30), day: SAT }));
    assert.ok(!openAt(night, { minute: h(1), day: SAT }));
    assert.ok(openAt(night, { minute: h(24, 30), day: FRI }), 'the same moment, counted from the evening before');
});

test('the days count from the evening they began', () => {
    const fridays: Hours = { ...night, days: 1 << FRI };
    assert.ok(openAt(fridays, { minute: h(20), day: FRI }));
    assert.ok(openAt(fridays, { minute: h(0, 30), day: SAT }), 'Friday night runs into Saturday');
    assert.ok(!openAt(fridays, { minute: h(0, 30), day: FRI }), 'Thursday night never began');
    assert.ok(!openAt(fridays, { minute: h(20), day: SAT }));
    const sundays: Hours = { ...night, days: 1 << SUN };
    assert.ok(openAt(sundays, { minute: h(0, 30), day: MON }), 'Sunday night runs into Monday');
    assert.ok(!openAt({ ...night, days: 0 }, { minute: h(20), day: MON }));
});

test('the clock is the street’s, wherever the reader is', () => {
    assert.deepEqual(now(new Date('2026-12-23T17:05:00Z')), { minute: h(1, 5), day: 3 }, 'already Thursday there');
    assert.deepEqual(now(new Date('2026-12-27T15:59:00Z')), { minute: h(23, 59), day: SUN });
    assert.deepEqual(now(new Date('2026-12-27T16:00:00Z')), { minute: 0, day: MON });
});

test('writes times and days', () => {
    assert.equal(clock(h(9, 5)), '09:05');
    assert.equal(clock(h(25)), '01:00');
    assert.equal(clock(h(24)), '00:00');
    assert.equal(hoursText(night), '17:00–01:00');
    assert.equal(daysText(127), '每天');
    assert.equal(daysText(31), '周一至周五');
    assert.equal(daysText(96), '周六、周日');
    assert.equal(daysText(1 | 4 | 16), '周一、周三、周五');
    assert.equal(daysText(0), '不出摊');
});

test('reads times the way people type them', () => {
    const read: Record<string, number | null> = {
        '17:00': h(17), '17：30': h(17, 30), '1700': h(17), '9': h(9), ' 6:30 ': h(6, 30), '1点半': h(1, 30), '17点': h(17), '17点15分': h(17, 15), '24:00': h(24),
        '25:00': null, '12:60': null, '': null, 晚上: null, '-1': null,
    };
    for (const [typed, minutes] of Object.entries(read)) assert.equal(readClock(typed), minutes, `“${typed}”`);
});
