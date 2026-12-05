import { pdfFileName } from '../invoicePdf';
import { Invoice } from '../../types';

const invoice = (invoiceNo: string) => ({ invoiceNo } as Invoice);

/**
 * The name the customer sees on the attachment in their chat.
 *
 * An invoice number is a path-ish string — `SRH/2026-27/0042` — and the
 * slashes in it are directory separators to every file system the file is
 * about to touch.
 */
describe('pdfFileName', () => {
  it('turns the invoice number into something a file system will take', () => {
    expect(pdfFileName(invoice('SRH/2026-27/0042'))).toBe('SRH-2026-27-0042');
  });

  it('keeps the bill recognisable rather than naming it "invoice"', () => {
    expect(pdfFileName(invoice('SRH/2026-27/0001'))).toContain('0001');
  });

  it('leaves a plain number alone', () => {
    expect(pdfFileName(invoice('INV-77'))).toBe('INV-77');
  });

  it('collapses a run of separators instead of leaving gaps', () => {
    expect(pdfFileName(invoice('A//  //B'))).toBe('A-B');
  });

  it('never starts or ends with a dash', () => {
    const name = pdfFileName(invoice('/2026/'));
    expect(name).toBe('2026');
  });

  it('falls back rather than producing an empty name', () => {
    expect(pdfFileName(invoice('///'))).toBe('invoice');
    expect(pdfFileName({} as Invoice)).toBe('invoice');
  });
});
