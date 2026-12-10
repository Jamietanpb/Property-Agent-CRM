import { describe, it, expect } from 'vitest';
import {
  toDate, toISO, startOfDay, endOfDay, addMinutes, addDays, isSameLocalDay, daysBetween, localDateKey,
  fromDateTimeInputs, toDateInputValue, toTimeInputValue, formatDate, formatShortDate, formatTime,
  formatDateTime, formatRelative,
} from '../../app/js/core/dates.js';
import { sg } from './helpers.js';

describe('dates', () => {
  it('runs in Asia/Singapore', () => {
    expect(new Date(2026, 11, 14).getTimezoneOffset()).toBe(-480);
  });

  it('toDate accepts Date, ISO and ms and returns a copy', () => {
    const d = sg(2026, 12, 14, 15);
    const c = toDate(d);
    expect(c).not.toBe(d);
    expect(c.getTime()).toBe(d.getTime());
    expect(toDate(d.toISOString()).getTime()).toBe(d.getTime());
    expect(toDate(d.getTime()).getTime()).toBe(d.getTime());
  });

  it('toDate throws on invalid input', () => {
    expect(() => toDate('not a date')).toThrow();
    expect(() => toDate(undefined)).toThrow();
    expect(() => toDate({})).toThrow();
    expect(() => toDate(NaN)).toThrow();
  });

  it('toISO returns UTC ISO', () => {
    expect(toISO(sg(2026, 12, 14, 15))).toBe('2026-12-14T07:00:00.000Z');
  });

  it('startOfDay and endOfDay are local', () => {
    // 02:00 SGT on 14 Dec is still 13 Dec in UTC
    const x = '2026-12-13T18:00:00.000Z';
    expect(startOfDay(x).toISOString()).toBe('2026-12-13T16:00:00.000Z');
    expect(endOfDay(x).toISOString()).toBe('2026-12-14T15:59:59.999Z');
  });

  it('addMinutes and addDays', () => {
    expect(addMinutes('2026-12-14T07:00:00.000Z', 30).toISOString()).toBe('2026-12-14T07:30:00.000Z');
    expect(addDays(sg(2026, 12, 31, 9), 1).getTime()).toBe(sg(2027, 1, 1, 9).getTime());
  });

  it('isSameLocalDay uses local calendar days', () => {
    expect(isSameLocalDay(sg(2026, 12, 14, 0, 0), sg(2026, 12, 14, 23, 59))).toBe(true);
    expect(isSameLocalDay(sg(2026, 12, 14, 23, 59), sg(2026, 12, 15, 0, 0))).toBe(false);
  });

  it('daysBetween across a month boundary and sign', () => {
    expect(daysBetween(sg(2026, 11, 30, 23, 0), sg(2026, 12, 2, 1, 0))).toBe(2);
    expect(daysBetween(sg(2026, 12, 2), sg(2026, 11, 30))).toBe(-2);
    expect(daysBetween(sg(2026, 12, 31, 23, 59), sg(2027, 1, 1, 0, 1))).toBe(1);
    expect(daysBetween(sg(2026, 12, 10, 1), sg(2026, 12, 10, 23))).toBe(0);
  });

  it('localDateKey is local', () => {
    expect(localDateKey('2026-12-13T18:00:00.000Z')).toBe('2026-12-14');
    expect(localDateKey(sg(2026, 1, 5))).toBe('2026-01-05');
  });

  it('fromDateTimeInputs', () => {
    expect(fromDateTimeInputs('2026-12-14', '15:00')).toBe('2026-12-14T07:00:00.000Z');
    expect(fromDateTimeInputs('2026-12-14')).toBe('2026-12-14T01:00:00.000Z'); // default 09:00
    expect(() => fromDateTimeInputs('14/12/2026', '15:00')).toThrow();
  });

  it('toDateInputValue / toTimeInputValue', () => {
    expect(toDateInputValue('2026-12-14T07:05:00.000Z')).toBe('2026-12-14');
    expect(toTimeInputValue('2026-12-14T07:05:00.000Z')).toBe('15:05');
  });

  it('formatTime covers noon, midnight and 3pm', () => {
    expect(formatTime(sg(2026, 12, 14, 12, 0))).toBe('12:00 pm');
    expect(formatTime(sg(2026, 12, 14, 0, 5))).toBe('12:05 am');
    expect(formatTime(sg(2026, 12, 14, 0, 0))).toBe('12:00 am');
    expect(formatTime(sg(2026, 12, 14, 15, 0))).toBe('3:00 pm');
    expect(formatTime(sg(2026, 12, 14, 9, 7))).toBe('9:07 am');
  });

  it('formatDate / formatShortDate / formatDateTime exact strings (14 Dec 2026 is a Monday)', () => {
    expect(formatDate('2026-12-14T07:00:00.000Z')).toBe('Mon, 14 Dec 2026');
    expect(formatDate(sg(2026, 12, 12))).toBe('Sat, 12 Dec 2026');
    expect(formatShortDate(sg(2026, 12, 14))).toBe('14 Dec');
    expect(formatDateTime('2026-12-14T07:00:00.000Z')).toBe('Mon, 14 Dec 2026, 3:00 pm');
  });

  it('formatRelative gives today, tomorrow, yesterday, in Nd and Nd ago', () => {
    const now = sg(2026, 12, 10, 23, 0);
    expect(formatRelative(sg(2026, 12, 10, 1), now)).toBe('today');
    expect(formatRelative(sg(2026, 12, 11, 0, 30), now)).toBe('tomorrow');
    expect(formatRelative(sg(2026, 12, 9, 23), now)).toBe('yesterday');
    expect(formatRelative(sg(2026, 12, 7, 12), now)).toBe('3d ago');
    expect(formatRelative(sg(2026, 12, 13, 12), now)).toBe('in 3d');
  });
});
