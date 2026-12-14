import { describe, expect, it } from 'vitest';
import { cityOf } from '../../src/domain/facilities';

describe('cityOf', () => {
  it('reads the city and state from a street address', () => {
    expect(cityOf('4180 Fulton Industrial Blvd, Atlanta, GA 30336')).toBe('Atlanta, GA');
    expect(cityOf('1 Dock Rd, Memphis, tn 38118-1234')).toBe('Memphis, TN');
    expect(cityOf('Dallas, TX')).toBe('Dallas, TX');
    expect(cityOf('500 Main St, Denver, CO 80202, USA')).toBe('Denver, CO');
  });

  it('gives up rather than guessing', () => {
    expect(cityOf(null)).toBeNull();
    expect(cityOf('Gate 3, back lot')).toBeNull();
    expect(cityOf('Somewhere 12345')).toBeNull();
  });
});
