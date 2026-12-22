import { describe, expect, it } from 'vitest';
import { expiryOf, missingPaperwork, paperworkChip } from '@/domain/fleet';

const today = '2026-12-21';

describe('paperworkChip', () => {
  it('says nothing is on file for a truck with no documents, never "In order"', () => {
    const missing = missingPaperwork('truck', []);
    expect(missing).toEqual(['registration', 'insurance', 'inspection']);
    expect(paperworkChip('truck', null, missing)).toEqual({ tone: 'warning', label: 'Nothing on file' });
  });

  it('names what is missing when only some of it is there', () => {
    const missing = missingPaperwork('truck', ['registration']);
    expect(paperworkChip('truck', null, missing).label).toBe('No insurance or annual inspection on file');
    expect(paperworkChip('driver', null, missingPaperwork('driver', ['cdl'])).label).toBe(
      'No medical card on file',
    );
  });

  it('puts expired first, then missing, then running out', () => {
    const expired = expiryOf('2026-12-12', today);
    const soon = expiryOf('2026-12-27', today);
    expect(paperworkChip('driver', expired, ['medical']).label).toBe('Expired 9 days ago');
    expect(paperworkChip('driver', soon, ['medical']).label).toBe('No medical card on file');
    expect(paperworkChip('driver', soon, []).label).toBe('6 days left');
  });

  it('says In order only when everything expected is there and nothing is close', () => {
    expect(paperworkChip('trailer', null, missingPaperwork('trailer', ['registration', 'inspection']))).toEqual({
      tone: 'idle',
      label: 'In order',
    });
  });
});
