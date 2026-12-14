import { describe, expect, it } from 'vitest';
import { codaStatement } from '../../test/support/coda.js';
import { parseCoda } from './coda.js';

describe('parseCoda', () => {
  it('reads the credits with their structured or free communication and counterparty', () => {
    const credits = parseCoda(
      codaStatement([
        { ref: 'REF1', cents: 15972, valueDate: '051226', structured: '202600000192', name: 'Immo A BV' },
        { ref: 'REF2', cents: 2500, valueDate: '061226', communication: 'factuur +++202/6000/00192+++', name: 'Jan' },
        { ref: 'REF3', cents: 999, valueDate: '061226', debit: true },
      ]),
    );
    expect(credits).toHaveLength(2);
    expect(credits[0]).toMatchObject({
      amountCents: 15972,
      valueDate: '2026-12-05',
      structuredReference: '202600000192',
      communication: null,
      counterpartyName: 'Immo A BV',
      counterpartyAccount: 'BE71096123456769',
    });
    expect(credits[1]).toMatchObject({ amountCents: 2500, structuredReference: null, communication: 'factuur +++202/6000/00192+++', counterpartyName: 'Jan' });
    expect(credits[0].bankReference).not.toBe(credits[1].bankReference);
  });

  it('refuses what is not a CODA file', () => {
    expect(() => parseCoda('date;amount\n2026-01-01;12')).toThrow(/CODA/);
  });
});
