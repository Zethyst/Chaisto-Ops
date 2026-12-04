import { shiftISODate, toISODate } from '../date';

/**
 * Stepping a day at a time.
 *
 * The obvious implementation builds a Date from the ISO string, calls setDate,
 * and reads it back with toISOString — which reports the date in UTC. East of
 * Greenwich local midnight is the previous day there, so "back one day" moved
 * two and "forward one day" moved none, which is what a broken arrow on the day
 * close looked like. These run in whatever timezone the machine is in, and have
 * to hold in all of them.
 */
describe('shiftISODate', () => {
  it('steps back exactly one day', () => {
    expect(shiftISODate('2026-12-05', -1)).toBe('2026-12-04');
  });

  it('steps forward exactly one day', () => {
    expect(shiftISODate('2026-12-05', 1)).toBe('2026-12-06');
  });

  it('returns the same date when asked for no change', () => {
    expect(shiftISODate('2026-12-05', 0)).toBe('2026-12-05');
  });

  it('is reversible, which the broken version was not', () => {
    const there = shiftISODate('2026-12-05', -1);
    expect(shiftISODate(there, 1)).toBe('2026-12-05');
  });

  it('crosses a month boundary', () => {
    expect(shiftISODate('2026-12-01', -1)).toBe('2026-11-30');
    expect(shiftISODate('2026-11-30', 1)).toBe('2026-12-01');
  });

  it('crosses a year boundary', () => {
    expect(shiftISODate('2027-01-01', -1)).toBe('2026-12-31');
    expect(shiftISODate('2026-12-31', 1)).toBe('2027-01-01');
  });

  it('handles February in a leap year', () => {
    expect(shiftISODate('2028-02-28', 1)).toBe('2028-02-29');
    expect(shiftISODate('2028-03-01', -1)).toBe('2028-02-29');
  });

  it('handles February in a common year', () => {
    expect(shiftISODate('2027-02-28', 1)).toBe('2027-03-01');
  });

  it('steps several days at once', () => {
    expect(shiftISODate('2026-12-05', -7)).toBe('2026-11-28');
    expect(shiftISODate('2026-12-05', 30)).toBe('2027-01-04');
  });

  it('never lands on a different day from the one Date itself reports', () => {
    // the guard against toISOString creeping back in: walk a fortnight and
    // check each step against local calendar fields
    let iso = '2026-12-01';
    for (let i = 0; i < 14; i += 1) {
      const next = shiftISODate(iso, 1);
      const [y, m, d] = iso.split('-').map(Number);
      expect(next).toBe(toISODate(new Date(y, m - 1, d + 1)));
      iso = next;
    }
  });
});
