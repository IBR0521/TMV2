import { describe, expect, it } from 'vitest';
import { modeChoices, settableRules, shownMode } from '../../src/domain/automation';

/** Settings → Automation offers each rule only the choices that mean something for it. */
describe('automation choices', () => {
  it('offers three choices to a rule that can do the step itself', () => {
    expect(modeChoices('load.delivered.invoice').map((c) => c.value)).toEqual(['auto', 'suggest', 'off']);
  });

  it('offers on or off to a rule that can only suggest', () => {
    expect(modeChoices('stop.departed.detention')).toEqual([
      { value: 'suggest', label: 'Suggest it on Today' },
      { value: 'off', label: 'Off' },
    ]);
  });

  it('offers on or off to a message to the driver, keeping its own mode for on', () => {
    expect(modeChoices('load.dispatched.tell_driver').map((c) => c.value)).toEqual(['auto', 'off']);
  });

  it('reads an old auto on a suggest-only rule as on', () => {
    expect(shownMode('stop.departed.detention', 'auto')).toBe('suggest');
    expect(shownMode('stop.departed.detention', 'off')).toBe('off');
  });

  it('lists every rule but the test ping, with choices for each', () => {
    const keys = settableRules().map((rule) => rule.key);
    expect(keys).not.toContain('test.ping.acknowledge');
    expect(keys.length).toBeGreaterThan(15);
    for (const key of keys) expect(modeChoices(key).length).toBeGreaterThanOrEqual(2);
  });
});
