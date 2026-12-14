import { describe, expect, it } from 'vitest';
import { findStructuredReference, formatStructuredReference, isValidStructuredReference, structuredReferenceFor } from './structured-reference.js';

describe('structured communication', () => {
  it('is the year, the sequence on six digits and the mod 97 check', () => {
    // 2026000001 mod 97 = 2026000001 - 97 * 20886597 = 92
    expect(structuredReferenceFor('2026-0001')).toBe('202600000192');
    expect(isValidStructuredReference('202600000192')).toBe(true);
    expect(isValidStructuredReference('202600000193')).toBe(false);
  });

  it('uses 97 when the remainder is 0', () => {
    // 0000000097 mod 97 = 0
    expect(structuredReferenceFor('0000-0097')).toBe('000000009797');
  });

  it('is written as +++123/4567/89012+++', () => {
    expect(formatStructuredReference('202600000192')).toBe('+++202/6000/00192+++');
  });

  it('is found in free text however the payer typed it', () => {
    expect(findStructuredReference('Factuur +++202/6000/00192+++ dank u')).toBe('202600000192');
    expect(findStructuredReference('***202/6000/00192***')).toBe('202600000192');
    expect(findStructuredReference('ref 202 6000 00192')).toBe('202600000192');
    expect(findStructuredReference('ref202600000192')).toBe('202600000192');
    expect(findStructuredReference('202600000193 wrong check')).toBeNull();
    expect(findStructuredReference(null)).toBeNull();
  });
});
