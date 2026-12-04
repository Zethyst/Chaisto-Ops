import {
  financialYear, formatInvoiceNo, seqFromInvoiceNo, fyFromInvoiceNo,
} from '../invoiceSeries';

/**
 * The phone numbers its own bills when there is no connection, so these have to
 * match the server exactly. A number in a different shape is rejected on sync,
 * by which time the customer is holding a printed bill that carries it.
 */
describe('financialYear', () => {
  it('starts the year in April', () => {
    expect(financialYear('2026-04-01')).toBe('2026-27');
    expect(financialYear('2026-03-31')).toBe('2025-26');
  });

  it('keeps December in the year that began that April', () => {
    expect(financialYear('2026-12-05')).toBe('2026-27');
  });

  it('rolls the second half of the label over a century', () => {
    expect(financialYear('2099-06-01')).toBe('2099-00');
  });

  it('takes a Date as readily as a string', () => {
    expect(financialYear(new Date('2026-12-05T18:30:00Z'))).toBe('2026-27');
  });
});

describe('formatInvoiceNo', () => {
  it('pads to four digits', () => {
    expect(formatInvoiceNo('SRH', '2026-27', 7)).toBe('SRH/2026-27/0007');
  });

  it('grows past four digits rather than wrapping', () => {
    expect(formatInvoiceNo('SRH', '2026-27', 12345)).toBe('SRH/2026-27/12345');
  });

  it("uses the shop's own prefix", () => {
    expect(formatInvoiceNo('ACME', '2026-27', 1)).toBe('ACME/2026-27/0001');
  });
});

describe('reading a number back', () => {
  it('recovers the sequence', () => {
    expect(seqFromInvoiceNo('SRH/2026-27/0042')).toBe(42);
  });

  it('recovers the financial year', () => {
    expect(fyFromInvoiceNo('SRH/2026-27/0042')).toBe('2026-27');
  });

  it('returns zero for anything that is not a number in the series', () => {
    expect(seqFromInvoiceNo('')).toBe(0);
    expect(seqFromInvoiceNo(undefined)).toBe(0);
    expect(seqFromInvoiceNo('SRH/2026-27/draft')).toBe(0);
  });

  it('round-trips with formatInvoiceNo', () => {
    const no = formatInvoiceNo('SRH', '2026-27', 93);
    expect(seqFromInvoiceNo(no)).toBe(93);
    expect(fyFromInvoiceNo(no)).toBe('2026-27');
  });
});
