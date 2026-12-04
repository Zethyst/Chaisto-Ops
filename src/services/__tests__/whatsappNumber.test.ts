jest.mock('../apiClient', () => ({ createApiClient: () => ({}) }));

import { whatsappNumber } from '../invoiceService';

/**
 * Numbers arrive at a counter however the customer said them: ten digits, with
 * a 0 in front, with +91, with a dash through the middle. WhatsApp wants one
 * form. Anything that cannot plausibly be a mobile is refused rather than
 * guessed at — opening a chat with a stranger is worse than the share sheet.
 */
describe('whatsappNumber', () => {
  it('takes a plain ten-digit mobile', () => {
    expect(whatsappNumber('9876543210')).toBe('919876543210');
  });

  it('strips a leading zero', () => {
    expect(whatsappNumber('09876543210')).toBe('919876543210');
  });

  it('accepts a number already carrying 91', () => {
    expect(whatsappNumber('919876543210')).toBe('919876543210');
  });

  it('accepts +91 and the spaces people type with it', () => {
    expect(whatsappNumber('+91 98765 43210')).toBe('919876543210');
    expect(whatsappNumber('+91-98765-43210')).toBe('919876543210');
  });

  it('refuses a landline, which is not on WhatsApp', () => {
    // Prayagraj STD code and a six-digit number: eleven digits, not a mobile
    expect(whatsappNumber('05322456789')).toBeNull();
  });

  it('refuses a mobile that does not start 6 to 9', () => {
    expect(whatsappNumber('1234567890')).toBeNull();
    expect(whatsappNumber('5876543210')).toBeNull();
  });

  it('refuses something too short or too long to be a number', () => {
    expect(whatsappNumber('98765')).toBeNull();
    expect(whatsappNumber('9876543210987654')).toBeNull();
  });

  it('refuses nothing at all', () => {
    expect(whatsappNumber('')).toBeNull();
    expect(whatsappNumber(undefined)).toBeNull();
    expect(whatsappNumber('   ')).toBeNull();
  });
});
