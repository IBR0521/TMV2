import { describe, expect, it } from 'vitest';
import { holdOf } from '@/domain/road-ready';

/**
 * What stops a driver or truck going out. Found in review: unit 131 was
 * suggested for a load while its DOT annual inspection was 6 days overdue.
 */
describe('what holds a truck', () => {
  it('holds one with an overdue service, in the words a dispatcher uses', () => {
    expect(
      holdOf([], [{ task: 'DOT annual inspection', state: 'overdue', label: 'Overdue by 6 days' }]),
    ).toBe('DOT annual inspection overdue by 6 days');
  });

  it('holds one with an expired document, the longest-expired first', () => {
    expect(
      holdOf([
        { kind: 'insurance', state: 'expired', daysLeft: -2, label: 'Expired 2 days ago' },
        { kind: 'registration', state: 'expired', daysLeft: -9, label: 'Expired 9 days ago' },
      ]),
    ).toBe('Registration expired 9 days ago');
  });

  it('says the paperwork before the service when both are wrong', () => {
    expect(
      holdOf(
        [{ kind: 'insurance', state: 'expired', daysLeft: -1, label: 'Expired yesterday' }],
        [{ task: 'Oil change', state: 'overdue', label: 'Overdue by 300 miles' }],
      ),
    ).toBe('Insurance expired yesterday');
  });

  it('does not hold one that is only due or expiring soon: that is for planning', () => {
    expect(
      holdOf(
        [{ kind: 'registration', state: 'critical', daysLeft: 3, label: '3 days left' }],
        [{ task: 'Oil change', state: 'due', label: 'Due in 400 miles' }],
      ),
    ).toBeNull();
    expect(holdOf([], [])).toBeNull();
  });
});
