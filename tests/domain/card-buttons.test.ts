import { describe, expect, it } from 'vitest';
import { suggestionButton, suggestionLink } from '../../src/domain/automation';

/**
 * A card's button says what it does. "Accept" on every card meant nothing:
 * accepting an expiring CDL, accepting a detention charge.
 */
describe('card buttons', () => {
  it('names each action for what it does', () => {
    expect(suggestionButton('assign_suggested_driver')).toBe('Assign');
    expect(suggestionButton('add_detention_charge')).toBe('Add charge');
    expect(suggestionButton('draft_invoice_for_load')).toBe('Create invoice');
    expect(suggestionButton('move_load_in_transit')).toBe('Mark in transit');
    expect(suggestionButton('acknowledge')).toBe('Got it');
    expect(suggestionButton('something_new')).toBe('Do it');
  });

  it('sends expiring paperwork to the page where the renewal goes', () => {
    const id = '3f37ee6c-69f9-4a4a-8531-dd498faca845';
    expect(suggestionLink('open_paperwork', { subjectKind: 'driver', subjectId: id })).toEqual({
      href: `/fleet/drivers/${id}`,
      label: 'Upload renewal',
    });
    expect(suggestionLink('open_paperwork', { subjectKind: 'truck', subjectId: id })?.href).toBe(`/fleet/units/${id}`);
    expect(suggestionLink('open_paperwork', { subjectKind: 'driver', subjectId: 'not-an-id' })).toBeNull();
  });
});
