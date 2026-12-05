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

describe('invoice signatures', () => {
  it('leaves the customer somewhere to sign', () => {
    expect(render()).toContain("Customer's Signature");
  });

  it('signs for the shop by name', () => {
    const html = render();
    expect(html).toContain('For Shri Ram Hardware');
    expect(html).toContain('Authorised Signatory');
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
