const { renderInvoiceHtml } = require('../invoiceHtml');

/**
 * The foot of the printed bill.
 *
 * A hardware shop's customer signs for the goods at the counter, and the shop
 * signs the copy it keeps. Both blocks have to be on the page whether or not
 * the shop has uploaded a scan of its signature.
 */
const invoice = {
  invoiceNo: 'SRH/2026-27/0042',
  date: '2026-12-05',
  status: 'paid',
  items: [{
    name: 'Cement (50kg bag)', sku: 'SRH-BD-901', hsn: '2523', qty: 1, unit: 'bag',
    rate: 420, taxableValue: 328.13, gstRate: 28, gstAmount: 91.87, lineTotal: 420,
  }],
  subtotal: 420, taxableTotal: 328.13, cgst: 45.94, sgst: 45.94, grandTotal: 420,
  payment: { cash: 420 },
};
const shop = { name: 'Shri Ram Hardware', location: { address: 'Prayagraj' } };

const render = (extra = {}) => renderInvoiceHtml(invoice, { ...shop, ...extra }, {}, {});

/**
 * What the badge says, and what colour it says it in.
 *
 * The wording always followed the status; the colour did not. A bill with
 * ₹2,100 still owed on it carried the same calm brass badge as one paid in
 * full, which is the one thing on a bill that must not be easy to misread.
 */
describe('payment status badge', () => {
  const owed = { ...invoice, status: 'credit', payment: { credit: 420 }, amountPaid: 0, balanceDue: 420 };
  const part = { ...invoice, status: 'partial', payment: { cash: 100, credit: 320 }, amountPaid: 100, balanceDue: 320 };

  it('says a bill is paid', () => {
    expect(render()).toContain('<span class="badge">PAID</span>');
  });

  it('says a bill is on udhaar, and marks it as owed', () => {
    const html = renderInvoiceHtml(owed, shop, {}, {});
    expect(html).toContain('<span class="badge due">ON CREDIT</span>');
  });

  it('distinguishes a part payment from one never collected', () => {
    expect(renderInvoiceHtml(part, shop, {}, {})).toContain('<span class="badge part">PART PAID</span>');
  });

  it('prints the balance still due', () => {
    expect(renderInvoiceHtml(owed, shop, {}, {})).toContain('Balance due');
    expect(render()).not.toContain('Balance due');
  });

  it('keeps a cancelled bill red', () => {
    const html = renderInvoiceHtml({ ...invoice, status: 'cancelled' }, shop, {}, {});
    expect(html).toContain('<span class="badge cancelled">CANCELLED</span>');
  });

  it('gives the owed and cancelled badges a colour of their own', () => {
    const html = render();
    expect(html).toMatch(/\.badge\.due, \.badge\.cancelled \{[^}]*--danger-bg[^}]*\}/);
    expect(html).toMatch(/\.badge\.part \{[^}]*--warn-bg[^}]*\}/);
  });

  /**
   * Black and white is the common case, not the exception: the shop prints on
   * a mono laser and the customer photocopies it for their accountant. Every
   * one of these tints comes out the same pale grey, so the status cannot be
   * carried by colour alone.
   */
  it('outlines the badge, so it survives a printer with no colour', () => {
    expect(render()).toMatch(/\.badge \{[^}]*border: 1px solid currentColor/);
  });

  /**
   * Paid is a thin outline and owed is a thick one, so the two are apart by
   * weight as well as by hue. Which kind of owed it is — part paid or nothing
   * paid — is left to the words; a second printable weight would be finer than
   * a photocopier can hold anyway.
   */
  it('weights the outline by what is owed, not only its hue', () => {
    const html = render();
    expect(html).toMatch(/\.badge \{[^}]*border: 1px solid/);
    expect(html).toMatch(/\.badge\.part \{[^}]*border-width: 2px/);
    expect(html).toMatch(/\.badge\.due, \.badge\.cancelled \{[^}]*border-width: 2px/);
  });

  it('darkens the table rules for print, where the bands behind them vanish', () => {
    const printBlock = render().match(/@media print \{[\s\S]*?\n  \}/)[0];
    expect(printBlock).toContain('tbody td { border-bottom-color:');
    expect(printBlock).toContain('thead th { border-bottom-color:');
  });
});

/**
 * `embed=1` is the phone asking for the page so it can turn it into a PDF.
 * What belongs on a screen — the print button, the receipt toggle, the grey
 * surround and the shadow under the sheet — is furniture on paper.
 */
describe('embedded for a PDF', () => {
  const embedded = () => renderInvoiceHtml(invoice, shop, {}, {}, { embed: true });

  it('drops the toolbar', () => {
    expect(render()).toContain('Print / Save as PDF');
    expect(embedded()).not.toContain('Print / Save as PDF');
  });

  it('drops the script, so the page needs no JavaScript at all', () => {
    expect(embedded()).not.toContain('<script');
  });

  it('lays the sheet flat on the paper', () => {
    expect(embedded()).toContain('.sheet { box-shadow: none; max-width: none;');
  });

  it('still carries the bill itself', () => {
    const html = embedded();
    expect(html).toContain('Cement (50kg bag)');
    expect(html).toContain('Authorised Signatory');
  });
});

describe('invoice signatures', () => {
  it('leaves the customer somewhere to sign', () => {
    expect(render()).toContain("Customer's Signature");
  });

  it('labels the shop\u2019s line', () => {
    expect(render()).toContain('Authorised Signatory');
  });

  /**
   * The shop's name is the largest thing on the page already. Repeating it in
   * bold over the signature said nothing the header had not.
   */
  it('does not repeat the shop name over the signature', () => {
    const html = render();
    expect(html).not.toContain('For Shri Ram Hardware');
    const signs = html.slice(html.indexOf('<div class="signs'));
    expect(signs).not.toContain('Shri Ram Hardware');
  });

  it('prints the uploaded signature above the rule', () => {
    const url = 'https://res.cloudinary.com/chaisto/image/upload/v1/sig.png';
    expect(render({ signatureUrl: url })).toContain(`<img class="ink" src="${url}"`);
  });

  it('prints no image when the shop signs by hand', () => {
    expect(render()).not.toContain('class="ink"');
  });

  /**
   * The page is served to anyone holding the share link and the URL goes
   * straight into an attribute, so anything that is not plainly an https
   * image is dropped rather than printed.
   */
  it.each([
    ['javascript:alert(1)'],
    ['http://example.com/sig.png'],
    ['data:image/svg+xml,<svg onload="alert(1)">'],
    ['" onerror="alert(1)'],
  ])('refuses to print %s', (url) => {
    const html = render({ signatureUrl: url });
    expect(html).not.toContain('class="ink"');
    expect(html).not.toContain('alert(1)');
  });

  it('keeps the signature off the 80mm roll, which nobody signs', () => {
    expect(render()).toContain('body.thermal .signs { display: none; }');
  });
});
