import { describe, expect, it } from 'vitest';
import { sessionOf, deviceId } from '../src/api';
import { isLate } from '../src/checkin';

const tok = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') + '.sig';
describe('check-in helpers', () => {
  it('reads role and school from a token, and rejects junk', () => {
    expect(sessionOf(tok({ role: 'head', emis: '34510058', exp: 1 }))).toEqual({ role: 'head', emis: '34510058' });
    expect(sessionOf(tok({ role: 'aeo', emis: null }))?.role).toBe('aeo');
    expect(sessionOf('garbage')).toBeNull();
    expect(sessionOf(tok({ role: 'root' }))).toBeNull();
  });
  it('late is judged by clock time', () => {
    const at = (h: number, m: number) => new Date(2026, 10, 25, h, m);
    expect(isLate(at(7, 59), '08:00')).toBe(false);
    expect(isLate(at(8, 0), '08:00')).toBe(false);
    expect(isLate(at(8, 1), '08:00')).toBe(true);
  });
  it('the device id is stable and 32 hex characters', () => {
    const a = deviceId(); expect(a).toMatch(/^[a-f0-9]{32}$/); expect(deviceId()).toBe(a);
  });
});

import { minutesLate } from '../src/checkin';
describe('late minutes', () => {
  const at = (h: number, m: number) => new Date(2026, 10, 25, h, m);
  it('counts whole minutes after the late-after time', () => {
    expect(minutesLate(at(8, 0), '08:00')).toBe(0);
    expect(minutesLate(at(7, 40), '08:00')).toBe(0);
    expect(minutesLate(at(8, 12), '08:00')).toBe(12);
    expect(minutesLate(at(9, 5), '08:00')).toBe(65);
  });
});
